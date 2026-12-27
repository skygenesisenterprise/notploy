#!/usr/bin/env bash
set -euo pipefail

# Genuine two-host centralized ingress acceptance procedure (disposable hosts only).
#
# Host A (main Notploy): Notploy API/client, main Traefik, PostgreSQL, Redis,
#   private network reachability to Host B.
# Host B (remote workload): Docker Engine + Compose + SSH, NO Traefik and NO
#   remote ACME configuration.
#
# This script refuses to run against production-looking targets or localhost.
# It validates prerequisites, host identity, private network reachability and,
# with NOTPLOY_MULTIHOST_VERIFY_DEPLOYMENT=1, verifies an already deployed
# acceptance workload through Host A and Host B. The full 35-step API/UI
# lifecycle is documented in README.md and UPGRADE-ROLLBACK.md.
#
# Required environment:
#   NOTPLOY_MULTIHOST_CONFIRM=DISPOSABLE_HOSTS_ONLY
#   NOTPLOY_HOST_A_SSH=user@host-a
#   NOTPLOY_HOST_B_SSH=user@host-b
#   NOTPLOY_HOST_B_PRIVATE_IP=10.x.x.x
# Optional verification:
#   NOTPLOY_MULTIHOST_VERIFY_DEPLOYMENT=1
#   NOTPLOY_TEST_HOSTNAME=app.example.test
#   NOTPLOY_TEST_APP_MARKER=unique-marker
#   NOTPLOY_TEST_B_APP_NAME=compose-project-name-on-B

fail() { echo "FAIL: $*" >&2; exit 1; }
blocked() { echo "BLOCKED: $*" >&2; exit 2; }

[ "${NOTPLOY_MULTIHOST_CONFIRM:-}" = "DISPOSABLE_HOSTS_ONLY" ] || \
  blocked "Set NOTPLOY_MULTIHOST_CONFIRM=DISPOSABLE_HOSTS_ONLY to confirm the two target hosts are disposable and isolated."
for var in NOTPLOY_HOST_A_SSH NOTPLOY_HOST_B_SSH NOTPLOY_HOST_B_PRIVATE_IP; do
  [ -n "${!var:-}" ] || blocked "Missing required environment variable: $var"
done

HOST_KEY="${NOTPLOY_HOST_A_SSH} ${NOTPLOY_HOST_B_SSH} ${NOTPLOY_HOST_B_PRIVATE_IP}"
case "$HOST_KEY" in
  *prod*|*Prod*|*PROD*|*localhost*|*127.0.0.1*|*0.0.0.0*)
    fail "Refusing production-looking or localhost target. Use two isolated disposable hosts."
    ;;
esac

for tool in ssh curl; do
  command -v "$tool" >/dev/null || blocked "Missing local tool: $tool"
done

ssh_a() { ssh -o BatchMode=yes -o ConnectTimeout=8 "$NOTPLOY_HOST_A_SSH" "$@"; }
ssh_b() { ssh -o BatchMode=yes -o ConnectTimeout=8 "$NOTPLOY_HOST_B_SSH" "$@"; }

echo "1. SSH connectivity and prerequisites"
ssh_a true || fail "SSH to Host A failed"
ssh_b true || fail "SSH to Host B failed"
ssh_a 'docker version >/dev/null && docker compose version >/dev/null' || fail "Host A requires Docker Engine and Compose"
ssh_b 'docker version >/dev/null && docker compose version >/dev/null' || fail "Host B requires Docker Engine and Compose"

echo "2. Host identity isolation (must be distinct machines)"
ID_A="$(ssh_a 'printf "%s|%s" "$(hostname)" "$(cat /etc/machine-id 2>/dev/null || true)"')"
ID_B="$(ssh_b 'printf "%s|%s" "$(hostname)" "$(cat /etc/machine-id 2>/dev/null || true)"')"
[ "$ID_A" != "$ID_B" ] || fail "Host A and Host B appear to be the same machine: $ID_A"
if [ -n "${ID_A#*|}" ] && [ "${ID_A#*|}" = "${ID_B#*|}" ]; then
  fail "Identical machine-id on Host A and Host B"
fi
echo "Host A identity: $ID_A"
echo "Host B identity: $ID_B"

echo "3. Confirm Host B has no remote Traefik (centralized ingress requirement)"
if ssh_b "docker ps --format '{{.Names}} {{.Image}}' | grep -i traefik"; then
  fail "Host B runs a Traefik container/process. Remove it or use a clean disposable host."
fi
ssh_b '! command -v traefik >/dev/null 2>&1' || fail "Host B has a traefik binary installed"

echo "4. Verify Host A -> Host B private address reachability"
MARKER="NP-V148-MULTIHOST-$(date +%s)-$$"
B_IP="$NOTPLOY_HOST_B_PRIVATE_IP"
TMP_CONTAINER="np-v148-connectivity-$$"
ssh_b "docker run -d --name '$TMP_CONTAINER' -p '${B_IP}::8080' -e MARKER='$MARKER' busybox:1.36.1 sh -c 'mkdir -p /www && echo \$MARKER >/www/index.html && httpd -f -p 8080 -h /www' >/dev/null"
cleanup_remote() {
  ssh_b "docker rm -f '$TMP_CONTAINER' >/dev/null 2>&1 || true" || true
}
trap cleanup_remote EXIT
PORT_ON_B="$(ssh_b "docker port '$TMP_CONTAINER' 8080/tcp | head -n1 | awk -F: '{print \$NF}'")"
[ -n "$PORT_ON_B" ] || fail "Could not resolve the temporary private workload port on Host B"
REACHED="$(ssh_a "curl -fsS --max-time 5 'http://${B_IP}:${PORT_ON_B}/'")"
[ "$REACHED" = "$MARKER" ] || fail "Host A could not retrieve the unique marker from Host B private endpoint"
echo "Private routing Host A -> Host B ${B_IP}:${PORT_ON_B} verified (unique marker match)"
cleanup_remote
trap - EXIT

if [ "${NOTPLOY_MULTIHOST_VERIFY_DEPLOYMENT:-0}" = "1" ]; then
  for var in NOTPLOY_TEST_HOSTNAME NOTPLOY_TEST_APP_MARKER NOTPLOY_TEST_B_APP_NAME; do
    [ -n "${!var:-}" ] || fail "Missing $var for deployment verification"
  done
  echo "5. Verify deployed acceptance workload and centralized TLS from Host A"
  BODY="$(ssh_a "curl -fsS --max-time 8 --resolve '${NOTPLOY_TEST_HOSTNAME}:443:127.0.0.1' 'https://${NOTPLOY_TEST_HOSTNAME}/'")"
  [ "$BODY" = "$NOTPLOY_TEST_APP_MARKER" ] || fail "Host A HTTPS response body does not match the unique application marker"
  UNKNOWN_CODE="$(ssh_a "curl -sS --max-time 5 -o /dev/null -w '%{http_code}' --resolve 'unknown.invalid:443:127.0.0.1' 'https://unknown.invalid/'" || true)"
  [ "$UNKNOWN_CODE" = "404" ] || [ "$UNKNOWN_CODE" = "421" ] || fail "Unknown hostname was not rejected (got $UNKNOWN_CODE)"
  ssh_a "curl -sS --max-time 5 -o /dev/null -w '%{http_code}' -H 'Host: ${NOTPLOY_TEST_HOSTNAME}' 'http://127.0.0.1/'" | grep -qE '^(301|308)$' || fail "HTTP did not redirect to HTTPS on Host A"
  echo "6. Verify Host B runs a private workload without Traefik/ACME side effects"
  B_JSON="$(ssh_b "docker ps -q --filter 'label=com.docker.compose.project=${NOTPLOY_TEST_B_APP_NAME}' | head -n1")"
  [ -n "$B_JSON" ] || fail "No running workload container for Compose project ${NOTPLOY_TEST_B_APP_NAME} on Host B"
  INSPECT="$(ssh_b "docker inspect '$B_JSON'")"
  if printf '%s' "$INSPECT" | grep -qiE 'acme\.json|pebble|traefik\.http\.|NOTPLOY_ACME'; then
    fail "Remote workload unexpectedly carries Traefik/ACME configuration"
  fi
  ssh_b "docker ps --format '{{.Names}} {{.Image}}' | grep -i traefik" && fail "Traefik appeared on Host B"
  echo "Deployment verification passed against the provided isolated environment."
else
  echo "Infrastructure prerequisites passed. Run the 35-step lifecycle from README.md, then rerun with NOTPLOY_MULTIHOST_VERIFY_DEPLOYMENT=1 and the deployment variables."
fi

echo "PASS: two-host acceptance prerequisites/verification (isolated disposable hosts only)"
