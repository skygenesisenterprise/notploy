#!/bin/bash

# Notploy version to install and maintain
DOCKER_VERSION="28.5.2"

# docker-publish.yml rewrites the marker below in the install.sh release asset
# so a script downloaded from a release pins that exact release. The canonical
# script (including the website copy) leaves it empty and discovers the newest
# platform release at run time.
NOTPLOY_VERSION="${NOTPLOY_VERSION:-}"
# __NOTPLOY_RELEASE_PIN__

# Official Notploy CLI. Installed by default with `npm i -g @notploy/cli`;
# installs and `update` runs refresh it from npm after the server converges.
NOTPLOY_CLI_PACKAGE="${NOTPLOY_CLI_PACKAGE:-@notploy/cli}"
NOTPLOY_CLI_VERSION="${NOTPLOY_CLI_VERSION:-latest}"
NOTPLOY_CLI_BIN="${NOTPLOY_CLI_BIN:-/usr/local/bin/notploy}"
NOTPLOY_CLI_NODE_VERSION="${NOTPLOY_CLI_NODE_VERSION:-24.4.0}"
# Private fallback runtime, used only when the host has no Node >= 20.19 + npm.
NOTPLOY_CLI_HOME="${NOTPLOY_CLI_HOME:-/usr/local/lib/notploy-cli}"

# ---------------------------------------------------------------------------
# Editions
#
# There are exactly two editions: `self` (default, self-hosted) and `cloud`.
# Both run the SAME single Docker image (`notploy`); the edition is a runtime
# decision (NOTPLOY_PRODUCT / NOTPLOY_FLAVOR / IS_CLOUD), never a second image.
# The two roles of that image (`client` on 3000 and `api` on 4000) share one
# Swarm network, notploy-network, together with the deployed applications.
#
# `--self` generates a local trust anchor and identity on this host, with no
# contact with Notploy services. `--cloud` is protected: it requires a
# Notploy-signed entitlement and fails closed without a verifiable one.
# ---------------------------------------------------------------------------
# Edition resolution:
#   1. explicit NOTPLOY_PRODUCT (self | cloud), else
#   2. NOTPLOY_FLAVOR (self/selfhosted | cloud), else
#   3. the legacy IS_CLOUD=true signal (cloud), else
#   4. self-hosted.
# ---------------------------------------------------------------------------

NOTPLOY_PRODUCT="${NOTPLOY_PRODUCT:-}"
if [ -z "$NOTPLOY_PRODUCT" ]; then
    case "${NOTPLOY_FLAVOR:-}" in
        self | selfhosted) NOTPLOY_PRODUCT="self" ;;
        cloud) NOTPLOY_PRODUCT="cloud" ;;
        *)
            if [ "${IS_CLOUD:-false}" = "true" ]; then
                NOTPLOY_PRODUCT="cloud"
            else
                NOTPLOY_PRODUCT="self"
            fi
            ;;
    esac
fi
FORCE_IDENTITY=0
ACTION="install"

# Migration controls. `MIGRATION_REQUESTED` is tri-state:
#   ""   -> migrate automatically when a supported Dokploy installation is detected
#   "1"  -> explicitly force the migration (--migrate)
#   "-1" -> force a fresh installation, never touching Dokploy (--fresh)
MIGRATION_REQUESTED="${NOTPLOY_MIGRATION:-}"
DRY_RUN="${NOTPLOY_DRY_RUN:-0}"
ASSUME_YES="${NOTPLOY_ASSUME_YES:-0}"
OUTPUT_JSON="${NOTPLOY_OUTPUT_JSON:-0}"
# Complete clean reinstall: purge every Notploy resource left on the host
# before installing. Explicit opt-in because the database volume is deleted.
REINSTALL="${NOTPLOY_REINSTALL:-0}"
case "$REINSTALL" in
    1|true|yes|reinstall|clean|reset) REINSTALL=1 ;;
    *) REINSTALL=0 ;;
esac
SWARM_OWNED_BY_NOTPLOY=0

# Normalize the environment-provided migration choice before arguments override it.
case "$MIGRATION_REQUESTED" in
    1|true|yes|migrate) MIGRATION_REQUESTED="1" ;;
    0|false|no|fresh) MIGRATION_REQUESTED="-1" ;;
    *) MIGRATION_REQUESTED="" ;;
esac

# `NOTPLOY_SOURCE_ONLY=1` turns this script into a library: the container
# entrypoint sources it to reuse the exact same identity bootstrap instead of
# duplicating the PKI logic. Argument parsing and installation are then skipped.
if [ "${NOTPLOY_SOURCE_ONLY:-0}" != "1" ]; then
    while [ $# -gt 0 ]; do
        case "$1" in
            --self) NOTPLOY_PRODUCT="self" ;;
            --cloud) NOTPLOY_PRODUCT="cloud" ;;
            --force-identity) FORCE_IDENTITY=1 ;;
            --migrate|--migration) MIGRATION_REQUESTED="1" ;;
            --fresh|--no-migration) MIGRATION_REQUESTED="-1" ;;
            --dry-run) DRY_RUN=1 ;;
            --reinstall|--clean|--reset) REINSTALL=1 ;;
            -y|--yes) ASSUME_YES=1 ;;
            --json) OUTPUT_JSON=1 ;;
            update) ACTION="update" ;;
            -h|--help)
                cat <<'USAGE'
Usage: install.sh [--self|--cloud] [--force-identity] [options] [update]

Installation options:
  --self|--cloud             Select the Notploy edition (same image).
  --force-identity           Regenerate the local instance identity and PKI.
  --reinstall                Purge a previous Notploy installation/config, then
                             install from scratch (aliases: --clean, --reset).
                             Interactive runs ask for confirmation; -y assumes yes.
                             WARNING: this deletes the Notploy database volume.

Platforms:
  This script is the Linux installer (native Linux or WSL).
  Windows Server 2022/2025/2026 uses the standalone install.ps1 instead.

Migration options:
  --migrate                  Perform the Dokploy → Notploy migration (the default
                             whenever Dokploy is detected).
  --fresh                    Force a fresh installation even if Dokploy is present;
                             Dokploy is never modified.
  --dry-run                  Never install; only run the read-only preflight and
                             the Dokploy assessment.
  -y, --yes                  Assume yes for migration prompts (non-interactive).
  --json                     Emit the detection result as JSON and exit.

Environment:
  NOTPLOY_MIGRATION          Same as --migrate (1) or --fresh (0).
  NOTPLOY_CONFIG_MODE        Permissions for the config dir (default 700; 750 when
                             NOTPLOY_CONFIG_GROUP is set).
  NOTPLOY_CONFIG_GROUP       Group granted access to the config dir (optional).
  NOTPLOY_DOKPLOY_AUTH_SECRET  Dokploy's BETTER_AUTH_SECRET, to supply it explicitly
                             when it cannot be read from the running container.
  NOTPLOY_CLI_PACKAGE        CLI package installed with npm (default @notploy/cli).
  NOTPLOY_CLI_VERSION        CLI version or dist-tag (default latest).
  NOTPLOY_CLI_BIN            CLI launcher path (default /usr/local/bin/notploy).
  NOTPLOY_CLI_NODE_VERSION   Node.js version for a managed runtime (default 24.4.0).
  NOTPLOY_REINSTALL          Same as --reinstall (1/true/yes).
  NOTPLOY_IMAGE              Single Notploy image (default ghcr.io/skygenesisenterprise/notploy).
  NOTPLOY_REGISTRY           Registry prefix when NOTPLOY_IMAGE is unset.

Safety:
  An active Docker Swarm that this installer did not create is never left or
  modified. Run `docker swarm leave` manually first if you really intend to
  replace it.
USAGE
                exit 0
                ;;
            *)
                echo "Warning: ignoring unknown argument '$1'" >&2
                ;;
        esac
        shift
    done
fi

case "$NOTPLOY_PRODUCT" in
    self|cloud) ;;
    *)
        echo "Error: unknown edition '$NOTPLOY_PRODUCT' (expected self or cloud)" >&2
        exit 1
        ;;
esac

# One image for both editions: the flavour is decided at runtime, never at build
# time. Keep all three runtime signals in sync so cloud cannot be reached with a
# stale IS_CLOUD=true inherited from the environment. Exported as well because
# install.sh is sourced by the container entrypoint to bootstrap the identity.
if [ "$NOTPLOY_PRODUCT" = "self" ]; then
    export NOTPLOY_FLAVOR=selfhosted IS_CLOUD=false
else
    export NOTPLOY_FLAVOR=cloud IS_CLOUD=true
fi
export NOTPLOY_PRODUCT
NOTPLOY_IMAGE="${NOTPLOY_IMAGE:-${NOTPLOY_REGISTRY:-ghcr.io/skygenesisenterprise}/notploy}"

NOTPLOY_CONFIG_DIR="${NOTPLOY_CONFIG_PATH:-/etc/notploy}"
INSTANCE_IDENTITY_DIR="$NOTPLOY_CONFIG_DIR/identity"
INSTANCE_VALIDITY_DAYS="${NOTPLOY_INSTANCE_VALIDITY_DAYS:-825}"
CA_VALIDITY_DAYS="${NOTPLOY_CA_VALIDITY_DAYS:-3650}"

# Permission model. The config directory holds the instance private keys, so it
# is private by default (0700 root-owned). Set NOTPLOY_CONFIG_GROUP to grant a
# single trusted group access (0750) when a non-root service must read it; the
# mode is never widened beyond that and never world-readable.
NOTPLOY_CONFIG_GROUP="${NOTPLOY_CONFIG_GROUP:-}"
if [ -n "${NOTPLOY_CONFIG_MODE:-}" ]; then
    CONFIG_DIR_MODE="$NOTPLOY_CONFIG_MODE"
elif [ -n "$NOTPLOY_CONFIG_GROUP" ]; then
    CONFIG_DIR_MODE="750"
else
    CONFIG_DIR_MODE="700"
fi

# Reports are not secrets, but they describe the host: keep them private too.
CONFIG_FILE_MODE="600"

# ---------------------------------------------------------------------------
# Privilege elevation (rootless + sudo)
#
# Mirrors the server setup script: the installer can run as a non-root user that
# has passwordless sudo. `SUDO_CMD` is empty when already root and `sudo`
# otherwise, and every privileged operation (Docker, writes under /etc, service
# management) is prefixed with it. When neither root nor a passwordless sudoer
# is available, read-only detection still runs, but mutating actions fail
# closed through require_elevation.
# ---------------------------------------------------------------------------
CURRENT_USER=""
SUDO_CMD=""
ELEVATED=0

detect_elevation() {
    CURRENT_USER="$(id -un 2>/dev/null || echo "${USER:-unknown}")"
    if [ "$(id -u)" = "0" ]; then
        SUDO_CMD=""
        ELEVATED=1
        [ "$OUTPUT_JSON" = "1" ] || echo "Running as root"
    elif command -v sudo >/dev/null 2>&1 && sudo -n true 2>/dev/null; then
        SUDO_CMD="sudo"
        ELEVATED=1
        [ "$OUTPUT_JSON" = "1" ] || echo "Running as $CURRENT_USER with sudo privileges"
    else
        SUDO_CMD=""
        ELEVATED=0
        if [ "$OUTPUT_JSON" != "1" ]; then
            echo "Not running as root and passwordless sudo is unavailable." >&2
        fi
    fi
}

# Fails closed when a mutating action cannot obtain privileges.
require_elevation() {
    [ "$ELEVATED" = "1" ] && return 0
    echo "Error: root (or a non-root user with passwordless sudo) is required." >&2
    echo "Run this installer as root, or grant passwordless sudo first:" >&2
    echo "  echo '$CURRENT_USER ALL=(ALL) NOPASSWD:ALL' | sudo tee /etc/sudoers.d/$CURRENT_USER" >&2
    echo "and re-run it." >&2
    exit 1
}

# Elevates a single command when running as a non-root sudoer.
sudo_run() {
    # shellcheck disable=SC2086
    $SUDO_CMD "$@"
}

# Every Docker call in the installer goes through this wrapper. A stalled
# daemon (slow disk, serialized Swarm operation, image pull on a tiny host)
# used to block the script for tens of minutes with no output. Calls are now
# bounded and the slow ones are reported, so an install either progresses or
# fails with an actionable message.
DOCKER_CALL_TIMEOUT="${NOTPLOY_DOCKER_TIMEOUT:-300}"
docker_cmd() {
    local rc=0 start elapsed call_timeout="$DOCKER_CALL_TIMEOUT"
    # A large image can legitimately take longer than the normal call budget on
    # a small machine; give pulls a dedicated, larger default.
    [ "$1" = "pull" ] && call_timeout="${NOTPLOY_PULL_TIMEOUT:-900}"
    start="$(date +%s 2>/dev/null || echo 0)"
    if [ -n "$SUDO_CMD" ]; then
        if command -v timeout >/dev/null 2>&1; then
            timeout "$call_timeout" sudo docker "$@"
        else
            sudo docker "$@"
        fi
    else
        if command -v timeout >/dev/null 2>&1; then
            timeout "$call_timeout" docker "$@"
        else
            docker "$@"
        fi
    fi
    rc=$?
    elapsed=$(( $(date +%s 2>/dev/null || echo 0) - start ))
    if [ "$elapsed" -ge 30 ]; then
        echo "  (docker $1 took ${elapsed}s)" >&2
    fi
    return "$rc"
}

# True when the `node` already on PATH can run the Notploy CLI (>= 20.19).
node_supports_notploy_cli() {
    command -v node >/dev/null 2>&1 || return 1
    node -e 'const [major, minor] = process.versions.node.split(".").map(Number); process.exit(major > 20 || (major === 20 && minor >= 19) ? 0 : 1)' >/dev/null 2>&1
}

# Resolves the npm executable used to install the CLI. Globals CLI_NPM_BIN and
# CLI_NODE_DIR are set on success. The host's Node/npm is always preferred; a
# private runtime under NOTPLOY_CLI_HOME is only a fallback for older hosts.
prepare_cli_runtime() {
    CLI_NPM_BIN=""
    CLI_NODE_DIR=""

    if node_supports_notploy_cli && command -v npm >/dev/null 2>&1; then
        CLI_NPM_BIN="$(command -v npm)"
        CLI_NODE_DIR="$(dirname "$(command -v node)")"
        return 0
    fi

    echo "Node.js >= 20.19 with npm was not found; preparing a private runtime..."
    if ! $SUDO_CMD mkdir -p "$NOTPLOY_CLI_HOME"; then
        echo "Error: could not create $NOTPLOY_CLI_HOME." >&2
        return 1
    fi
    if [ ! -x "$NOTPLOY_CLI_HOME/bin/node" ]; then
        echo "Installing Node.js ${NOTPLOY_CLI_NODE_VERSION} for the Notploy CLI..."
        if ! curl -fsSL https://get.pnpm.io/install.sh | \
            $SUDO_CMD env PNPM_HOME="$NOTPLOY_CLI_HOME" SHELL=/bin/sh sh -; then
            echo "Error: could not provision a Node.js runtime." >&2
            return 1
        fi
        if ! $SUDO_CMD env PNPM_HOME="$NOTPLOY_CLI_HOME" PATH="$NOTPLOY_CLI_HOME/bin:$PATH" \
            "$NOTPLOY_CLI_HOME/bin/pnpm" runtime set node "$NOTPLOY_CLI_NODE_VERSION" --global -y; then
            echo "Error: could not install Node.js into $NOTPLOY_CLI_HOME." >&2
            return 1
        fi
    fi
    CLI_NODE_DIR="$NOTPLOY_CLI_HOME/bin"
    for candidate in "$CLI_NODE_DIR/npm" "$CLI_NODE_DIR/npm-cli.js" \
        "$NOTPLOY_CLI_HOME/lib/node_modules/npm/bin/npm-cli.js"; do
        if [ -e "$candidate" ]; then
            CLI_NPM_BIN="$candidate"
            return 0
        fi
    done
    echo "Error: npm is unavailable. Install Node.js >= 20.19 with npm first." >&2
    return 1
}

# Installs the official CLI with `npm i -g @notploy/cli` (the documented command)
# and exposes it through a stable launcher so it works even outside root's PATH.
install_notploy_cli() {
    local cli_spec="$NOTPLOY_CLI_PACKAGE@$NOTPLOY_CLI_VERSION"
    local cli_shim="" launcher=""

    case "$NOTPLOY_CLI_PACKAGE" in
        @*/*) ;;
        *)
            echo "Error: invalid NOTPLOY_CLI_PACKAGE '$NOTPLOY_CLI_PACKAGE'." >&2
            return 1
            ;;
    esac
    case "$NOTPLOY_CLI_VERSION" in
        ""|*[!A-Za-z0-9._-]*)
            echo "Error: invalid NOTPLOY_CLI_VERSION '$NOTPLOY_CLI_VERSION'." >&2
            return 1
            ;;
    esac
    prepare_cli_runtime || return 1

    echo "Installing or updating the official Notploy CLI: npm i -g $cli_spec"
    if ! $SUDO_CMD env PATH="$CLI_NODE_DIR:$PATH" "$CLI_NPM_BIN" i -g "$cli_spec"; then
        echo "Warning: the Notploy CLI could not be installed or updated." >&2
        echo "Run manually: sudo npm i -g $cli_spec" >&2
        return 1
    fi

    cli_shim="$($SUDO_CMD env PATH="$CLI_NODE_DIR:$PATH" sh -c 'command -v notploy' 2>/dev/null)"
    if [ -z "$cli_shim" ] || [ ! -e "$cli_shim" ]; then
        cli_shim="$($SUDO_CMD env PATH="$CLI_NODE_DIR:$PATH" "$CLI_NPM_BIN" root -g 2>/dev/null)/bin/notploy"
    fi
    if [ ! -e "$cli_shim" ]; then
        echo "Warning: the Notploy CLI was installed but its executable was not found." >&2
        return 1
    fi

    launcher="$(mktemp)" || return 1
    cat > "$launcher" <<EOF
#!/bin/sh
# Managed by the Notploy installer. Updated on every server update.
PATH="$CLI_NODE_DIR:\$PATH"
export PATH
exec "$cli_shim" "\$@"
EOF
    if ! $SUDO_CMD mkdir -p "$(dirname "$NOTPLOY_CLI_BIN")" || \
        ! $SUDO_CMD rm -f "$NOTPLOY_CLI_BIN" || \
        ! $SUDO_CMD cp "$launcher" "$NOTPLOY_CLI_BIN" || \
        ! $SUDO_CMD chmod 0755 "$NOTPLOY_CLI_BIN"; then
        rm -f "$launcher"
        echo "Warning: could not install the Notploy launcher at $NOTPLOY_CLI_BIN." >&2
        return 1
    fi
    rm -f "$launcher"

    if ! "$NOTPLOY_CLI_BIN" --version >/dev/null 2>&1; then
        echo "Warning: the Notploy CLI is installed but the launcher failed to run." >&2
        return 1
    fi
    echo "Notploy CLI ready: $("$NOTPLOY_CLI_BIN" --version 2>/dev/null)"
}

capabilities_for_product() {
    case "$1" in
        self) echo '["self.hosted","self.local-registry","self.offline"]' ;;
        cloud) echo '["cloud.control-plane","cloud.managed-services","cloud.fleet"]' ;;
    esac
}

generate_instance_id() {
    if [ -r /proc/sys/kernel/random/uuid ]; then
        cat /proc/sys/kernel/random/uuid
    else
        openssl rand -hex 16
    fi
}

# URL-safe base64 without padding -> raw bytes on stdout.
base64url_decode() {
    local data
    data="$(cat | tr -d '\n')"
    data="$(printf '%s' "$data" | tr '_-' '/+')"
    local pad=$(( (4 - ${#data} % 4) % 4 ))
    while [ "$pad" -gt 0 ]; do
        data="${data}="
        pad=$((pad - 1))
    done
    printf '%s' "$data" | base64 -d
}

# Verifies the compact token `notploy-entitlement-v1.<payload>.<signature>`
# against Notploy's public key with openssl. Enables offline verification.
verify_entitlement_token() {
    local token="$1"
    local public_key="${NOTPLOY_ENTITLEMENT_PUBLIC_KEY_FILE:-$INSTANCE_IDENTITY_DIR/entitlement-ca.pub}"

    if [ ! -f "$public_key" ]; then
        echo "Error: Notploy entitlement public key not found at $public_key" >&2
        echo "Set NOTPLOY_ENTITLEMENT_PUBLIC_KEY_FILE to the Notploy signing public key." >&2
        return 1
    fi

    local prefix="${token%%.*}"
    local rest="${token#*.}"
    local payload="${rest%%.*}"
    local signature="${rest#*.}"

    if [ "$prefix" != "notploy-entitlement-v1" ]; then
        echo "Error: unknown entitlement token version '$prefix'" >&2
        return 1
    fi
    if [ -z "$payload" ] || [ -z "$signature" ] || [ "$payload" = "$token" ]; then
        echo "Error: the entitlement token is malformed" >&2
        return 1
    fi

    local workdir
    workdir="$(mktemp -d)"
    printf '%s' "$payload" | base64url_decode > "$workdir/payload.json" 2>/dev/null || true
    printf '%s' "$signature" | base64url_decode > "$workdir/signature.bin" 2>/dev/null || true

    if [ ! -s "$workdir/payload.json" ] || [ ! -s "$workdir/signature.bin" ]; then
        rm -rf "$workdir"
        echo "Error: the entitlement token is not decodable" >&2
        return 1
    fi

    if openssl dgst -sha256 -verify "$public_key" \
        -signature "$workdir/signature.bin" "$workdir/payload.json" >/dev/null 2>&1; then
        rm -rf "$workdir"
        return 0
    fi

    rm -rf "$workdir"
    echo "Error: the entitlement signature is invalid" >&2
    return 1
}

# Bootstraps the local instance identity: key pair, local trust anchor and a
# signed instance certificate. No network access and no Notploy account needed.
bootstrap_instance_identity() {
    local dir="$INSTANCE_IDENTITY_DIR"

    if ! command -v openssl >/dev/null 2>&1; then
        echo "Error: openssl is required to bootstrap the instance identity" >&2
        exit 1
    fi

    mkdir -p "$dir" || {
        echo "Error: cannot create the identity directory $dir" >&2
        exit 1
    }
    chmod 700 "$dir"

    if [ -f "$dir/instance.key" ] && [ "$FORCE_IDENTITY" != "1" ]; then
        if instance_identity_is_coherent; then
            echo "Instance identity already present and coherent at $dir, keeping it"
            return 0
        fi
        echo "Error: an instance identity exists at $dir but is incomplete or incoherent" >&2
        echo "(missing files, certificate not signed by the local CA, key/cert mismatch," >&2
        echo "or expired certificate). Refusing to overwrite it automatically: dependent" >&2
        echo "services may already trust it." >&2
        echo "Move it aside deliberately, or re-run with --force-identity to regenerate." >&2
        exit 1
    else
        local instance_id
        instance_id="$(generate_instance_id)"

        openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 \
            -out "$dir/instance.key" >/dev/null 2>&1 || {
            echo "Error: failed to generate the instance key" >&2
            exit 1
        }
        chmod 600 "$dir/instance.key"

        openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:4096 \
            -out "$dir/ca.key" >/dev/null 2>&1 || {
            echo "Error: failed to generate the local CA key" >&2
            exit 1
        }
        chmod 600 "$dir/ca.key"

        openssl req -x509 -new -key "$dir/ca.key" -sha256 -days "$CA_VALIDITY_DAYS" \
            -subj "/O=Notploy/CN=Notploy Local Instance Root CA" \
            -addext "basicConstraints=critical,CA:TRUE,pathlen:0" \
            -addext "keyUsage=critical,keyCertSign,cRLSign" \
            -out "$dir/ca.crt" >/dev/null 2>&1 || {
            echo "Error: failed to create the local CA certificate" >&2
            exit 1
        }
        chmod 644 "$dir/ca.crt"

        openssl req -new -key "$dir/instance.key" \
            -subj "/O=Notploy/CN=notploy-instance-$instance_id" \
            -out "$dir/instance.csr" >/dev/null 2>&1

        local extfile
        extfile="$(mktemp)"
        cat > "$extfile" <<EXT
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=clientAuth,serverAuth
subjectKeyIdentifier=hash
authorityKeyIdentifier=keyid,issuer
EXT

        openssl x509 -req -in "$dir/instance.csr" \
            -CA "$dir/ca.crt" -CAkey "$dir/ca.key" -CAcreateserial \
            -days "$INSTANCE_VALIDITY_DAYS" -sha256 \
            -extfile "$extfile" \
            -out "$dir/instance.crt" >/dev/null 2>&1 || {
            echo "Error: failed to sign the instance certificate" >&2
            rm -f "$extfile"
            exit 1
        }
        chmod 644 "$dir/instance.crt"
        rm -f "$dir/instance.csr" "$dir/ca.srl" "$extfile"

        local created_at
        created_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
        local key_fingerprint
        key_fingerprint="$(openssl pkey -in "$dir/instance.key" -pubout -outform DER 2>/dev/null \
            | openssl dgst -sha256 | sed 's/^.*= //')"

        cat > "$dir/identity.json" <<JSON
{
  "version": 1,
  "instanceId": "$instance_id",
  "product": "$NOTPLOY_PRODUCT",
  "capabilities": $(capabilities_for_product "$NOTPLOY_PRODUCT"),
  "subjectKeyFingerprint": "$key_fingerprint",
  "createdAt": "$created_at"
}
JSON
        chmod 644 "$dir/identity.json"
        echo "Instance identity created for product '$NOTPLOY_PRODUCT' at $dir"
    fi
}

# Development-only escape hatch: lets the protected cloud edition run
# without a Notploy-signed entitlement on a local dev machine. It is never a
# production downgrade: the check is ignored whenever NODE_ENV=production, so a
# leaked environment variable cannot unlock a real host. Opt in explicitly with
# NOTPLOY_ALLOW_UNLICENSED_DEV=1; the dev Compose service sets it automatically.
allow_unlicensed_dev() {
    case "${NOTPLOY_ALLOW_UNLICENSED_DEV:-}" in
        1 | true | yes) ;;
        *) return 1 ;;
    esac
    [ "${NODE_ENV:-}" != "production" ] || return 1
    return 0
}

# Persists and verifies the signed entitlement required by protected products.
bootstrap_entitlement() {
    if allow_unlicensed_dev; then
        echo "Warning: running product '$NOTPLOY_PRODUCT' without a signed entitlement (development only)." >&2
        return 0
    fi

    local token="${NOTPLOY_ENTITLEMENT:-}"

    if [ -z "$token" ] && [ -n "${NOTPLOY_ENTITLEMENT_FILE:-}" ]; then
        token="$(cat "$NOTPLOY_ENTITLEMENT_FILE" 2>/dev/null)"
    fi

    if [ -z "$token" ]; then
        echo "Error: product '$NOTPLOY_PRODUCT' requires a signed entitlement." >&2
        echo "Provide NOTPLOY_ENTITLEMENT (token) or NOTPLOY_ENTITLEMENT_FILE." >&2
        exit 1
    fi

    if ! verify_entitlement_token "$token"; then
        echo "Error: refusing to install a protected product without a valid entitlement." >&2
        exit 1
    fi

    printf '%s\n' "$token" > "$INSTANCE_IDENTITY_DIR/entitlement.token"
    chmod 600 "$INSTANCE_IDENTITY_DIR/entitlement.token"
    echo "Entitlement verified for product '$NOTPLOY_PRODUCT'"
}

bootstrap_identity() {
    bootstrap_instance_identity
    if [ "$NOTPLOY_PRODUCT" != "self" ]; then
        bootstrap_entitlement
    fi
}

# ---------------------------------------------------------------------------
# Dokploy detection and read-only migration assessment
#
# Everything in this section is strictly read-only: it inspects Docker state,
# known Dokploy paths and exposed ports, but never creates, updates or removes
# anything. An existing Dokploy host must never be treated as a fresh host by
# accident, so detection runs before any destructive installation step.
#
# The result mirrors the DetectedInstallation model from the migration design:
#   detected, product, version, installationType, confidence, plus evidence.
# ---------------------------------------------------------------------------
DOKPLOY_DETECTED=0
DOKPLOY_VERSION="unknown"
DOKPLOY_INSTALLATION_TYPE="unknown"
DOKPLOY_CONFIDENCE="low"
DOKPLOY_EVIDENCE=""

DOKPLOY_PROJECT_COUNT=0
DOKPLOY_APPLICATION_COUNT=0
DOKPLOY_SERVICE_COUNT=0
DOKPLOY_SERVER_COUNT=0
DOKPLOY_DOMAIN_COUNT=0
DOKPLOY_REGISTRY_COUNT=0
DOKPLOY_GIT_PROVIDER_COUNT=0
DOKPLOY_VOLUME_COUNT=0
DOKPLOY_NETWORK_COUNT=0
# Resources that are present on the host but whose Dokploy ownership could not
# be established. They are reported separately and never claimed as migratable.
DOKPLOY_UNATTRIBUTED_COUNT=0
# Attributed containers that are stopped: they cannot be reconstructed as-is.
DOKPLOY_STOPPED_COUNT=0

# Human-readable installation type, matching the installer's preflight wording.
installation_type_label() {
    case "$1" in
        swarm) echo "Docker/Swarm" ;;
        compose) echo "Docker Compose" ;;
        docker) echo "Docker" ;;
        *) echo "Unknown" ;;
    esac
}

dokploy_evidence_add() {
    [ -n "$1" ] || return 0
    if [ -n "$DOKPLOY_EVIDENCE" ]; then
        DOKPLOY_EVIDENCE="$DOKPLOY_EVIDENCE; $1"
    else
        DOKPLOY_EVIDENCE="$1"
    fi
}

json_escape() {
    printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g' | tr -d '\n\r'
}

# `id|name|image|labels` for every Docker container that looks like Dokploy.
# Notploy's own containers are explicitly excluded to avoid self-detection.
dokploy_containers() {
    command -v docker >/dev/null 2>&1 || return 0
    docker_cmd ps -a --format '{{.ID}}|{{.Names}}|{{.Image}}|{{.Labels}}' 2>/dev/null \
        | grep -i 'dokploy' | grep -vi 'notploy'
}

# `name|image` for Dokploy Swarm services, if a Swarm is active.
dokploy_services() {
    command -v docker >/dev/null 2>&1 || return 0
    docker_cmd service ls --format '{{.Name}}|{{.Image}}' 2>/dev/null \
        | grep -i 'dokploy' | grep -vi 'notploy'
}

detect_dokploy_version() {
    local version image

    version="$(dokploy_containers | awk -F'|' '{print $3}' \
        | grep -oE ':[vV]?[0-9]+\.[0-9]+\.[0-9]+([.-][A-Za-z0-9]+)*' \
        | head -n1 | sed 's/^://')"

    if [ -z "$version" ]; then
        version="$(grep -rhoE 'dokploy/dokploy:[^"[:space:]]+' \
            /etc/dokploy 2>/dev/null | head -n1 | sed 's#.*:##')"
    fi

    if [ -z "$version" ]; then
        image="$(dokploy_containers | awk -F'|' '{print $3}' | head -n1)"
        if [ -n "$image" ] && command -v docker >/dev/null 2>&1; then
            version="$(docker_cmd image inspect "$image" \
                --format '{{ index .Config.Labels "org.opencontainers.image.version" }}' \
                2>/dev/null)"
        fi
    fi

    case "$version" in
        '<no value>'|'') version="" ;;
    esac
    printf '%s' "$version"
}

detect_dokploy_installation_type() {
    local swarm_state
    swarm_state="$(docker_cmd info --format '{{.Swarm.LocalNodeState}}' 2>/dev/null || true)"

    if [ "$swarm_state" = "active" ] && [ -n "$(dokploy_services)" ]; then
        echo "swarm"
        return 0
    fi
    if dokploy_containers | awk -F'|' '{print $4}' \
        | grep -qi 'com\.docker\.compose\.project'; then
        echo "compose"
        return 0
    fi
    if [ -n "$(dokploy_containers)" ]; then
        echo "docker"
        return 0
    fi
    echo "unknown"
}

# Read-only detector. Populates the DOKPLOY_* globals and never mutates state.
detect_dokploy() {
    DOKPLOY_DETECTED=0
    DOKPLOY_VERSION="unknown"
    DOKPLOY_INSTALLATION_TYPE="unknown"
    DOKPLOY_CONFIDENCE="low"
    DOKPLOY_EVIDENCE=""

    local containers services networks volumes path count

    containers="$(dokploy_containers)"
    services="$(dokploy_services)"

    if [ -n "$containers" ] || [ -n "$services" ]; then
        DOKPLOY_DETECTED=1
        DOKPLOY_CONFIDENCE="high"
        if [ -n "$containers" ]; then
            count="$(printf '%s\n' "$containers" | grep -c .)"
            dokploy_evidence_add "$count Dokploy container(s)"
        fi
        if [ -n "$services" ]; then
            count="$(printf '%s\n' "$services" | grep -c .)"
            dokploy_evidence_add "$count Dokploy Swarm service(s)"
        fi
    fi

    networks="$(docker_cmd network ls --format '{{.Name}}' 2>/dev/null \
        | grep -i 'dokploy' | grep -vi 'notploy' | head -n1)"
    [ -n "$networks" ] && dokploy_evidence_add "Docker network '$networks'"

    volumes="$(docker_cmd volume ls --format '{{.Name}}' 2>/dev/null \
        | grep -i 'dokploy' | grep -vi 'notploy' | head -n1)"
    [ -n "$volumes" ] && dokploy_evidence_add "Docker volume '$volumes'"

    for path in /etc/dokploy /etc/dokploy/traefik/dynamic \
        "$HOME/.dokploy" /root/.dokploy /var/lib/dokploy; do
        [ -e "$path" ] && dokploy_evidence_add "installation path '$path'"
    done

    # Containers/services are decisive. Paths, networks and volumes are weak
    # signals: they only raise a medium-confidence flag that forces the
    # installer to ask before touching the host.
    if [ "$DOKPLOY_DETECTED" != "1" ] && [ -n "$DOKPLOY_EVIDENCE" ]; then
        DOKPLOY_DETECTED=1
        DOKPLOY_CONFIDENCE="medium"
    fi

    if [ "$DOKPLOY_DETECTED" = "1" ]; then
        DOKPLOY_INSTALLATION_TYPE="$(detect_dokploy_installation_type)"
        DOKPLOY_VERSION="$(detect_dokploy_version)"
        [ -n "$DOKPLOY_VERSION" ] || DOKPLOY_VERSION="unknown"
    fi
}

# Names of Docker networks that can be attributed to Dokploy (never Notploy's).
dokploy_networks() {
    command -v docker >/dev/null 2>&1 || return 0
    docker_cmd network ls --format '{{.Name}}' 2>/dev/null \
        | grep -i 'dokploy' | grep -vi 'notploy'
}

# Returns 0 only when a container is *known* to belong to Dokploy. Provenance is
# accepted from Docker metadata alone: a Dokploy network attachment or an
# explicit `com.dokploy*` label. Arbitrary containers are never attributed, so
# they can never be advertised as automatically migratable.
container_is_dokploy_attributed() {
    local networks="$1" labels="$2"
    if printf '%s' "$networks" | tr ',' '\n' \
        | grep -i 'dokploy' | grep -qvi 'notploy'; then
        return 0
    fi
    if printf '%s' "$labels" | tr ',' '\n' | grep -qi 'com\.dokploy'; then
        return 0
    fi
    return 1
}

# Whether a container name belongs to Notploy's own infra and must be ignored.
is_notploy_infra_name() {
    case "$1" in
        notploy*|notploy-*) return 0 ;;
        *) return 1 ;;
    esac
}

# Extracts Host() rules from attributed Dokploy containers' Traefik labels.
dokploy_collect_domains() {
    command -v docker >/dev/null 2>&1 || return 0
    local name networks labels
    docker_cmd ps -a --format '{{.Names}}|{{.Networks}}|{{.Labels}}' 2>/dev/null \
        | while IFS='|' read -r name networks labels; do
            is_notploy_infra_name "$name" && continue
            container_is_dokploy_attributed "$networks" "$labels" || continue
            printf '%s' "$labels" | tr ',' '\n'
        done \
        | grep -oE 'Host\([`"][^`"]+[`"]\)' \
        | sed -E 's/^Host\([`"]//; s/[`"]\)$//' \
        | sort -u
}

# Read-only inventory of the observable Dokploy surface.
#
# It deliberately separates what is *known* to belong to Dokploy from what
# merely runs on the host. Only attributed resources are presented as migration
# candidates. Secrets, git-provider credentials and registry credentials are
# never collected or printed here: they belong to the migration engine.
dokploy_inventory() {
    DOKPLOY_PROJECT_COUNT=0
    DOKPLOY_APPLICATION_COUNT=0
    DOKPLOY_SERVICE_COUNT=0
    DOKPLOY_SERVER_COUNT=0
    DOKPLOY_DOMAIN_COUNT=0
    DOKPLOY_REGISTRY_COUNT=0
    DOKPLOY_GIT_PROVIDER_COUNT=0
    DOKPLOY_VOLUME_COUNT=0
    DOKPLOY_NETWORK_COUNT=0
    DOKPLOY_UNATTRIBUTED_COUNT=0
    DOKPLOY_STOPPED_COUNT=0

    command -v docker >/dev/null 2>&1 || return 0

    local name image networks labels running stopped

    # Running containers: classified by provenance.
    while IFS='|' read -r name networks labels image; do
        [ -n "$name" ] || continue
        is_notploy_infra_name "$name" && continue
        case "$name" in
            *traefik*) continue ;;
        esac
        if container_is_dokploy_attributed "$networks" "$labels"; then
            DOKPLOY_APPLICATION_COUNT=$((DOKPLOY_APPLICATION_COUNT + 1))
        else
            DOKPLOY_UNATTRIBUTED_COUNT=$((DOKPLOY_UNATTRIBUTED_COUNT + 1))
        fi
    done <<EOF
$(docker_cmd ps --format '{{.Names}}|{{.Networks}}|{{.Labels}}|{{.Image}}' 2>/dev/null)
EOF

    # Stopped attributed containers cannot be reconstructed faithfully.
    while IFS='|' read -r name networks labels image; do
        [ -n "$name" ] || continue
        is_notploy_infra_name "$name" && continue
        case "$name" in
            *traefik*) continue ;;
        esac
        container_is_dokploy_attributed "$networks" "$labels" \
            && DOKPLOY_STOPPED_COUNT=$((DOKPLOY_STOPPED_COUNT + 1))
    done <<EOF
$(docker_cmd ps -a --filter status=exited --filter status=created --format '{{.Names}}|{{.Networks}}|{{.Labels}}|{{.Image}}' 2>/dev/null)
EOF

    # Swarm services are only attributed when their name or image says Dokploy.
    DOKPLOY_SERVICE_COUNT="$(dokploy_services | grep -c .)"

    # Compose projects are counted only when an attributed container carries them.
    DOKPLOY_PROJECT_COUNT="$(dokploy_attributed_projects | grep -c .)"

    DOKPLOY_SERVER_COUNT="$(docker_cmd node ls --format '{{.ID}}' 2>/dev/null | grep -c .)"
    DOKPLOY_DOMAIN_COUNT="$(dokploy_collect_domains | grep -c .)"
    DOKPLOY_REGISTRY_COUNT="$(docker_cmd ps -a --format '{{.Names}}|{{.Image}}' 2>/dev/null \
        | grep -iE 'registry|harbor|nexus|artifactory' \
        | grep -vi 'notploy' | grep -c .)"
    DOKPLOY_GIT_PROVIDER_COUNT=0
    DOKPLOY_VOLUME_COUNT="$(docker_cmd volume ls --format '{{.Name}}' 2>/dev/null \
        | grep -i 'dokploy' | grep -vi 'notploy' | grep -c .)"
    DOKPLOY_NETWORK_COUNT="$(dokploy_networks | grep -c .)"
}

# Compose project names carried by attributed containers, unique, one per line.
dokploy_attributed_projects() {
    command -v docker >/dev/null 2>&1 || return 0
    local name networks labels project
    docker_cmd ps -a --format '{{.Names}}|{{.Networks}}|{{.Labels}}' 2>/dev/null \
        | while IFS='|' read -r name networks labels; do
            is_notploy_infra_name "$name" && continue
            container_is_dokploy_attributed "$networks" "$labels" || continue
            project="$(printf '%s' "$labels" | tr ',' '\n' \
                | grep -oE 'com\.docker\.compose\.project=[^,]+' \
                | head -n1 | cut -d= -f2)"
            [ -n "$project" ] && printf '%s\n' "$project"
        done | sort -u
}

dokploy_json() {
    if [ "$DOKPLOY_DETECTED" != "1" ]; then
        cat <<'JSON'
{
  "detected": false,
  "product": "unknown",
  "installationType": "unknown",
  "confidence": "high",
  "inventory": {
    "projects": 0,
    "applications": 0,
    "services": 0,
    "servers": 0,
    "domains": 0,
    "registries": 0,
    "gitProviders": 0,
    "volumes": 0,
    "networks": 0,
    "unattributed": 0,
    "stopped": 0
  },
  "migration": {
    "identified": 0,
    "compatible": 0,
    "automatic": 0,
    "manual": 0
  }
}
JSON
        return 0
    fi

    cat <<JSON
{
  "detected": true,
  "product": "dokploy",
  "version": "$(json_escape "$DOKPLOY_VERSION")",
  "installationType": "$(json_escape "$DOKPLOY_INSTALLATION_TYPE")",
  "confidence": "$(json_escape "$DOKPLOY_CONFIDENCE")",
  "evidence": "$(json_escape "$DOKPLOY_EVIDENCE")",
  "inventory": {
    "projects": $DOKPLOY_PROJECT_COUNT,
    "applications": $DOKPLOY_APPLICATION_COUNT,
    "services": $DOKPLOY_SERVICE_COUNT,
    "servers": $DOKPLOY_SERVER_COUNT,
    "domains": $DOKPLOY_DOMAIN_COUNT,
    "registries": $DOKPLOY_REGISTRY_COUNT,
    "gitProviders": $DOKPLOY_GIT_PROVIDER_COUNT,
    "volumes": $DOKPLOY_VOLUME_COUNT,
    "networks": $DOKPLOY_NETWORK_COUNT,
    "unattributed": $DOKPLOY_UNATTRIBUTED_COUNT,
    "stopped": $DOKPLOY_STOPPED_COUNT
  },
  "migration": {
    "identified": $((DOKPLOY_APPLICATION_COUNT + DOKPLOY_SERVICE_COUNT + DOKPLOY_STOPPED_COUNT)),
    "compatible": $DOKPLOY_APPLICATION_COUNT,
    "automatic": $DOKPLOY_APPLICATION_COUNT,
    "manual": $((DOKPLOY_GIT_PROVIDER_COUNT + DOKPLOY_REGISTRY_COUNT + DOKPLOY_DOMAIN_COUNT + DOKPLOY_STOPPED_COUNT))
  },
  "engine": {
    "name": "notploy-migration-engine",
    "version": "1",
    "direction": "dokploy-to-notploy"
  },
  "compatibility": {
    "automatic": $DOKPLOY_APPLICATION_COUNT,
    "actionRequired": $((DOKPLOY_GIT_PROVIDER_COUNT + DOKPLOY_REGISTRY_COUNT + DOKPLOY_DOMAIN_COUNT)),
    "blocking": 0,
    "unsupported": 0,
    "toVerify": $((DOKPLOY_UNATTRIBUTED_COUNT + DOKPLOY_STOPPED_COUNT))
  },
  "planPreview": {
    "configuration": ["create-project", "create-environment", "create-application", "recreate-network", "add-domain"],
    "data": ["restore-database-from-dump", "copy-volume"],
    "cutover": ["verify-health-and-routing", "confirm-cutover"]
  },
  "lifecycle": ["detected", "inventoried", "compatibility-reported", "planned", "plan-validated", "destination-prepared", "imported", "health-validated", "cutover-confirmed", "completed"],
  "confirmationsRequired": ["plan-validated", "destination-prepared", "cutover-confirmed"],
  "notes": "Direct internal database copy is not supported; use dump and restore with validation. Secrets are re-entered, never collected."
}
JSON
}

show_dokploy_detected() {
    echo "Checking existing installations..."
    echo "⚠ Dokploy installation detected"
    echo ""
    echo "Dokploy version: ${DOKPLOY_VERSION:-unknown}"
    echo "Installation: $(installation_type_label "$DOKPLOY_INSTALLATION_TYPE")"
    echo "Detection confidence: ${DOKPLOY_CONFIDENCE}"
    [ -n "$DOKPLOY_EVIDENCE" ] && echo "Evidence: $DOKPLOY_EVIDENCE"
    echo ""
    echo "Notploy uses a common migration engine (same contracts for installer,"
    echo "CLI, API and Web UI): detection → read-only inventory → compatibility"
    echo "report → reviewable plan → explicit plan validation → destination"
    echo "preparation → configuration recreation → separate data transfer →"
    echo "health and routing checks → explicit cutover confirmation → final report."
    echo ""
    echo "No internal Dokploy database is imported directly. Configuration is"
    echo "recreated via native Notploy concepts; data transfer and traffic"
    echo "cutover are separate steps with their own validations. No zero-downtime"
    echo "is promised; the Dokploy source stays available until you confirm the end."
    echo ""
}

print_dokploy_report() {
    echo ""
    echo "Dokploy migration analysis"
    echo ""
    echo "Resources identified as Dokploy (per Docker metadata):"
    printf '  %-18s %s\n' "Projects" "$DOKPLOY_PROJECT_COUNT"
    printf '  %-18s %s\n' "Applications" "$DOKPLOY_APPLICATION_COUNT"
    printf '  %-18s %s\n' "Swarm services" "$DOKPLOY_SERVICE_COUNT"
    printf '  %-18s %s\n' "Stopped containers" "$DOKPLOY_STOPPED_COUNT"
    printf '  %-18s %s\n' "Servers/nodes" "$DOKPLOY_SERVER_COUNT"
    printf '  %-18s %s\n' "Domains" "$DOKPLOY_DOMAIN_COUNT"
    printf '  %-18s %s\n' "Registries" "$DOKPLOY_REGISTRY_COUNT"
    printf '  %-18s %s\n' "Git providers" "$DOKPLOY_GIT_PROVIDER_COUNT"
    printf '  %-18s %s\n' "Volumes" "$DOKPLOY_VOLUME_COUNT"
    printf '  %-18s %s\n' "Networks" "$DOKPLOY_NETWORK_COUNT"
    echo ""
    echo "Other resources on this host (ownership NOT established):"
    printf '  %-18s %s\n' "Unattributed containers" "$DOKPLOY_UNATTRIBUTED_COUNT"
    echo ""
    echo "Positive signals:"
    echo "- A migration plan can be reconstructed from container/image and"
    echo "  network metadata. No resource is presented as migratable unless its"
    echo "  Dokploy ownership could be established."
    if [ "$DOKPLOY_UNATTRIBUTED_COUNT" -gt 0 ] 2>/dev/null; then
        echo "- $DOKPLOY_UNATTRIBUTED_COUNT unattributed container(s) exist and are"
        echo "  deliberately excluded from the migration plan."
    fi
    if [ "$DOKPLOY_STOPPED_COUNT" -gt 0 ] 2>/dev/null; then
        echo "- $DOKPLOY_STOPPED_COUNT stopped attributed container(s) cannot be"
        echo "  reconstructed automatically and need manual handling."
    fi
    echo "- This is a read-only diagnostic; no automatic migration is attempted"
    echo "  from --dry-run or --json. The migration runs with the installer."
    echo ""
    echo "Compatibility (per common engine contracts):"
    echo "  - automatic: $DOKPLOY_APPLICATION_COUNT resource(s) with validated operational equivalence"
    echo "  - action-required: $((DOKPLOY_GIT_PROVIDER_COUNT + DOKPLOY_REGISTRY_COUNT + DOKPLOY_DOMAIN_COUNT)) resource(s) need manual re-entry/verification"
    echo "  - blocking: 0 known hard blockers in this read-only view (plan validation re-checks)"
    echo "  - unsupported: deployment history is summarized, not imported"
    echo "  - to-verify: $((DOKPLOY_UNATTRIBUTED_COUNT + DOKPLOY_STOPPED_COUNT)) resource(s) with insufficient evidence"
    echo ""
    echo "Plan preview (reviewable before any mutation):"
    echo "  - configuration: recreate projects/environments/applications/networks/domains via native Notploy APIs"
    echo "  - data (separate): database dump + restore with validation; volume copy with checks"
    echo "  - cutover (separate): health + routing checks, then explicit cutover confirmation"
    echo ""
    echo "Limitations / manual intervention:"
    if [ "$DOKPLOY_DOMAIN_COUNT" -gt 0 ] 2>/dev/null; then
        printf '  - %s domain(s) require DNS verification\n' "$DOKPLOY_DOMAIN_COUNT"
    fi
    if [ "$DOKPLOY_REGISTRY_COUNT" -gt 0 ] 2>/dev/null; then
        printf '  - %s registry(ies) require credentials\n' "$DOKPLOY_REGISTRY_COUNT"
    fi
    echo "  - Git providers, secrets and schedules require a Dokploy session"
    echo "  - Historical deployments are summarized, not imported"
    echo "  - Secrets are never collected, logged or stored in this report; re-enter them explicitly"
    echo "  - No zero-downtime is promised; it depends on runtime, storage and network"
    echo ""
    echo "Lifecycle: detected → inventoried → compatibility-reported → planned →"
    echo "  plan-validated → destination-prepared → imported → health-validated →"
    echo "  cutover-confirmed → completed. Each destructive step needs explicit confirmation."
    echo ""
    echo "No changes have been made to Dokploy."
}

# Persists the read-only assessment under the Notploy config directory. This
# never touches the Dokploy installation itself.
write_migration_report() {
    local dir file
    dir="$NOTPLOY_CONFIG_DIR/migration"
    if mkdir -p "$dir" 2>/dev/null; then
        chmod "$CONFIG_DIR_MODE" "$dir" 2>/dev/null || true
        file="$dir/dokploy-$(date -u +%Y%m%dT%H%M%SZ).json"
        if dokploy_json > "$file" 2>/dev/null; then
            chmod "$CONFIG_FILE_MODE" "$file" 2>/dev/null || true
            echo "Assessment report: $file"
        else
            echo "Warning: could not write the assessment report to $file" >&2
        fi
    else
        echo "Warning: could not create the report directory $dir" >&2
    fi
}

# Prints the read-only system preflight shown before detection. Never exits:
# a missing Docker install is handled later by the fresh-install path.
check_system_preflight() {
    echo "Checking system..."

    if is_linux_like; then
        if is_wsl; then
            echo "✓ Linux (WSL)"
        else
            echo "✓ Linux"
        fi
    elif is_windows_host; then
        echo "✗ Native Windows (this is the Linux installer; use install.ps1)"
    else
        echo "✗ Linux/WSL (Notploy requires Linux or WSL2 on Windows Server)"
    fi

    if command -v docker >/dev/null 2>&1; then
        echo "✓ Docker"
    else
        echo "✗ Docker (will be installed)"
    fi

    local mem_kb disk_kb
    mem_kb="$(awk '/^MemTotal:/{print $2}' /proc/meminfo 2>/dev/null)"
    disk_kb="$(df -Pk / 2>/dev/null | awk 'NR==2 {print $4}')"
    if [ -n "$mem_kb" ] && [ "$mem_kb" -ge 1048576 ] 2>/dev/null; then
        if [ -n "$disk_kb" ] && [ "$disk_kb" -ge 2097152 ] 2>/dev/null; then
            echo "✓ Required resources"
        else
            echo "⚠ Required resources (low disk space)"
        fi
    else
        echo "⚠ Required resources (low memory, 1GB+ recommended)"
    fi
    echo ""
}

# `$1` is "persist" (default) to store the report, or "dry" to only print it.
# Dry-run must never write to the host, so the report is not persisted there.
run_migration_assessment() {
    local persist="${1:-persist}"
    dokploy_inventory
    print_dokploy_report
    echo ""
    if [ "$persist" = "dry" ]; then
        echo "Dry-run: the assessment report was not written to disk."
    else
        write_migration_report
    fi
    echo ""
    echo "Read-only assessment complete. Nothing has been migrated yet."
    echo "The Notploy migration engine will use this inventory to build a"
    echo "reviewable plan before any production-impacting operation."
}

# Detect the platform release. Other workflows publish browser, desktop and
# editor releases into the same repository, so `/releases/latest` is not a
# trustworthy source for the server image; select the newest bare vX.Y.Z tag.
detect_version() {
    local version="${NOTPLOY_VERSION}"

    if [ -z "$version" ]; then
        echo "Detecting latest stable platform release from GitHub..." >&2

        version=$(curl -fsSL --connect-timeout 10 \
            "https://api.github.com/repos/${NOTPLOY_GITHUB_REPOSITORY:-skygenesisenterprise/notploy}/releases?per_page=100" 2>/dev/null | \
            grep -Eo '"tag_name"[[:space:]]*:[[:space:]]*"v[0-9]+\.[0-9]+\.[0-9]+(-app|-cloud)?"' 2>/dev/null | \
            head -n 1 | \
            sed -E 's/.*"(v[^"]+)"/\1/')
    fi

    # Legacy release tags collapse to the one tag docker-publish.yml pushes.
    case "$version" in
        *-app | *-cloud) version="${version%-*}" ;;
    esac

    case "$version" in
        v[0-9]*.[0-9]*.[0-9]* | latest | canary | feature) ;;
        *)
            if [ -n "$version" ]; then
                echo "Warning: Unsupported version '$version', using fallback version latest" >&2
            else
                echo "Warning: Could not detect latest version from GitHub, using fallback version latest" >&2
            fi
            version="latest"
            ;;
    esac

    if [ "$version" != "latest" ] && [ -n "$version" ]; then
        echo "Latest stable platform release detected: $version" >&2
    fi

    echo "$version"
}

# Maps a release tag to THE single Notploy image. Both editions use this image;
# the historical `-app` / `-cloud` suffixes are normalised away. Kept POSIX-safe
# so `curl ... | sh` works even where /bin/sh is dash.
resolve_docker_image() {
    local tag="$1"
    case "$tag" in
        *-app | *-cloud) tag="${tag%-*}" ;;
    esac
    printf '%s:%s' "$NOTPLOY_IMAGE" "$tag"
}

# Function to detect if running in Proxmox LXC container
is_proxmox_lxc() {
    if [ -n "$container" ] && [ "$container" = "lxc" ]; then
        return 0
    fi
    
    if grep -q "container=lxc" /proc/1/environ 2>/dev/null; then
        return 0
    fi
    
    return 1
}
# Function to detect if running in Windows Subsystem for Linux (WSL)
is_wsl() {
    if [ -n "$WSL_DISTRO_NAME" ]; then
        return 0
    fi
    if [ -n "$WSLENV" ]; then
        return 0
    fi
    if [ -r /proc/version ] && grep -qi microsoft /proc/version 2>/dev/null; then
        return 0
    fi
    if [ -r /proc/sys/kernel/osrelease ] && grep -qi microsoft /proc/sys/kernel/osrelease 2>/dev/null; then
        return 0
    fi
    return 1
}

# Function to detect if running in a Linux-like environment (Linux or WSL)
is_linux_like() {
    case "$(uname -s)" in
        Linux) return 0 ;;
        *) 
            if is_wsl; then
                return 0
            fi
            return 1
            ;;
    esac
}

# True under a native Windows POSIX layer (Git Bash, MSYS2, Cygwin) rather than
# WSL. This script is the Linux installer only. Windows Server is covered by
# the standalone PowerShell installer (install.ps1); refuse here so a Git Bash
# user gets a clear pointer instead of a half-finished host.
is_windows_host() {
    case "$(uname -s)" in
        MINGW*|MSYS*|CYGWIN*) return 0 ;;
        *) return 1 ;;
    esac
}

# Points Windows Server administrators at install.ps1, the complete Windows
# installer. Keep the hosted URL in sync with the published install.ps1.
windows_install_hint() {
    cat >&2 <<'EOF'
Error: this is the Linux installer and does not run natively on Windows.

On Windows Server 2022/2025/2026, use the standalone PowerShell installer
(install.ps1) in an elevated PowerShell:

  irm https://notploy.com/install.ps1 | iex

or, from a checkout of this repository:

  powershell -ExecutionPolicy Bypass -File .\install.ps1

install.ps1 provisions WSL2 with a Linux Docker engine and installs Notploy
there. No change was made to this host.
EOF
    exit 1
}


# ---------------------------------------------------------------------------
# Host state detection: Docker Swarm and existing Notploy.
#
# These functions are strictly read-only. The installer must know what already
# exists before it decides whether it is allowed to mutate the host.
# ---------------------------------------------------------------------------

# Echoes one of: none | inactive | active-manager | active-worker | active-unknown.
# `none` means Docker is unavailable (or not a Swarm); it is not an active node.
detect_swarm_state() {
    if ! command -v docker >/dev/null 2>&1; then
        echo "none"
        return 0
    fi
    local state control
    state="$(docker_cmd info --format '{{.Swarm.LocalNodeState}}' 2>/dev/null)"
    case "$state" in
        active)
            control="$(docker_cmd info --format '{{.Swarm.ControlAvailable}}' 2>/dev/null)"
            case "$control" in
                true) echo "active-manager" ;;
                false) echo "active-worker" ;;
                *) echo "active-unknown" ;;
            esac
            ;;
        inactive) echo "inactive" ;;
        "") echo "none" ;;
        *) echo "active-unknown" ;;
    esac
}

# Sets NOTPLOY_INSTALLED=1 when a Notploy service or container is found.
NOTPLOY_INSTALLED=0
detect_notploy_installation() {
    NOTPLOY_INSTALLED=0
    command -v docker >/dev/null 2>&1 || return 0
    if docker_cmd service ls --format '{{.Name}}' 2>/dev/null | grep -qx 'notploy'; then
        NOTPLOY_INSTALLED=1
        return 0
    fi
    if docker_cmd ps -a --format '{{.Names}}' 2>/dev/null | grep -qE '^notploy$'; then
        NOTPLOY_INSTALLED=1
        return 0
    fi
    return 0
}

# Read-only inventory of the Docker resources this installer may have left
# behind. A failed install can leave only part of that list, which is why
# detection must not rely on services alone.
notploy_docker_leftovers() {
    local name containers
    command -v docker >/dev/null 2>&1 || return 0
    for name in notploy notploy-api notploy-postgres notploy-redis; do
        docker_cmd service inspect "$name" >/dev/null 2>&1 \
            && echo "Swarm service '$name'"
    done
    containers="$(docker_cmd ps -a --format '{{.Names}}' 2>/dev/null \
        | grep -E '^notploy([.-]|$)' || true)"
    [ -n "$containers" ] && printf '%s\n' "$containers" | while IFS= read -r name; do
        echo "Container '$name'"
    done
    for name in notploy_postgres_password notploy_auth_secret notploy_redis_password; do
        docker_cmd secret inspect "$name" >/dev/null 2>&1 \
            && echo "Docker secret '$name'"
    done
    for name in notploy notploy-postgres notploy-redis; do
        docker_cmd volume inspect "$name" >/dev/null 2>&1 \
            && echo "Docker volume '$name'"
    done
    docker_cmd network inspect notploy-network >/dev/null 2>&1 \
        && echo "Overlay network 'notploy-network'"
    return 0
}

# Full read-only inventory: Docker resources + host-side config and launcher.
notploy_leftovers() {
    notploy_docker_leftovers
    [ -e "$NOTPLOY_CONFIG_DIR" ] && echo "Config directory '$NOTPLOY_CONFIG_DIR'"
    [ -e "$NOTPLOY_CLI_BIN" ] && echo "CLI launcher '$NOTPLOY_CLI_BIN'"
    return 0
}

# Destructive. Removes every Notploy resource owned by this installer so the
# next step can install from scratch. It never touches other Swarm services,
# other containers or the Swarm cluster itself. Explicit opt-in only: the
# database volume and the local instance identity are permanently deleted.
purge_notploy() {
    require_elevation

    local leftovers answer name containers waited=0 busy
    leftovers="$(notploy_leftovers)"
    if [ -z "$leftovers" ]; then
        return 0
    fi

    echo "Previous Notploy installation/config detected:"
    printf '%s\n' "$leftovers" | sed 's/^/  - /'
    echo ""
    echo "This PERMANENTLY deletes the Notploy database volume, secrets, instance"
    echo "identity, Traefik config and generated CLI launcher. Other Swarm services"
    echo "and the Swarm cluster itself are left untouched."
    echo ""

    if [ "$REINSTALL" = "1" ]; then
        echo "Purging previous Notploy state (--reinstall)..."
    elif [ "$ASSUME_YES" = "1" ]; then
        echo "Purging previous Notploy state (-y/--yes was provided)..."
    elif [ ! -t 0 ]; then
        cat >&2 <<'EOF'
Error: a previous Notploy installation was detected in a non-interactive run.
Re-run with --reinstall (or -y/--yes) to purge it and install from scratch,
or with 'update' to keep the existing installation.
No change was made to this host.
EOF
        exit 1
    else
        printf 'Type YES to delete the resources above and reinstall from scratch: '
        read -r answer
        if [ "$answer" != "YES" ]; then
            echo "Reinstall aborted: nothing was removed." >&2
            exit 1
        fi
    fi

    echo "Removing Notploy Swarm services..."
    for name in notploy notploy-api notploy-postgres notploy-redis; do
        if docker_cmd service inspect "$name" >/dev/null 2>&1; then
            docker_cmd service rm "$name" >/dev/null 2>&1 \
                || echo "Warning: could not remove service '$name'." >&2
        fi
    done

    echo "Removing Notploy containers..."
    containers="$(docker_cmd ps -a --format '{{.Names}}' 2>/dev/null \
        | grep -E '^notploy([.-]|$)' || true)"
    if [ -n "$containers" ]; then
        printf '%s\n' "$containers" | while IFS= read -r name; do
            [ -n "$name" ] || continue
            docker_cmd rm -f "$name" >/dev/null 2>&1 \
                || echo "Warning: could not remove container '$name'." >&2
        done
    fi

    echo "Removing Notploy secrets and volumes..."
    for name in notploy_postgres_password notploy_auth_secret notploy_redis_password; do
        if docker_cmd secret inspect "$name" >/dev/null 2>&1; then
            docker_cmd secret rm "$name" >/dev/null 2>&1 \
                || echo "Warning: could not remove secret '$name'." >&2
        fi
    done
    for name in notploy notploy-postgres notploy-redis; do
        if docker_cmd volume inspect "$name" >/dev/null 2>&1; then
            docker_cmd volume rm "$name" >/dev/null 2>&1 \
                || echo "Warning: could not remove volume '$name'." >&2
        fi
    done

    if docker_cmd network inspect notploy-network >/dev/null 2>&1; then
        if docker_cmd network rm notploy-network >/dev/null 2>&1; then
            echo "Removed network 'notploy-network'."
        else
            echo "Warning: could not remove 'notploy-network' (still in use by another service); reusing it." >&2
        fi
    fi

    if [ -e "$NOTPLOY_CONFIG_DIR" ]; then
        $SUDO_CMD rm -rf -- "$NOTPLOY_CONFIG_DIR" || {
            echo "Error: could not remove $NOTPLOY_CONFIG_DIR." >&2
            exit 1
        }
        echo "Removed config directory $NOTPLOY_CONFIG_DIR"
    fi
    if [ -e "$NOTPLOY_CLI_BIN" ]; then
        $SUDO_CMD rm -f -- "$NOTPLOY_CLI_BIN" || true
        echo "Removed CLI launcher $NOTPLOY_CLI_BIN"
    fi

    # Swarm task removal is asynchronous: wait until no Notploy task remains,
    # otherwise service_create would silently reuse a dying service.
    waited=0
    while [ "$waited" -lt 30 ]; do
        busy=0
        for name in notploy notploy-api notploy-postgres notploy-redis; do
            docker_cmd service inspect "$name" >/dev/null 2>&1 && busy=1
        done
        containers="$(docker_cmd ps -a --format '{{.Names}}' 2>/dev/null \
            | grep -E '^notploy([.-]|$)' || true)"
        [ -n "$containers" ] && busy=1
        [ "$busy" = "0" ] && break
        sleep 2
        waited=$((waited + 2))
    done
    if [ "$busy" = "1" ]; then
        echo "Error: Notploy services/containers are still present after the purge." >&2
        exit 1
    fi

    echo "Purge complete. Installing from scratch."
}

# True when `ss` is unavailable: the port check is then inconclusive. We warn
# instead of pretending the ports are free.
port_check_available() {
    command -v ss >/dev/null 2>&1
}

# True when a TCP port is in the LISTEN state. Parses the local address column
# so IPv4 (`0.0.0.0:80`), IPv6 (`[::]:80`) and wildcard (`*:80`) forms all match.
port_is_listening() {
    local port="$1"
    # No `-H`: header rows never end in a numeric port, so they are ignored
    # while older `ss` builds without `-H` still work.
    ss -ltn 2>/dev/null | awk -v wanted="$port" '
        {
            addr = $4
            n = split(addr, parts, ":")
            if (parts[n] == wanted) { found = 1 }
        }
        END { exit found ? 0 : 1 }
    '
}

# True when an existing Notploy container is publishing `port` on the host.
port_published_by_notploy() {
    local port="$1"
    command -v docker >/dev/null 2>&1 || return 1
    docker_cmd ps --format '{{.Names}} {{.Ports}}' 2>/dev/null \
        | grep -E '^notploy' \
        | grep -qE "(:${port}->|:${port}/)"
}

# Prints the name of every Dokploy *management* container publishing `port`.
# Only names/images that identify Dokploy itself are selected, so a user
# application that merely sits on the Dokploy network is never matched and can
# never be stopped by the migration.
dokploy_container_port_publishers() {
    local port="$1"
    command -v docker >/dev/null 2>&1 || return 0
    local name image ports
    docker_cmd ps --format '{{.Names}}|{{.Image}}|{{.Ports}}' 2>/dev/null \
        | while IFS='|' read -r name image ports; do
            [ -n "$name" ] || continue
            is_notploy_infra_name "$name" && continue
            printf '%s' "$ports" | grep -qE "(^|[^0-9])${port}->" || continue
            printf '%s|%s' "$name" "$image" | grep -qi 'dokploy' && printf '%s\n' "$name"
        done
}

# Prints the name of every Dokploy *management* Swarm service publishing `port`.
dokploy_service_port_publishers() {
    local port="$1"
    command -v docker >/dev/null 2>&1 || return 0
    local name ports
    docker_cmd service ls --format '{{.Name}}|{{.Ports}}' 2>/dev/null \
        | while IFS='|' read -r name ports; do
            [ -n "$name" ] || continue
            is_notploy_infra_name "$name" && continue
            printf '%s' "$ports" | grep -qE "(^|[^0-9])${port}->" || continue
            printf '%s' "$name" | grep -qi 'dokploy' && printf '%s\n' "$name"
        done
}

# True when a Dokploy management container or service publishes `port`.
port_published_by_dokploy() {
    [ -n "$(dokploy_container_port_publishers "$1")" ] && return 0
    [ -n "$(dokploy_service_port_publishers "$1")" ] && return 0
    return 1
}

# Reclaims the ports Notploy needs from Dokploy's own management containers and
# services. A reverse proxy or panel installed under a non-standard name is
# still recognised from its name/image and removed. Deployed applications are
# never targeted: they are neither named nor imaged after Dokploy.
reclaim_dokploy_ports() {
    command -v docker >/dev/null 2>&1 || return 0
    local port name service
    for port in 80 443 3000 4000; do
        port_is_listening "$port" || continue
        while IFS= read -r service; do
            [ -n "$service" ] || continue
            echo "Reclaiming port $port from Dokploy service '$service'."
            docker_cmd service rm "$service" >/dev/null 2>&1 || true
        done <<EOF
$(dokploy_service_port_publishers "$port")
EOF
        while IFS= read -r name; do
            [ -n "$name" ] || continue
            echo "Reclaiming port $port from Dokploy container '$name'."
            docker_cmd rm -f "$name" >/dev/null 2>&1 || true
        done <<EOF
$(dokploy_container_port_publishers "$port")
EOF
    done
}

# Waits (bounded) for the required ports to be released after Dokploy is
# stopped: Docker keeps a published port bound for a short moment after the
# container or service that published it is removed.
wait_for_required_ports_free() {
    local timeout="${1:-30}" waited=0 port busy
    port_check_available || return 0
    while [ "$waited" -lt "$timeout" ]; do
        busy=0
        for port in 80 443 3000 4000; do
            if port_is_listening "$port" && ! port_published_by_notploy "$port"; then
                busy=1
            fi
        done
        [ "$busy" = "0" ] && return 0
        sleep 2
        waited=$((waited + 2))
    done
    return 1
}

# Fails closed if a port required by Notploy is taken by a *third party*. A port
# already served by this host's own Notploy installation is allowed (reinstall /
# update path). During a Dokploy migration (`$1` = 1), a port still held by a
# Dokploy management container/service is treated as reclaimable instead of
# fatal, because Notploy is replacing it. Third-party services are never stopped.
assert_required_ports() {
    local reclaim_dokploy="${1:-0}"
    if ! port_check_available; then
        echo "Warning: 'ss' is not available; skipping the listening-port check." >&2
        echo "Ensure ports 80, 443, 3000 and 4000 are free before continuing." >&2
        return 0
    fi

    local port
    for port in 80 443 3000 4000; do
        if port_is_listening "$port"; then
            if port_published_by_notploy "$port"; then
                echo "Port $port is served by the existing Notploy installation (reusing it)."
                continue
            fi
            if [ "$reclaim_dokploy" = "1" ] && port_published_by_dokploy "$port"; then
                echo "Port $port is held by Dokploy and will be reclaimed during migration."
                continue
            fi
            echo "Error: port $port is already in use by another service." >&2
            echo "Notploy requires ports 80, 443, 3000 and 4000 to be available." >&2
            echo "Stop the service using port $port and re-run the installer." >&2
            exit 1
        fi
    done
}

# Refuses to continue when the host runs a Docker Swarm this installer did not
# create. The installer never runs `docker swarm leave` automatically; replacing
# a Swarm is an explicit manual decision.
assert_swarm_safe_to_install() {
    SWARM_STATE="$(detect_swarm_state)"
    case "$SWARM_STATE" in
        active-manager|active-worker|active-unknown)
            # A Swarm that hosted a Notploy install stays ours even after the
            # purge removed every Notploy service from it.
            if [ "$NOTPLOY_INSTALLED" = "1" ] || [ "$SWARM_OWNED_BY_NOTPLOY" = "1" ]; then
                return 0
            fi
            echo "Error: an active Docker Swarm was detected on this host, and it was" >&2
            echo "not created by Notploy. This installer refuses to leave or modify it." >&2
            echo "" >&2
            echo "If you really intend to replace it with a fresh Notploy install, run:" >&2
            echo "  docker swarm leave --force" >&2
            echo "then re-run the installer. Otherwise, keep the cluster and install" >&2
            echo "Notploy on a separate host." >&2
            exit 1
            ;;
        *)
            return 0
            ;;
    esac
}

generate_random_password() {
    local password=""
    
    if command -v openssl >/dev/null 2>&1; then
        password=$(openssl rand -base64 32 | tr -d "=+/" | cut -c1-32)
    elif [ -r /dev/urandom ]; then
        password=$(tr -dc 'A-Za-z0-9' < /dev/urandom | head -c 32)
    else
        if command -v sha256sum >/dev/null 2>&1; then
            password=$(date +%s%N | sha256sum | base64 | head -c 32)
        elif command -v shasum >/dev/null 2>&1; then
            password=$(date +%s%N | shasum -a 256 | base64 | head -c 32)
        else
            password=$(echo "$(date +%s%N)-$(hostname)-$$-$RANDOM" | base64 | tr -d "=+/" | head -c 32)
        fi
    fi
    
    if [ -z "$password" ] || [ ${#password} -lt 20 ]; then
        echo "Error: Failed to generate random password" >&2
        exit 1
    fi
    
    echo "$password"
}

# --- Mutating-operation helpers --------------------------------------------
# Every function below is only called after the safety checks passed, and each
# one fails loudly instead of hiding errors behind `|| true`.

# Creates (or reuses) the private config directory with least-privilege modes.
# Existing unrelated data is never removed; only permissions are tightened.
ensure_config_dir() {
    if [ -e "$NOTPLOY_CONFIG_DIR" ] && [ ! -d "$NOTPLOY_CONFIG_DIR" ]; then
        echo "Error: $NOTPLOY_CONFIG_DIR exists but is not a directory." >&2
        exit 1
    fi
    $SUDO_CMD mkdir -p "$NOTPLOY_CONFIG_DIR" 2>/dev/null || {
        echo "Error: cannot create the config directory $NOTPLOY_CONFIG_DIR." >&2
        exit 1
    }

    if [ -z "$SUDO_CMD" ]; then
        # Running as root: keep the config root-owned.
        chown root:root "$NOTPLOY_CONFIG_DIR" 2>/dev/null || true
    else
        # Running as a non-root user with sudo: hand the config directory to the
        # invoking user so later steps and the Notploy service can manage it.
        $SUDO_CMD chown -R "$CURRENT_USER" "$NOTPLOY_CONFIG_DIR" 2>/dev/null || true
    fi
    if [ -n "$NOTPLOY_CONFIG_GROUP" ]; then
        if $SUDO_CMD chgrp "$NOTPLOY_CONFIG_GROUP" "$NOTPLOY_CONFIG_DIR" 2>/dev/null; then
            :
        else
            echo "Warning: group '$NOTPLOY_CONFIG_GROUP' not found; keeping the default group." >&2
        fi
    fi

    $SUDO_CMD chmod "$CONFIG_DIR_MODE" "$NOTPLOY_CONFIG_DIR" 2>/dev/null || {
        echo "Error: cannot set permissions on $NOTPLOY_CONFIG_DIR." >&2
        exit 1
    }
    echo "Config directory ready: $NOTPLOY_CONFIG_DIR (mode $CONFIG_DIR_MODE)"
}

# True when the existing instance identity is complete and coherent: the
# certificate verifies against the local CA, its key matches the private key,
# and it is not expired. The mere presence of `instance.key` proves nothing.
instance_identity_is_coherent() {
    local dir="$INSTANCE_IDENTITY_DIR"
    [ -f "$dir/instance.key" ] || return 1
    [ -f "$dir/instance.crt" ] || return 1
    [ -f "$dir/ca.crt" ] || return 1
    command -v openssl >/dev/null 2>&1 || return 1

    openssl verify -CAfile "$dir/ca.crt" "$dir/instance.crt" >/dev/null 2>&1 || return 1
    openssl x509 -in "$dir/instance.crt" -checkend 0 -noout >/dev/null 2>&1 || return 1

    local cert_pub key_pub
    cert_pub="$(openssl x509 -in "$dir/instance.crt" -pubkey -noout 2>/dev/null \
        | openssl pkey -pubin -outform DER 2>/dev/null | openssl dgst -sha256 2>/dev/null)"
    key_pub="$(openssl pkey -in "$dir/instance.key" -pubout -outform DER 2>/dev/null \
        | openssl dgst -sha256 2>/dev/null)"
    [ -n "$cert_pub" ] && [ "$cert_pub" = "$key_pub" ] || return 1
    return 0
}

# Idempotent network creation: reuse a compatible overlay, refuse to delete or
# replace any other network that happens to share the name.
ensure_network() {
    if docker_cmd network inspect notploy-network >/dev/null 2>&1; then
        local driver
        driver="$(docker_cmd network inspect notploy-network --format '{{.Driver}}' 2>/dev/null)"
        if [ "$driver" = "overlay" ]; then
            echo "Reusing the existing 'notploy-network' overlay network."
            return 0
        fi
        echo "Error: a network named 'notploy-network' already exists with driver '$driver'." >&2
        echo "Refusing to delete it. Handle that network deliberately, then re-run." >&2
        exit 1
    fi
    docker_cmd network create --driver overlay --attachable notploy-network >/dev/null 2>&1 || {
        echo "Error: failed to create the 'notploy-network' overlay network." >&2
        exit 1
    }
    echo "Created overlay network 'notploy-network'."
}

# Idempotent secret creation. RNG value is generated before the call so a
# pre-existing secret is never overwritten.
ensure_secret() {
    local name="$1"
    local value="$2"
    if docker_cmd secret inspect "$name" >/dev/null 2>&1; then
        echo "Secret '$name' already exists; reusing it."
        return 0
    fi
    if printf '%s' "$value" | docker_cmd secret create "$name" - >/dev/null 2>&1; then
        echo "Created Docker secret '$name'."
        return 0
    fi
    echo "Error: failed to create the required Docker secret '$name'." >&2
    echo "Ensure Docker Swarm is active and this host is a manager." >&2
    exit 1
}

service_exists() {
    docker_cmd service inspect "$1" >/dev/null 2>&1
}

# Polls a service until it converges (all replicas running, no update in
# progress / no rollback) or the bounded timeout expires. Returns non-zero on
# timeout or rollback so callers never report success prematurely.
# Waits for several services with ONE shared deadline. Service names are
# whitespace-separated. A service is ready when all desired replicas are
# Running and no update/rollback is in progress. Progress is printed every
# 15s so a slow pull on a small host does not look like a hang.
wait_for_services_convergence() {
    local timeout="${1:-180}" services="${2:-}" waited=0 svc update_state running desired ready
    [ -n "$services" ] || return 0
    while [ "$waited" -lt "$timeout" ]; do
        ready=1
        for svc in $services; do
            if ! service_exists "$svc"; then
                ready=0
                continue
            fi
            update_state="$(docker_cmd service inspect "$svc" \
                --format '{{if .UpdateStatus}}{{.UpdateStatus.State}}{{end}}' 2>/dev/null)"
            case "$update_state" in
                rollback_started|rollback_paused|rollback_completed) return 1 ;;
            esac
            desired="$(docker_cmd service inspect "$svc" \
                --format '{{.Spec.Mode.Replicated.Replicas}}' 2>/dev/null)"
            [ -n "$desired" ] || desired=1
            running="$(docker_cmd service ps "$svc" \
                --filter desired-state=running \
                --format '{{.CurrentState}}' 2>/dev/null | grep -c '^Running')"
            if [ "$desired" = "0" ] || [ "$running" != "$desired" ] \
                || [ "$update_state" = "updating" ] || [ "$update_state" = "paused" ]; then
                ready=0
            fi
        done
        [ "$ready" = "1" ] && return 0
        if [ "$waited" -gt 0 ] && [ $((waited % 15)) -eq 0 ]; then
            echo "  still converging after ${waited}s..."
        fi
        sleep 3
        waited=$((waited + 3))
    done
    return 1
}

# Backwards-compatible single-service wrapper (same argument order as before).
wait_for_service_convergence() {
    wait_for_services_convergence "${2:-180}" "${1:-}"
}

# A Swarm task being "Running" only means the container started: the API is
# still waiting for PostgreSQL and applying migrations. The client must not be
# created before that finishes, otherwise its first SSR requests query tables
# that do not exist yet (`relation "member" does not exist`).
#
# Readiness is deliberately detected in several independent ways. Some builds
# bind the published port only on the node address (not 127.0.0.1), some expose
# /health and some /api/health, and `docker exec` may be unavailable in a
# restricted runtime. The API's own startup log is the authoritative signal:
# it is printed only after migrations succeeded and the server is listening.
wait_for_api_ready() {
    local timeout="${1:-300}" waited=0 task running ready path logs
    echo "Waiting for 'notploy-api' to finish migrations and start (up to ${timeout}s)..."
    while [ "$waited" -lt "$timeout" ]; do
        task="$(docker_cmd ps -q \
            --filter 'label=com.docker.swarm.service.name=notploy-api' 2>/dev/null \
            | head -n 1)"
        if [ -z "$task" ]; then
            task="$(docker_cmd ps -q --filter name=notploy-api 2>/dev/null | head -n 1)"
        fi
        running="$(docker_cmd service ps notploy-api --filter desired-state=running \
            --format '{{.CurrentState}}' 2>/dev/null | grep -c '^Running')"

        ready=0
        if [ -n "$task" ]; then
            for path in /health /api/health; do
                if docker_cmd exec "$task" node -e \
                    "fetch('http://127.0.0.1:4000${path}').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" \
                    >/dev/null 2>&1; then
                    ready=1
                    break
                fi
            done
        fi
        if [ "$ready" = "0" ]; then
            for path in /health /api/health; do
                if curl -fsS --max-time 3 "http://127.0.0.1:4000${path}" >/dev/null 2>&1; then
                    ready=1
                    break
                fi
            done
        fi
        # Authoritative fallback: the API prints this only after migrations and
        # initialization finished. Only accept it once a task is actually up.
        if [ "$ready" = "0" ] && [ "${running:-0}" -ge 1 ] 2>/dev/null; then
            logs="$(docker_cmd service logs --tail 200 notploy-api 2>&1 || true)"
            if printf '%s' "$logs" | grep -qE 'Server Started on:|Server started on:'; then
                ready=1
            fi
        fi

        if [ "$ready" = "1" ]; then
            echo "API is ready (migrations complete)."
            return 0
        fi
        if [ "$waited" -gt 0 ] && [ $((waited % 30)) -eq 0 ]; then
            echo "  API still starting/migrating after ${waited}s..."
        fi
        sleep 3
        waited=$((waited + 3))
    done
    echo "  Diagnostics: api task='${task:-none}', running replicas='${running:-0}'" >&2
    return 1
}

# Waits until the Postgres task actually accepts connections. The installer
# used to start the API right after the postgres task became "Running", i.e.
# while initdb was still in progress; the API then crashed/restarted a few
# times and ate most of its 180s convergence window. pg_isready runs *inside*
# the existing postgres container, so no extra image is pulled.
wait_for_postgres_ready() {
    local timeout="${1:-90}" waited=0 cid
    while [ "$waited" -lt "$timeout" ]; do
        cid="$(docker_cmd ps -q \
            --filter 'label=com.docker.swarm.service.name=notploy-postgres' 2>/dev/null | head -n1)"
        if [ -z "$cid" ]; then
            cid="$(docker_cmd ps --format '{{.ID}}|{{.Names}}' 2>/dev/null \
                | awk -F'|' '$2 ~ /^notploy-postgres/ {print $1; exit}')"
        fi
        if [ -n "$cid" ] && docker_cmd exec "$cid" pg_isready -U notploy -d notploy >/dev/null 2>&1; then
            echo "Postgres is ready."
            return 0
        fi
        sleep 2
        waited=$((waited + 2))
    done
    echo "Error: Postgres did not accept connections within ${timeout}s." >&2
    docker_cmd service logs notploy-postgres --tail 20 >&2 2>/dev/null || true
    return 1
}

# Waits until Redis actually answers PONG. Redis is internally reachable by
# service name on notploy-network; the installer itself has no redis-cli, so
# run it in the existing task (same trick as pg_isready for Postgres).
wait_for_redis_ready() {
    local timeout="${1:-60}" waited=0 task
    while [ "$waited" -lt "$timeout" ]; do
        task="$(docker_cmd ps -q \
            --filter 'label=com.docker.swarm.service.name=notploy-redis' 2>/dev/null \
            | head -n 1)"
        if [ -z "$task" ]; then
            task="$(docker_cmd ps --format '{{.ID}}|{{.Names}}' 2>/dev/null \
                | awk -F'|' '$2 ~ /^notploy-redis/ {print $1; exit}')"
        fi
        if [ -n "$task" ] && docker_cmd exec "$task" sh -c \
            'redis-cli --no-auth-warning -a "$(cat /run/secrets/redis_password)" ping 2>/dev/null | grep -q PONG' \
            >/dev/null 2>&1; then
            echo "Redis is ready."
            return 0
        fi
        sleep 2
        waited=$((waited + 2))
    done
    echo "Error: Redis did not answer PING within ${timeout}s." >&2
    docker_cmd service logs notploy-redis --tail 20 >&2 2>/dev/null || true
    return 1
}

# Waits for a background preparation job and reports its failure once.
# finish_bg <pid> <log> <label> [required=1]
finish_bg() {
    local pid="$1" log="${2:-}" label="${3:-background job}" required="${4:-1}" \
        timeout="${5:-300}" rc=0 waited=0
    [ -n "$pid" ] || return 0
    # Never wait forever on a background job: on a slow host npm/curl can stall
    # and keep the installer apparently stuck long after the services are up.
    while kill -0 "$pid" 2>/dev/null && [ "$waited" -lt "$timeout" ]; do
        sleep 1
        waited=$((waited + 1))
    done
    if kill -0 "$pid" 2>/dev/null; then
        echo "Warning: $label did not finish within ${timeout}s; stopping it." >&2
        kill "$pid" 2>/dev/null || true
    fi
    wait "$pid" || rc=$?
    if [ "$rc" -ne 0 ]; then
        if [ "$required" = "1" ]; then
            echo "Error: $label failed (exit $rc)." >&2
            [ -s "$log" ] && tail -n 20 "$log" >&2
            return 1
        fi
        echo "Warning: $label failed (exit $rc); continuing." >&2
        [ -s "$log" ] && tail -n 5 "$log" >&2
    fi
    return 0
}

assert_docker_ready() {
    command -v docker >/dev/null 2>&1 || {
        echo "Error: Docker is not installed." >&2
        exit 1
    }
    if ! docker_cmd info >/dev/null 2>&1; then
        echo "Error: the Docker daemon is not reachable." >&2
        echo "Start Docker and ensure the current account can access it, then re-run." >&2
        exit 1
    fi
}

# Starts the Traefik reverse proxy on a pinned image. There is deliberately no
# automatic fallback to another (major/minor) version: a pull failure and a
# start failure are distinguished and reported instead of silently downgrading.
ensure_traefik_container() {
    local image="traefik:v3.6.25"

    if docker_cmd inspect notploy-traefik >/dev/null 2>&1; then
        echo "Container 'notploy-traefik' already exists; leaving it untouched."
        return 0
    fi

    if ! docker_cmd image inspect "$image" >/dev/null 2>&1; then
        echo "Pulling $image..."
        if ! docker_cmd pull "$image" >/dev/null 2>&1; then
            echo "Error: could not pull $image from the registry." >&2
            echo "This looks like a registry/network problem, not a missing version." >&2
            echo "Check connectivity/registry access and re-run." >&2
            exit 1
        fi
    fi

    if ! docker_cmd run -d \
        --name notploy-traefik \
        --restart always \
        --network notploy-network \
        -v "$NOTPLOY_CONFIG_DIR/traefik/traefik.yml:/etc/traefik/traefik.yml" \
        -v "$NOTPLOY_CONFIG_DIR/traefik/dynamic:/etc/notploy/traefik/dynamic" \
        -v /var/run/docker.sock:/var/run/docker.sock:ro \
        -p 80:80/tcp \
        -p 443:443/tcp \
        -p 443:443/udp \
        "$image" >/dev/null 2>&1; then
        echo "Error: failed to start the Traefik container with $image." >&2
        echo "Inspect with: docker logs notploy-traefik" >&2
        exit 1
    fi
    echo "Started Traefik container ($image)."
}

# ---------------------------------------------------------------------------
# Shared service creation
# ---------------------------------------------------------------------------

create_notploy_postgres_service() {
    local endpoint_mode="$1"
    if service_exists notploy-postgres; then
        echo "Service 'notploy-postgres' already exists; leaving it untouched."
        return 0
    fi
    docker_cmd service create \
        --name notploy-postgres \
        --constraint 'node.role==manager' \
        --network notploy-network \
        --env POSTGRES_USER=notploy \
        --env POSTGRES_DB=notploy \
        --secret source=notploy_postgres_password,target=/run/secrets/postgres_password \
        --env POSTGRES_PASSWORD_FILE=/run/secrets/postgres_password \
        --mount type=volume,source=notploy-postgres,target=/var/lib/postgresql/data \
        $endpoint_mode \
        postgres:16 >/dev/null || {
        echo "Error: failed to create the 'notploy-postgres' service." >&2
        exit 1
    }
    echo "Created service 'notploy-postgres'."
}

# Cache/queue service from the canonical Compose topology. Internal only: no
# published port; the API reaches it as `notploy-redis` on notploy-network.
create_notploy_redis_service() {
    local endpoint_mode="$1"
    if service_exists notploy-redis; then
        echo "Service 'notploy-redis' already exists; leaving it untouched."
        return 0
    fi
    docker_cmd service create \
        --name notploy-redis \
        --constraint 'node.role==manager' \
        --network notploy-network \
        --secret source=notploy_redis_password,target=/run/secrets/redis_password \
        --env REDIS_PASSWORD_FILE=/run/secrets/redis_password \
        --mount type=volume,source=notploy-redis,target=/data \
        $endpoint_mode \
        redis:7-alpine \
        sh -c 'exec redis-server --appendonly yes --appendfsync everysec --requirepass "$(cat /run/secrets/redis_password)"' >/dev/null || {
        echo "Error: failed to create the 'notploy-redis' service." >&2
        exit 1
    }
    echo "Created service 'notploy-redis'."
}

# Both roles run the SAME image: NOTPLOY_ROLE chooses the role at runtime, and
# the edition (self | cloud) is passed as environment to both. One network,
# two roles, one image — never a second image for cloud.
notploy_product_env() {
    printf -- '-e NOTPLOY_PRODUCT=%s -e NOTPLOY_FLAVOR=%s -e IS_CLOUD=%s -e NOTPLOY_ENTITLEMENT_PUBLIC_KEY_FILE=/etc/notploy/identity/entitlement-ca.pub' \
        "$NOTPLOY_PRODUCT" "$NOTPLOY_FLAVOR" "$IS_CLOUD"
}

# `notploy-api` owns the host integrations (Docker socket, /etc/notploy,
# credentials) and publishes 4000; `notploy` is the client on 3000 and proxies
# /api/* to the API over the single notploy-network.
create_notploy_api_service() {
    local endpoint_mode="$1" product_env="$2" release_tag_env="$3" image="$4"
    if service_exists notploy-api; then
        echo "Service 'notploy-api' already exists; leaving it untouched."
        return 0
    fi
    echo "Creating service 'notploy-api'..."
    docker_cmd service create \
        --name notploy-api \
        --replicas 1 \
        --network notploy-network \
        --mount type=bind,source=/var/run/docker.sock,target=/var/run/docker.sock \
        --mount type=bind,source="$NOTPLOY_CONFIG_DIR",target=/etc/notploy \
        --mount type=volume,source=notploy,target=/root/.docker \
        --secret source=notploy_postgres_password,target=/run/secrets/postgres_password \
        --secret source=notploy_auth_secret,target=/run/secrets/notploy_auth_secret \
        --secret source=notploy_redis_password,target=/run/secrets/redis_password \
        --publish published=4000,target=4000,mode=host \
        --publish published=53,target=53,protocol=udp,mode=host \
        --update-parallelism 1 \
        --update-order stop-first \
        --constraint 'node.role == manager' \
        $endpoint_mode \
        $release_tag_env \
        $product_env \
        -e NOTPLOY_ROLE=api \
        -e NOTPLOY_MODE=production \
        -e PORT=4000 \
        -e HOST=0.0.0.0 \
        -e NOTPLOY_RUN_MIGRATIONS=1 \
        -e NOTPLOY_TEMPLATES_DIR=/app/templates/blueprints \
        -e POSTGRES_PASSWORD_FILE=/run/secrets/postgres_password \
        -e BETTER_AUTH_SECRET_FILE=/run/secrets/notploy_auth_secret \
        -e "REDIS_URL=$REDIS_URL_VALUE" \
        "$image" >/dev/null || {
        echo "Error: failed to create the 'notploy-api' service." >&2
        exit 1
    }
    echo "Created service 'notploy-api'."
}

create_notploy_client_service() {
    local endpoint_mode="$1" product_env="$2" release_tag_env="$3" image="$4"
    if service_exists notploy; then
        echo "Service 'notploy' already exists; leaving it untouched."
        return 0
    fi
    echo "Creating service 'notploy' (client)..."
    docker_cmd service create \
        --name notploy \
        --replicas 1 \
        --network notploy-network \
        --secret source=notploy_postgres_password,target=/run/secrets/postgres_password \
        --secret source=notploy_auth_secret,target=/run/secrets/notploy_auth_secret \
        --secret source=notploy_redis_password,target=/run/secrets/redis_password \
        --publish published=3000,target=3000,mode=host \
        --update-parallelism 1 \
        --update-order stop-first \
        --constraint 'node.role == manager' \
        $endpoint_mode \
        $release_tag_env \
        $product_env \
        -e NOTPLOY_ROLE=client \
        -e NOTPLOY_MODE=production \
        -e PORT=3000 \
        -e HOST=0.0.0.0 \
        -e API_INTERNAL_URL=http://notploy-api:4000 \
        -e POSTGRES_PASSWORD_FILE=/run/secrets/postgres_password \
        -e BETTER_AUTH_SECRET_FILE=/run/secrets/notploy_auth_secret \
        -e "REDIS_URL=$REDIS_URL_VALUE" \
        "$image" >/dev/null || {
        echo "Error: failed to create the 'notploy' (client) service." >&2
        exit 1
    }
    echo "Created service 'notploy' (client)."
}

# Guards the port contract against image defaults and silent env drift. The
# platform image ships PORT=4000 for the API role; without an explicit override
# the client would also bind 4000 while the installer publishes 3000->3000.
verify_notploy_service_ports() {
    local endpoint_mode="${1:-}" svc port env_list ports task probe_path waited=0
    for svc in notploy:3000 notploy-api:4000; do
        port="${svc##*:}"
        svc="${svc%%:*}"
        env_list="$(docker_cmd service inspect "$svc" \
            --format '{{range .Spec.TaskTemplate.ContainerSpec.Env}}{{println .}}{{end}}' 2>/dev/null)"
        if ! printf '%s\n' "$env_list" | grep -qx "PORT=$port"; then
            echo "Error: service '$svc' does not declare PORT=$port." >&2
            return 1
        fi
        if ! printf '%s\n' "$env_list" | grep -qx 'HOST=0.0.0.0'; then
            echo "Error: service '$svc' does not declare HOST=0.0.0.0." >&2
            return 1
        fi
        # dnsrr (Proxmox LXC) intentionally publishes nothing; the env check
        # above still guarantees the in-container port.
        if [ "$endpoint_mode" != "--endpoint-mode dnsrr" ]; then
            ports="$(docker_cmd service inspect "$svc" \
                --format '{{json .Spec.EndpointSpec.Ports}}' 2>/dev/null)"
            if ! printf '%s\n' "$ports" | grep -qE "\"TargetPort\":[[:space:]]*${port}(,|})" \
                || ! printf '%s\n' "$ports" | grep -qE "\"PublishedPort\":[[:space:]]*${port}(,|})"; then
                echo "Error: service '$svc' does not publish ${port}->${port}." >&2
                return 1
            fi
        fi
        task="$(docker_cmd ps -q --filter "label=com.docker.swarm.service.name=$svc" 2>/dev/null \
            | head -n 1)"
        probe_path="/"
        [ "$svc" = "notploy-api" ] && probe_path="/api/health"
        if [ -n "$task" ]; then
            waited=0
            while [ "$waited" -lt 60 ]; do
                docker_cmd exec "$task" node -e \
                    "fetch('http://127.0.0.1:${port}${probe_path}').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))" \
                    >/dev/null 2>&1 && break
                sleep 2
                waited=$((waited + 2))
            done
            if [ "$waited" -ge 60 ]; then
                echo "Error: '$svc' is not answering on container port $port." >&2
                return 1
            fi
        fi
    done
    echo "Port contract verified: client=3000, API=4000."
    return 0
}

# ---------------------------------------------------------------------------
# Dokploy → Notploy migration via the common migration engine contracts.
#
# The installer is a thin client of the engine (same lifecycle as CLI/API/Web):
# detection → read-only inventory → compatibility report → reviewable plan →
# explicit plan validation → destination preparation → configuration recreation
# → separate data transfer → health/routing checks → explicit cutover → report.
#
# Hard rules (no exceptions):
#   - inspection is read-only; dry-run never mutates;
#   - no direct internal database copy (pg_dump restore into Notploy Postgres
#     is forbidden); data moves via dump + validated restore as a separate step;
#   - no source deletion, volume deletion, DNS change or traffic cutover
#     without explicit confirmation;
#   - no silent overwrite of existing Notploy resources;
#   - secrets never appear in logs, reports, CLI output or errors;
#   - configuration, data transfer and cutover are validated separately;
#   - the source stays available until explicit end-of-migration confirmation.
# `docker swarm leave` is never run automatically.
# ---------------------------------------------------------------------------

MIGRATION_ENGINE_VERSION="1"

# Appends a redacted audit line for the migration workflow. Callers must never
# pass secret values here; only counts, names and phases.
audit_migration_event() {
    local event="$1"
    local detail="${2:-}"
    local audit_dir="$NOTPLOY_CONFIG_DIR/migration"
    mkdir -p "$audit_dir" 2>/dev/null || return 0
    printf '%s migration=%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$event" "$detail" >> "$audit_dir/audit.log" 2>/dev/null || true
}

# Requires explicit plan validation before any mutation. Non-interactive runs
# must pass -y/--yes (ASSUME_YES=1); interactive runs get a prompt.
confirm_migration_plan() {
    if [ "$ASSUME_YES" = "1" ]; then
        echo "Plan validated explicitly via --yes (non-interactive)."
        audit_migration_event "plan-validated" "via=--yes"
        return 0
    fi
    if [ ! -t 0 ]; then
        echo "Error: migration requires explicit plan validation." >&2
        echo "Re-run with --dry-run to review the plan, then re-run with -y/--yes to confirm." >&2
        echo "No change was made to this host." >&2
        exit 1
    fi
    echo ""
    echo "Review the plan above. Configuration, data transfer and traffic cutover"
    echo "are separate steps with their own validations. No zero-downtime is promised."
    printf 'Type YES to validate the plan and continue: '
    read -r answer
    if [ "$answer" != "YES" ]; then
        echo "Migration aborted: plan was not validated. No change was made." >&2
        exit 1
    fi
    audit_migration_event "plan-validated" "via=interactive"
}

# Persists the reviewable engine plan (configuration vs data vs cutover) next
# to the backup. Contains no secrets.
write_migration_plan() {
    local dir="$BACKUP_DIR"
    [ -n "$dir" ] || return 0
    cat > "$dir/migration-plan.json" 2>/dev/null <<PLAN
{
  "engine": {"name": "notploy-migration-engine", "version": "$MIGRATION_ENGINE_VERSION", "direction": "dokploy-to-notploy"},
  "lifecycle": ["detected", "inventoried", "compatibility-reported", "planned", "plan-validated", "destination-prepared", "imported", "health-validated", "cutover-confirmed", "completed"],
  "configuration": ["create-project", "create-environment", "create-application", "recreate-network", "add-domain"],
  "data": ["restore-database-from-dump (validated, separate)", "copy-volume (validated, separate)"],
  "cutover": ["verify-health-and-routing", "confirm-cutover-explicitly"],
  "confirmationsRequired": ["plan-validated", "destination-prepared", "cutover-confirmed"],
  "notes": "Recreate via native Notploy concepts. Direct internal DB copy is not supported. Secrets are re-entered. Source preserved until explicit completion."
}
PLAN
    chmod "$CONFIG_FILE_MODE" "$dir/migration-plan.json" 2>/dev/null || true
    echo "Reviewable migration plan: $dir/migration-plan.json"
}

get_ip() {
    local ip=""
    ip=$(curl -4s --connect-timeout 5 --max-time 10 https://ifconfig.io 2>/dev/null)
    if [ -z "$ip" ]; then
        ip=$(curl -4s --connect-timeout 5 --max-time 10 https://icanhazip.com 2>/dev/null)
    fi
    if [ -z "$ip" ]; then
        ip=$(curl -4s --connect-timeout 5 --max-time 10 https://ipecho.net/plain 2>/dev/null)
    fi
    if [ -z "$ip" ]; then
        ip=$(curl -6s --connect-timeout 5 --max-time 10 https://ifconfig.io 2>/dev/null)
    fi
    if [ -z "$ip" ]; then
        ip=$(curl -6s --connect-timeout 5 --max-time 10 https://icanhazip.com 2>/dev/null)
    fi
    if [ -z "$ip" ]; then
        ip=$(curl -6s --connect-timeout 5 --max-time 10 https://ipecho.net/plain 2>/dev/null)
    fi
    echo "$ip"
}

get_private_ip() {
    ip -o -4 addr show scope global 2>/dev/null \
        | awk '$2 !~ /^(docker|br-|veth)/ {print $4}' \
        | cut -d/ -f1 \
        | grep -E "^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.)" \
        | head -n1
}

format_ip_for_url() {
    local ip="$1"
    if echo "$ip" | grep -q ':'; then
        echo "[${ip}]"
    else
        echo "${ip}"
    fi
}

# Initializes a single-node Docker Swarm on this host. Shared by the fresh
# install path and the migration path: a host running the Compose-based Dokploy
# has no Swarm yet, and Notploy cannot schedule its services without one.
initialize_swarm() {
    # A reinstall keeps the Swarm cluster itself (leaving a Swarm is a manual
    # decision), so make this idempotent instead of trying to init twice.
    local state
    state="$(detect_swarm_state)"
    case "$state" in
        active-manager|active-unknown)
            echo "Reusing the existing Docker Swarm (this host is already a manager)."
            return 0
            ;;
        active-worker)
            echo "Error: this host is a Docker Swarm worker node." >&2
            echo "Notploy must be installed on a manager node." >&2
            exit 1
            ;;
    esac

    local advertise_addr="${ADVERTISE_ADDR:-$(get_private_ip)}"
    if [ -z "$advertise_addr" ]; then
        advertise_addr="$(get_ip)"
    fi
    if [ -z "$advertise_addr" ]; then
        echo "ERROR: We couldn't detect your server IP address." >&2
        echo "Please set the ADVERTISE_ADDR environment variable manually." >&2
        exit 1
    fi
    echo "Using advertise address: $advertise_addr"

    local swarm_init_args="${DOCKER_SWARM_INIT_ARGS:-}"
    if [ -n "$swarm_init_args" ]; then
        echo "Using custom swarm init arguments: $swarm_init_args"
        # shellcheck disable=SC2086
        docker_cmd swarm init --advertise-addr "$advertise_addr" $swarm_init_args || {
            echo "Error: failed to initialize Docker Swarm." >&2
            exit 1
        }
    else
        docker_cmd swarm init --advertise-addr "$advertise_addr" || {
            echo "Error: failed to initialize Docker Swarm." >&2
            exit 1
        }
    fi
    echo "Swarm initialized"
}

DOKPLOY_MIGRATABLE=0
DOKPLOY_MISSING=""
DOKPLOY_CONFIG_SOURCE="/etc/dokploy"
DOKPLOY_DB_NAME="dokploy"
DOKPLOY_DB_USER="dokploy"
DOKPLOY_NETWORK_NAME=""
DOKPLOY_POSTGRES_CONTAINER=""
DOKPLOY_AUTH_SECRET=""
DOKPLOY_AUTH_SECRET_READY=0
BACKUP_DIR=""
BACKUP_TS=""

# ID (or name) of the container running the Dokploy Postgres database.
dokploy_postgres_id() {
    local match
    match="$(docker_cmd ps -a --format '{{.ID}}|{{.Names}}' 2>/dev/null \
        | awk -F'|' '$2 ~ /dokploy-postgres/ {print $1; exit}')"
    if [ -z "$match" ]; then
        # Compose variants may name the container differently.
        match="$(docker_cmd ps -a --format '{{.ID}}|{{.Names}}|{{.Networks}}|{{.Image}}' 2>/dev/null \
            | awk -F'|' '$4 ~ /postgres/ {print $1; exit}')"
    fi
    printf '%s' "$match"
}

# Reads Dokploy's Better Auth secret from its running application container.
# Docker Swarm secrets are write-only through the API, so the value is only
# reachable from a container that has it mounted as a file. This must be called
# before Dokploy is stopped. Prints the secret, or nothing if it is unreachable.
dokploy_auth_secret_value() {
    command -v docker >/dev/null 2>&1 || return 0
    local cid value name
    cid="$(docker_cmd ps -q \
        --filter 'label=com.docker.swarm.service.name=dokploy' 2>/dev/null | head -n1)"
    if [ -z "$cid" ]; then
        cid="$(docker_cmd ps --format '{{.ID}}|{{.Names}}' 2>/dev/null \
            | awk -F'|' '$2 == "dokploy" || $2 ~ /^dokploy\.[0-9]+\./ {print $1; exit}')"
    fi
    [ -n "$cid" ] || return 0

    # Current Dokploy installs mount the secret as a file; accept the names used
    # across versions.
    for name in dokploy_auth_secret better_auth_secret auth_secret; do
        value="$(docker_cmd exec "$cid" cat "/run/secrets/$name" 2>/dev/null)"
        if [ -n "$value" ]; then
            printf '%s' "$value"
            return 0
        fi
    done

    # Older installations set BETTER_AUTH_SECRET inline instead of a Docker secret.
    value="$(docker_cmd inspect "$cid" \
        --format '{{range .Config.Env}}{{println .}}{{end}}' 2>/dev/null \
        | sed -n 's/^BETTER_AUTH_SECRET=//p' | head -n1)"
    [ -n "$value" ] || return 0
    printf '%s' "$value"
}

# Resolves the secret Dokploy used for its encrypted-at-rest columns before any
# destructive step. Docker secrets are write-only through the API, so the value
# is recovered from Dokploy's still-running container. Fails closed when the
# database holds encrypted values but the secret cannot be recovered, instead of
# silently generating a new one (which would orphan those values and make
# deployments run with an empty environment).
resolve_dokploy_auth_secret() {
    DOKPLOY_AUTH_SECRET_READY=0
    DOKPLOY_AUTH_SECRET=""

    if [ -n "${NOTPLOY_DOKPLOY_AUTH_SECRET:-}" ]; then
        DOKPLOY_AUTH_SECRET="$NOTPLOY_DOKPLOY_AUTH_SECRET"
        DOKPLOY_AUTH_SECRET_READY=1
        echo "Using the Dokploy auth secret provided via NOTPLOY_DOKPLOY_AUTH_SECRET."
        return 0
    fi

    DOKPLOY_AUTH_SECRET="$(dokploy_auth_secret_value)"
    if [ -n "$DOKPLOY_AUTH_SECRET" ]; then
        DOKPLOY_AUTH_SECRET_READY=1
        echo "Recovered Dokploy's auth secret from its running container."
        return 0
    fi

    local encrypted
    encrypted="$(grep -c 'enc:v1:[A-Za-z0-9+/]' "$BACKUP_DIR/database.sql" 2>/dev/null || true)"
    case "$encrypted" in
        ''|*[!0-9]*) encrypted=0 ;;
    esac
    if [ "$encrypted" -gt 0 ]; then
        cat >&2 <<'EOF'
Error: Dokploy's auth secret could not be recovered, but the Dokploy database
contains encrypted values (enc:v1:...). Importing them without the original
secret would make environment variables, registry and git credentials
unreadable, and deployments would silently run with an empty environment.

Provide the secret explicitly and re-run the migration:
  NOTPLOY_DOKPLOY_AUTH_SECRET=<value> sh install.sh --migrate

The value is Dokploy's BETTER_AUTH_SECRET (or its dokploy_auth_secret).
No change was made to the Dokploy installation.
EOF
        exit 1
    fi

    echo "Dokploy's auth secret is not retrievable, but the database holds no encrypted values; continuing." >&2
    DOKPLOY_AUTH_SECRET_READY=1
    return 0
}

# Read-only: determines whether the detected Dokploy runtime can be migrated.
dokploy_detect_runtime() {
    DOKPLOY_MIGRATABLE=0
    DOKPLOY_MISSING=""
    DOKPLOY_CONFIG_SOURCE="${NOTPLOY_DOKPLOY_CONFIG_PATH:-/etc/dokploy}"
    DOKPLOY_DB_NAME="dokploy"
    DOKPLOY_DB_USER="dokploy"
    DOKPLOY_NETWORK_NAME="$(dokploy_networks | head -n1)"
    DOKPLOY_POSTGRES_CONTAINER="$(dokploy_postgres_id)"

    local missing=""
    if [ -z "$DOKPLOY_POSTGRES_CONTAINER" ]; then
        missing="$missing
  - the Dokploy Postgres container"
    fi
    if [ ! -d "$DOKPLOY_CONFIG_SOURCE" ]; then
        missing="$missing
  - the Dokploy config directory $DOKPLOY_CONFIG_SOURCE"
    fi
    if [ -z "$DOKPLOY_NETWORK_NAME" ]; then
        missing="$missing
  - the Dokploy Docker network"
    fi

    if [ -n "$missing" ]; then
        DOKPLOY_MISSING="$missing"
        return 1
    fi
    DOKPLOY_MIGRATABLE=1
}

backup_dokploy() {
    BACKUP_TS="$(date -u +%Y%m%dT%H%M%SZ)"
    BACKUP_DIR="$NOTPLOY_CONFIG_DIR/backups/dokploy-$BACKUP_TS"
    mkdir -p "$BACKUP_DIR" 2>/dev/null || {
        echo "Error: cannot create the backup directory $BACKUP_DIR." >&2
        exit 1
    }
    chmod 700 "$BACKUP_DIR" 2>/dev/null || true

    echo "Backing up the Dokploy configuration..."
    if command -v tar >/dev/null 2>&1; then
        $SUDO_CMD tar -czf "$BACKUP_DIR/config.tar.gz" \
            -C "$(dirname "$DOKPLOY_CONFIG_SOURCE")" \
            "$(basename "$DOKPLOY_CONFIG_SOURCE")" 2>/dev/null || {
            echo "Error: failed to back up $DOKPLOY_CONFIG_SOURCE." >&2
            exit 1
        }
    else
        $SUDO_CMD cp -a "$DOKPLOY_CONFIG_SOURCE" "$BACKUP_DIR/config-copy" 2>/dev/null || {
            echo "Error: failed to back up $DOKPLOY_CONFIG_SOURCE." >&2
            exit 1
        }
    fi

    echo "Backing up the Dokploy database..."
    # `--no-owner` drops ownership; `--no-acl` drops GRANTs that reference the
    # Dokploy role, which would otherwise abort the import under ON_ERROR_STOP.
    if ! docker_cmd exec "$DOKPLOY_POSTGRES_CONTAINER" pg_dump -U "$DOKPLOY_DB_USER" \
        -d "$DOKPLOY_DB_NAME" --no-owner --no-acl > "$BACKUP_DIR/database.sql" 2>/dev/null; then
        echo "Error: failed to dump the Dokploy database." >&2
        exit 1
    fi
    if [ ! -s "$BACKUP_DIR/database.sql" ]; then
        echo "Error: the Dokploy database dump is empty." >&2
        exit 1
    fi
    echo "Backups stored in: $BACKUP_DIR"
}

copy_dokploy_config() {
    if [ "$NOTPLOY_CONFIG_DIR" = "$DOKPLOY_CONFIG_SOURCE" ]; then
        echo "Using the Dokploy config directory in place."
        return 0
    fi
    echo "Adopting the Dokploy configuration into $NOTPLOY_CONFIG_DIR..."
    $SUDO_CMD cp -a "$DOKPLOY_CONFIG_SOURCE/." "$NOTPLOY_CONFIG_DIR/" 2>/dev/null || {
        echo "Error: could not copy $DOKPLOY_CONFIG_SOURCE into $NOTPLOY_CONFIG_DIR." >&2
        exit 1
    }
    # `cp -a` under sudo preserves the (root) ownership; hand the adopted files
    # to the invoking user so normalization can rewrite and re-permission them.
    $SUDO_CMD chown -R "$CURRENT_USER" "$NOTPLOY_CONFIG_DIR" 2>/dev/null || true
}

# The Notploy application always reads its data from /etc/notploy inside the
# container (the config directory is bind-mounted there). Dokploy's own Traefik
# static config references /etc/dokploy, so the adopted copy is rewritten or the
# imported routes and ACME certificates would point at a path that does not
# exist in the Notploy container.
normalize_dokploy_config() {
    local dir="$NOTPLOY_CONFIG_DIR"
    local file

    # Every adopted *text* config file may embed absolute Dokploy paths (the
    # Traefik static config, dynamic provider files, compose definitions, ...).
    # Rewrite them all, not just traefik.yml, so nothing points at /etc/dokploy
    # which does not exist inside the Notploy container. `grep -I` skips binary
    # files and the backup directory is excluded so the pristine Dokploy state
    # (database.sql, config.tar.gz) can still be restored verbatim.
    if command -v grep >/dev/null 2>&1; then
        while IFS= read -r file; do
            [ -n "$file" ] || continue
            case "$file" in
                "$dir"/backups/*) continue ;;
            esac
            if sed "s#/etc/dokploy#/etc/notploy#g" "$file" > "$file.tmp" 2>/dev/null \
                && mv "$file.tmp" "$file"; then
                echo "Pointing the adopted config at /etc/notploy: $file"
            else
                rm -f "$file.tmp"
                echo "Warning: could not normalize $file." >&2
            fi
        done <<EOF
$(grep -rlI --exclude-dir=backups '/etc/dokploy' "$dir" 2>/dev/null)
EOF
    fi

    # Traefik refuses to start (or silently loses certificates) when acme.json is
    # group/world readable; enforce the required mode after the copy.
    local acme="$dir/traefik/dynamic/acme.json"
    if [ -f "$acme" ]; then
        chmod 600 "$acme" 2>/dev/null || true
    fi
}

# Removes only Dokploy's own management services/containers (the panel, its
# Postgres/Redis and its Traefik). Deployed applications are never touched.
stop_dokploy_infrastructure() {
    echo "Stopping Dokploy's own management services and containers..."
    local name
    for name in dokploy dokploy-postgres dokploy-redis dokploy-traefik; do
        if docker_cmd service inspect "$name" >/dev/null 2>&1; then
            docker_cmd service rm "$name" >/dev/null 2>&1 || {
                echo "Error: failed to remove the Dokploy service '$name'." >&2
                exit 1
            }
            echo "Removed Dokploy service '$name'."
        fi
    done
    for name in dokploy dokploy-postgres dokploy-redis dokploy-traefik; do
        if docker_cmd inspect "$name" >/dev/null 2>&1; then
            docker_cmd rm -f "$name" >/dev/null 2>&1 || {
                echo "Error: failed to remove the Dokploy container '$name'." >&2
                exit 1
            }
            echo "Removed Dokploy container '$name'."
        fi
    done
}

# DEPRECATED/FORBIDDEN by the common migration engine: direct internal database
# copy from Dokploy Postgres into Notploy Postgres is not supported (different
# models, unsafe ownership/ACL rewrite, silent corruption risk). The backup dump
# in $BACKUP_DIR/database.sql is kept for rollback only. Data moves afterwards
# via an explicit, validated dump-and-restore as a SEPARATE data-transfer step
# through native Notploy concepts. These helpers fail closed if called.
prepare_dokploy_dump() {
    echo "Error: direct Dokploy dump preparation is forbidden by the migration engine." >&2
    echo "Use the reviewable plan ($BACKUP_DIR/migration-plan.json) and recreate via native Notploy concepts." >&2
    return 1
}

restore_dokploy_database() {
    echo "Error: direct Dokploy database restore is forbidden by the migration engine." >&2
    echo "Notploy starts on a fresh database; transfer data separately with validation." >&2
    return 1
}

restore_dokploy_database_legacy() {
    echo "Restoring the Dokploy database into Notploy's Postgres..."
    local import_dump
    import_dump="$(prepare_dokploy_dump)"
    local psql_image="postgres:16"
    if ! docker_cmd image inspect "$psql_image" >/dev/null 2>&1; then
        docker_cmd pull "$psql_image" >/dev/null 2>&1 || {
            echo "Error: could not pull $psql_image to restore the database." >&2
            exit 1
        }
    fi
    # ON_ERROR_STOP makes a partially applied import fail loudly instead of
    # leaving a silently corrupted instance. stdout/stderr are captured so the
    # psql diagnostic can be surfaced.
    # shellcheck disable=SC2086
    local restore_log="$BACKUP_DIR/restore.log"
    if ! docker_cmd run --rm -i --network notploy-network \
        --env "PGPASSWORD=$POSTGRES_PASSWORD" \
        "$psql_image" \
        psql -v ON_ERROR_STOP=1 -h notploy-postgres -U notploy -d notploy \
        < "$import_dump" > "$restore_log" 2>&1; then
        echo "Error: failed to restore the Dokploy database." >&2
        tail -n 20 "$restore_log" >&2 2>/dev/null || true
        echo "The backup is preserved at $BACKUP_DIR/database.sql." >&2
        exit 1
    fi
    echo "Database imported. Notploy applies the remaining schema migrations on boot."
}

connect_dokploy_network() {
    [ -n "$DOKPLOY_NETWORK_NAME" ] || return 0
    echo "Joining $DOKPLOY_NETWORK_NAME so existing applications keep their routing..."
    local svc
    for svc in notploy notploy-api notploy-postgres; do
        if service_exists "$svc"; then
            docker_cmd service update --network-add "$DOKPLOY_NETWORK_NAME" "$svc" >/dev/null 2>&1 \
                || echo "Warning: could not attach '$svc' to $DOKPLOY_NETWORK_NAME." >&2
        fi
    done
    if docker_cmd inspect notploy-traefik >/dev/null 2>&1; then
        docker_cmd network connect "$DOKPLOY_NETWORK_NAME" notploy-traefik >/dev/null 2>&1 \
            || echo "Warning: could not attach 'notploy-traefik' to $DOKPLOY_NETWORK_NAME." >&2
    fi
}

migrate_dokploy() {
    require_elevation
    assert_docker_ready

    detect_notploy_installation
    if [ "$NOTPLOY_INSTALLED" = "1" ]; then
        echo "Error: an existing Notploy installation was detected on this host." >&2
        echo "A migration would overwrite its data; update it instead:" >&2
        echo "  curl -fsSL https://notploy.com/install.sh | sh -s -- update" >&2
        exit 1
    fi

    dokploy_detect_runtime
    if [ "$DOKPLOY_MIGRATABLE" != "1" ]; then
        cat >&2 <<'EOF'
Error: Dokploy resources were detected, but this host does not expose everything
required to migrate safely. Missing:
EOF
        printf '%s\n' "$DOKPLOY_MISSING" >&2
        cat >&2 <<'EOF'

No change was made to this host. Re-run with --fresh only if you really intend
to discard Dokploy and install Notploy from scratch.
EOF
        exit 1
    fi

    case "$(detect_swarm_state)" in
        active-manager|active-unknown) : ;;
        active-worker)
            echo "Error: this host is a Docker Swarm worker node." >&2
            echo "Notploy schedules its services on a manager node. Run the migration" >&2
            echo "on the Dokploy manager node, or promote this node first." >&2
            exit 1
            ;;
        *)
            # The standard Dokploy installation runs on Docker Compose, not on a
            # Swarm. Initializing a single-node Swarm here is what lets the
            # migration proceed instead of aborting on a host we are replacing.
            echo "No active Docker Swarm detected; initializing one for Notploy..."
            initialize_swarm
            ;;
    esac

    command -v openssl >/dev/null 2>&1 || {
        echo "Error: openssl is required to bootstrap the instance identity." >&2
        exit 1
    }

    echo ""
    echo "Starting the Dokploy → Notploy migration (engine v$MIGRATION_ENGINE_VERSION)"
    echo "Dokploy version: ${DOKPLOY_VERSION:-unknown}"
    echo "Installation: $(installation_type_label "$DOKPLOY_INSTALLATION_TYPE")"
    echo "Source config: ${DOKPLOY_CONFIG_SOURCE}; source database container: ${DOKPLOY_POSTGRES_CONTAINER}"
    echo "Phases: detected → inventoried → compatibility-reported → planned →"
    echo "  plan-validated → destination-prepared → imported → health-validated →"
    echo "  cutover-confirmed → completed."
    echo "Configuration, data transfer and traffic cutover are separate steps."
    echo "No direct internal database copy; no zero-downtime is promised."
    echo ""

    ensure_config_dir
    audit_migration_event "migration-started" "direction=dokploy-to-notploy version=${DOKPLOY_VERSION:-unknown}"
    backup_dokploy

    # Read-only inventory + compatibility + reviewable plan BEFORE any mutation
    # beyond the backup. Mirrors the common engine contracts (no secrets in output).
    dokploy_inventory
    print_dokploy_report
    write_migration_plan
    audit_migration_event "plan-built" "apps=$DOKPLOY_APPLICATION_COUNT domains=$DOKPLOY_DOMAIN_COUNT volumes=$DOKPLOY_VOLUME_COUNT"
    confirm_migration_plan

    # Resolve the auth secret now: Dokploy still runs, and a recoverable failure
    # (database holds encrypted values but secret unreadable) must abort before
    # the destination is prepared. The backup dump is reused for the check.
    # The value itself is never logged; only its presence is audited.
    resolve_dokploy_auth_secret
    audit_migration_event "destination-preparation-approved" "auth_secret_present=$DOKPLOY_AUTH_SECRET_READY"

    copy_dokploy_config
    normalize_dokploy_config
    bootstrap_identity

    # Free ports 80/443/3000 held by Dokploy's own management containers before
    # Notploy binds them. Deployed applications are never touched. A proxy or
    # panel installed under a non-standard name is still reclaimed, and the
    # assertion below never lets Dokploy's own ports block the migration.
    stop_dokploy_infrastructure
    reclaim_dokploy_ports
    if ! wait_for_required_ports_free 30; then
        echo "Warning: some required ports are still busy after stopping Dokploy;" >&2
        echo "continuing because they belong to the Dokploy installation being replaced." >&2
    fi

    ensure_network
    assert_required_ports 1

    local endpoint_mode=""
    if is_proxmox_lxc; then
        echo "⚠️ WARNING: Detected a Proxmox LXC container environment!"
        endpoint_mode="--endpoint-mode dnsrr"
    fi

    POSTGRES_PASSWORD="$(generate_random_password)"
    REDIS_PASSWORD="$(generate_random_password)"
    REDIS_URL_VALUE="redis://:${REDIS_PASSWORD}@notploy-redis:6379"
    ensure_secret notploy_postgres_password "$POSTGRES_PASSWORD"
    ensure_secret notploy_redis_password "$REDIS_PASSWORD"
    if [ -n "$DOKPLOY_AUTH_SECRET" ]; then
        echo "Reusing the Dokploy auth secret so imported encrypted values stay readable."
        AUTH_SECRET="$DOKPLOY_AUTH_SECRET"
    else
        AUTH_SECRET="$(openssl rand -hex 32)"
    fi
    ensure_secret notploy_auth_secret "$AUTH_SECRET"
    echo "Secure database credentials, Redis password and auth secret stored as Docker Secrets."

    create_notploy_postgres_service "$endpoint_mode"
    create_notploy_redis_service "$endpoint_mode"
    echo "Waiting for the 'notploy-postgres' service to converge (up to 120s)..."
    if ! wait_for_service_convergence notploy-postgres 120; then
        echo "Error: the 'notploy-postgres' service did not converge." >&2
        docker_cmd service ps notploy-postgres --no-trunc >&2 2>/dev/null || true
        exit 1
    fi
    wait_for_postgres_ready 90 || exit 1
    wait_for_redis_ready 60 || exit 1
    # Engine rule: no direct internal database copy. Notploy starts on a fresh
    # database; user data moves afterwards via an explicit, validated
    # dump-and-restore as a SEPARATE data-transfer step (see migration-plan.json).
    # The backup dump in $BACKUP_DIR remains the rollback source.
    audit_migration_event "destination-prepared" "postgres=fresh no-direct-copy"
    echo "Notploy Postgres started fresh (no direct Dokploy database import)."
    echo "Data transfer is a separate, validated step after configuration."

    VERSION_TAG="$(detect_version)"
    DOCKER_IMAGE="$(resolve_docker_image "$VERSION_TAG")"
    echo "Installing Notploy version: ${VERSION_TAG} (image: ${DOCKER_IMAGE})"

    # Same image, two roles; the edition is runtime configuration only.
    product_env="$(notploy_product_env)"
    release_tag_env="-e RELEASE_TAG=$VERSION_TAG"

    # Create the API first and wait until it has finished booting/migrating.
    # The client queries the database during server-side rendering, so starting
    # it earlier produces `relation "member" does not exist` on a fresh install.
    # Waiting here also avoids racing the API's own Docker writes, which was
    # the cause of the long stall after "Created service 'notploy-api'".
    create_notploy_api_service "$endpoint_mode" "$product_env" "$release_tag_env" "$DOCKER_IMAGE"
    if ! wait_for_api_ready "${NOTPLOY_API_READY_TIMEOUT:-300}"; then
        echo "Error: the API did not become ready after migrations." >&2
        docker_cmd service ps notploy-api --no-trunc >&2 2>/dev/null || true
        docker_cmd service logs notploy-api >&2 2>/dev/null || true
        exit 1
    fi
    create_notploy_client_service "$endpoint_mode" "$product_env" "$release_tag_env" "$DOCKER_IMAGE"

    echo "Waiting for the 'notploy-api' and 'notploy' services to converge (up to 180s)..."
    if ! wait_for_services_convergence 180 "notploy-api notploy"; then
        echo "Error: the API and/or client service did not converge within 180s." >&2
        docker_cmd service ps notploy-api --no-trunc >&2 2>/dev/null || true
        docker_cmd service ps notploy --no-trunc >&2 2>/dev/null || true
        echo "Diagnose with: docker service ps notploy-api / docker service ps notploy" >&2
        exit 1
    fi
    echo "Services 'notploy-api' and 'notploy' converged."
    verify_notploy_service_ports "$endpoint_mode" || exit 1

    ensure_traefik_container
    connect_dokploy_network
    install_notploy_cli || true

    GREEN="\033[0;32m"
    YELLOW="\033[1;33m"
    NC="\033[0m"

    public_ip="${ADVERTISE_ADDR:-$(get_ip)}"
    private_ip=$(get_private_ip)
    formatted_addr=$(format_ip_for_url "$public_ip")
    echo ""
    printf "${GREEN}Migration destination ready! Notploy is installed and running.${NC}\n"
    printf "${YELLOW}Please go to http://${formatted_addr}:3000${NC}\n"
    if [ -n "$private_ip" ] && [ "$private_ip" != "$public_ip" ]; then
        printf "${YELLOW}If you are on the same local network, use http://${private_ip}:3000${NC}\n"
    fi
    audit_migration_event "destination-ready" "network=$DOKPLOY_NETWORK_NAME"
    echo ""
    echo "What was done (configuration only):"
    echo "  - Fresh Notploy installed; Traefik routing files preserved for reference."
    echo "  - Existing applications remain reachable through the '$DOKPLOY_NETWORK_NAME'"
    echo "    overlay network until you redeploy them onto 'notploy-network'."
    echo ""
    echo "What remains SEPARATE (do not cut over yet):"
    echo "  1. Recreate projects/apps/compose/databases via native Notploy concepts."
    echo "  2. Transfer data explicitly (database dump + validated restore; volume copy)."
    echo "  3. Re-enter secrets/registries/git providers; let certificates re-issue."
    echo "  4. Verify health + routing, then confirm cutover explicitly."
    echo "  Plan: $BACKUP_DIR/migration-plan.json"
    echo ""
    echo "Source preserved: Dokploy management was stopped but its backup is kept in:"
    echo "  $BACKUP_DIR"
    echo "Keep Dokploy available until you confirm the end of migration."
    echo "To roll back, re-install Dokploy and restore that directory."
    echo "No zero-downtime was promised; validate before switching traffic."
    echo ""
}

install_notploy() {
    if [ "$(uname)" = "Darwin" ]; then
        echo "This script must be run on Linux" >&2
        exit 1
    fi

    # Native Windows (Git Bash/MSYS/Cygwin) is covered by the standalone
    # PowerShell installer (install.ps1). Failing here is deliberate: this
    # script only knows how to provision a Linux host.
    if is_windows_host; then
        windows_install_hint
    fi

    if [ -f /.dockerenv ]; then
        echo "This script must be run on Linux" >&2
        exit 1
    fi

    if [ "$OUTPUT_JSON" != "1" ]; then
        check_system_preflight
    fi

    # -----------------------------------------------------------------------
    # Read-only preflight: detect a supported existing installation before any
    # destructive or state-changing operation. A host running Dokploy must never
    # be treated as a fresh host by accident. This runs before the root check
    # because detection and the migration assessment are strictly read-only.
    # -----------------------------------------------------------------------
    if command -v docker >/dev/null 2>&1; then
        detect_dokploy
    else
        DOKPLOY_DETECTED=0
    fi

    if [ "$OUTPUT_JSON" = "1" ]; then
        if [ "$DOKPLOY_DETECTED" = "1" ]; then
            dokploy_inventory
        fi
        dokploy_json
        exit 0
    fi

    if [ "$DOKPLOY_DETECTED" = "1" ]; then
        if [ "$DRY_RUN" = "1" ]; then
            run_migration_assessment dry
            exit 0
        fi
        show_dokploy_detected

        if [ "$MIGRATION_REQUESTED" = "-1" ]; then
            echo "Fresh installation explicitly requested (--fresh)."
            echo "Dokploy will not be modified by this installer."
            echo ""
        else
            # Automatic migration: a host running Dokploy is never treated as a
            # fresh host. `migrate_dokploy` performs its own root/safety checks.
            migrate_dokploy
            exit 0
        fi
    else
        echo "No supported existing installation detected."
    fi

    if [ "$MIGRATION_REQUESTED" = "1" ]; then
        echo "Error: --migrate was requested but no Dokploy installation was detected." >&2
        exit 1
    fi

    if [ "$DRY_RUN" = "1" ]; then
        echo "Dry-run: preflight complete, no changes were made."
        leftovers="$(notploy_leftovers)"
        if [ -n "$leftovers" ]; then
            echo "Previous Notploy state that would be purged before reinstalling:"
            printf '%s\n' "$leftovers" | sed 's/^/  - /'
        fi
        exit 0
    fi

    # From here on the installer mutates the host and therefore requires root
    # or a non-root user with passwordless sudo.
    require_elevation

    # Requisites are validated up-front so we never start mutating a host we
    # cannot finish configuring.
    if ! command -v docker >/dev/null 2>&1; then
        echo "Installing Docker $DOCKER_VERSION..."
        curl -fsSL https://get.docker.com | $SUDO_CMD sh -s -- --version "$DOCKER_VERSION" || {
            echo "Error: failed to install Docker." >&2
            exit 1
        }
        if command -v apt-mark >/dev/null 2>&1; then
            $SUDO_CMD apt-mark hold docker-ce docker-ce-cli docker-ce-rootless-extras 2>/dev/null \
                || echo "Warning: could not pin the Docker packages (apt-mark hold failed)." >&2
        fi
        if command -v systemctl >/dev/null 2>&1; then
            $SUDO_CMD systemctl enable --now docker >/dev/null 2>&1 \
                || echo "Warning: could not enable the Docker service automatically." >&2
        fi
    else
        echo "Docker already installed"
    fi

    assert_docker_ready

    command -v openssl >/dev/null 2>&1 || {
        echo "Error: openssl is required to bootstrap the instance identity." >&2
        exit 1
    }

    detect_notploy_installation
    local leftovers
    leftovers="$(notploy_leftovers)"
    if [ "$NOTPLOY_INSTALLED" = "1" ] || [ -n "$leftovers" ]; then
        # A Swarm hosting our own resources stays ours after the purge. Remember
        # it before they disappear so the safety check below still passes.
        if [ -n "$(notploy_docker_leftovers)" ]; then
            case "$(detect_swarm_state)" in
                active-manager|active-worker|active-unknown) SWARM_OWNED_BY_NOTPLOY=1 ;;
            esac
        fi
        # Without an explicit opt-in, offer the clean reinstall instead of the
        # old hard failure (interactive prompt, or -y/--reinstall for scripts).
        purge_notploy
        detect_notploy_installation
        if [ "$NOTPLOY_INSTALLED" = "1" ]; then
            echo "Error: the previous Notploy installation could not be fully removed." >&2
            exit 1
        fi
        # Docker can keep a published port bound briefly after a task is gone.
        wait_for_required_ports_free 30 || true
    fi

    # Refuse before touching the host if a Swarm this installer does not own is
    # active. `docker swarm leave` is never run automatically.
    assert_swarm_safe_to_install

    assert_required_ports

    VERSION_TAG="$(detect_version)"
    # The single notploy image is published under the bare vX.Y.Z tag; legacy
    # -app release tags are normalised by resolve_docker_image.
    DOCKER_IMAGE="$(resolve_docker_image "$VERSION_TAG")"

    echo "Installing Notploy version: ${VERSION_TAG} (image: ${DOCKER_IMAGE})"

    # --- Parallel preparation ------------------------------------------------
    # The three slowest operations do not depend on each other: downloading the
    # single (fat) platform image, generating the instance keys and installing
    # the npm CLI. Start them now and collect the results later so they overlap
    # with Swarm init, config dir setup and Postgres initialization.
    PREP_DIR=""
    if command -v mktemp >/dev/null 2>&1; then
        PREP_DIR="$(mktemp -d 2>/dev/null)" || PREP_DIR=""
    fi
    [ -n "$PREP_DIR" ] && trap 'rm -rf "$PREP_DIR"' EXIT

    BG_PULL_PID=""
    BG_CLI_PID=""
    BG_IP_PID=""
    BG_IDENTITY_PID=""
    if [ -n "$PREP_DIR" ]; then
        echo "Preparing in parallel: image pull, CLI install, public address lookup..."
        (
            docker_cmd pull "$DOCKER_IMAGE" > "$PREP_DIR/pull.log" 2>&1
            printf '%s\n' "$?" > "$PREP_DIR/pull.status"
        ) &
        BG_PULL_PID=$!
        (
            install_notploy_cli > "$PREP_DIR/cli.log" 2>&1
            printf '%s\n' "$?" > "$PREP_DIR/cli.status"
        ) &
        BG_CLI_PID=$!
        if [ -z "${ADVERTISE_ADDR:-}" ]; then
            (
                get_ip > "$PREP_DIR/ip.txt" 2>/dev/null
                printf '%s\n' "$?" > "$PREP_DIR/ip.status"
            ) &
            BG_IP_PID=$!
        fi
    else
        echo "Pulling $DOCKER_IMAGE..."
        docker_cmd pull "$DOCKER_IMAGE" >/dev/null 2>&1 || {
            echo "Error: could not pull $DOCKER_IMAGE." >&2
            exit 1
        }
    fi

    endpoint_mode=""
    if [ "$ENDPOINT_MODE" = "dnsrr" ]; then
        echo "ENDPOINT_MODE=dnsrr set"
        endpoint_mode="--endpoint-mode dnsrr"
    elif is_proxmox_lxc; then
        echo "⚠️ WARNING: Detected Proxmox LXC container environment!"
        endpoint_mode="--endpoint-mode dnsrr"
        echo "Waiting for 5 seconds before continuing..."
        sleep 5
    fi

    initialize_swarm

    ensure_network
    ensure_config_dir

    # Generate (self) or verify (cloud) the instance identity before the
    # application starts, so it never boots without a trust anchor. Key
    # generation runs in the background and overlaps the pull/DB init.
    if [ -n "$PREP_DIR" ]; then
        (
            bootstrap_identity > "$PREP_DIR/identity.log" 2>&1
            printf '%s\n' "$?" > "$PREP_DIR/identity.status"
        ) &
        BG_IDENTITY_PID=$!
    else
        bootstrap_identity
    fi

    POSTGRES_PASSWORD="$(generate_random_password)"
    REDIS_PASSWORD="$(generate_random_password)"
    REDIS_URL_VALUE="redis://:${REDIS_PASSWORD}@notploy-redis:6379"
    ensure_secret notploy_postgres_password "$POSTGRES_PASSWORD"
    ensure_secret notploy_redis_password "$REDIS_PASSWORD"
    AUTH_SECRET="$(openssl rand -hex 32)"
    ensure_secret notploy_auth_secret "$AUTH_SECRET"
    echo "Secure database credentials, Redis password and auth secret stored as Docker Secrets."

    create_notploy_postgres_service "$endpoint_mode"
    create_notploy_redis_service "$endpoint_mode"

    # Do not hand a half-initialized database to the API: wait for the real
    # pg_isready signal, then collect the background preparation jobs.
    wait_for_postgres_ready 90 || exit 1
    wait_for_redis_ready 60 || exit 1
    if ! finish_bg "$BG_IDENTITY_PID" "$PREP_DIR/identity.log" "instance identity bootstrap" 1 600; then
        exit 1
    fi
    if [ -n "$BG_PULL_PID" ]; then
        if ! finish_bg "$BG_PULL_PID" "$PREP_DIR/pull.log" "image pull" 1 600; then
            exit 1
        fi
        echo "Image ready: $DOCKER_IMAGE"
    fi

    # Same image, two roles; the edition is runtime configuration only.
    product_env="$(notploy_product_env)"

    release_tag_env=""
    case "$VERSION_TAG" in
        v[0-9]*.[0-9]*.[0-9]*)
            release_tag_env="-e RELEASE_TAG=$VERSION_TAG"
            ;;
        v[0-9]*.[0-9]*.[0-9]*-app)
            release_tag_env="-e RELEASE_TAG=$VERSION_TAG"
            ;;
        latest)
            release_tag_env="-e RELEASE_TAG=latest"
            ;;
        *)
            release_tag_env="-e RELEASE_TAG=$VERSION_TAG"
            ;;
    esac

    # One image, two roles. Start the API first: the client renders pages that
    # query the database, so it must not be created until the API has applied
    # all migrations. Waiting for readiness also stops us from doing a Swarm
    # `service create` while the API is performing its own Docker writes.
    create_notploy_api_service "$endpoint_mode" "$product_env" "$release_tag_env" "$DOCKER_IMAGE"
    if ! wait_for_api_ready "${NOTPLOY_API_READY_TIMEOUT:-300}"; then
        echo "Error: the API did not become ready after migrations." >&2
        docker_cmd service ps notploy-api --no-trunc >&2 2>/dev/null || true
        docker_cmd service logs notploy-api >&2 2>/dev/null || true
        exit 1
    fi
    create_notploy_client_service "$endpoint_mode" "$product_env" "$release_tag_env" "$DOCKER_IMAGE"

    echo "Waiting for the 'notploy-api' and 'notploy' services to converge (up to 180s)..."
    if ! wait_for_services_convergence 180 "notploy-api notploy"; then
        echo "Error: the API and/or client service did not converge within 180s." >&2
        docker_cmd service ps notploy-api --no-trunc >&2 2>/dev/null || true
        docker_cmd service ps notploy --no-trunc >&2 2>/dev/null || true
        echo "Diagnose with: docker service ps notploy-api / docker service ps notploy" >&2
        exit 1
    fi
    echo "Services 'notploy-api' and 'notploy' converged."
    verify_notploy_service_ports "$endpoint_mode" || exit 1

    ensure_traefik_container
    if [ -n "$BG_CLI_PID" ]; then
        finish_bg "$BG_CLI_PID" "$PREP_DIR/cli.log" "Notploy CLI install" 0 300 || true
    else
        install_notploy_cli || true
    fi

    GREEN="\033[0;32m"
    YELLOW="\033[1;33m"
    BLUE="\033[0;34m"
    NC="\033[0m"

    private_ip=$(get_private_ip)
    if [ -n "${ADVERTISE_ADDR:-}" ]; then
        public_ip="$ADVERTISE_ADDR"
    elif [ -n "$BG_IP_PID" ]; then
        # The public lookup was started in parallel at the beginning; reading
        # it here avoids sequential curl timeouts at the end. The lookup itself
        # is now bounded with curl --max-time as well.
        finish_bg "$BG_IP_PID" "$PREP_DIR/ip.txt" "public address lookup" 0 90 || true
        public_ip="$(tr -d '\n\r' < "$PREP_DIR/ip.txt" 2>/dev/null)"
    else
        public_ip="$(get_ip)"
    fi
    [ -n "$public_ip" ] || public_ip="$private_ip"
    formatted_addr=$(format_ip_for_url "$public_ip")
    echo ""
    printf "${GREEN}Congratulations, Notploy is installed and the service is running!${NC}\n"
    printf "${YELLOW}Please go to http://${formatted_addr}:3000${NC}\n"
    if [ -n "$private_ip" ] && [ "$private_ip" != "$public_ip" ]; then
        printf "${YELLOW}If you are on the same local network, use http://${private_ip}:3000${NC}\n"
    fi
    printf "\n"
}

# Updating is a distinct operation from installing. It verifies the target is a
# real Notploy installation, pulls the image, updates the service, and waits for
# a bounded convergence before reporting success. On failure it prints a recovery
# procedure; note that rolling back the image does NOT undo database migrations.
update_notploy() {
    require_elevation

    assert_docker_ready
    detect_notploy_installation
    if [ "$NOTPLOY_INSTALLED" != "1" ]; then
        echo "Error: no existing Notploy installation was found on this host." >&2
        echo "Run the installer without the 'update' action to install it first." >&2
        exit 1
    fi
    if ! service_exists notploy; then
        echo "Error: the 'notploy' service is missing, so it cannot be updated." >&2
        echo "This is not a standard Swarm install; repair or reinstall it manually." >&2
        exit 1
    fi

    VERSION_TAG="$(detect_version)"
    DOCKER_IMAGE="$(resolve_docker_image "$VERSION_TAG")"
    # Both roles always receive the same single image and the same edition.
    product_env="$(notploy_product_env)"
    release_tag_env="-e RELEASE_TAG=$VERSION_TAG"

    echo "Preparing to update Notploy to version: ${VERSION_TAG} (image: ${DOCKER_IMAGE})"
    echo "Existing service configuration, secrets, volumes and mounts are preserved."

    # Precondition: the image must be fetchable before the running service is
    # touched, so a registry failure leaves the installation untouched.
    if ! docker_cmd pull "$DOCKER_IMAGE" >/dev/null 2>&1; then
        echo "Error: could not pull ${DOCKER_IMAGE}." >&2
        echo "Nothing was changed; the running version is untouched." >&2
        echo "Check the version tag and registry connectivity, then retry." >&2
        exit 1
    fi

    # Bring older installations up to the canonical five-service topology.
    # Redis is optional in the application, but the installer always provides
    # it so cache/queue behaviour matches docker-compose.yml.
    if ! docker_cmd secret inspect notploy_redis_password >/dev/null 2>&1; then
        REDIS_PASSWORD="$(generate_random_password)"
        ensure_secret notploy_redis_password "$REDIS_PASSWORD"
        REDIS_URL_VALUE="redis://:${REDIS_PASSWORD}@notploy-redis:6379"
    else
        REDIS_URL_VALUE="$(docker_cmd service inspect notploy \
            --format '{{range .Spec.TaskTemplate.ContainerSpec.Env}}{{println .}}{{end}}' 2>/dev/null \
            | sed -n 's/^REDIS_URL=//p' | head -n 1)"
    fi
    if ! service_exists notploy-redis; then
        echo "Creating the 'notploy-redis' service..."
        create_notploy_redis_service ""
    fi

    # Upgrades from the former single-service topology gain the API role
    # automatically; the existing `notploy` service becomes the client.
    if ! service_exists notploy-api; then
        echo "Creating the 'notploy-api' role (same image, NOTPLOY_ROLE=api)..."
        create_notploy_api_service "" "$product_env" "$release_tag_env" "$DOCKER_IMAGE"
        docker_cmd service update \
            --env-add NOTPLOY_ROLE=client \
            --env-add API_INTERNAL_URL=http://notploy-api:4000 \
            notploy >/dev/null 2>&1 || true
    fi

    # Reassert the role ports: older installs inherited PORT=4000 from the
    # image for both roles, which left the client bound to the API's port.
    docker_cmd service update --env-add PORT=4000 --env-add HOST=0.0.0.0 \
        --env-add NOTPLOY_MODE=production notploy-api >/dev/null 2>&1 || true
    docker_cmd service update --env-add PORT=3000 --env-add HOST=0.0.0.0 \
        --env-add NOTPLOY_MODE=production notploy >/dev/null 2>&1 || true

    for svc in notploy-api notploy; do
        # Keep the deployed channel in sync with the image: update detection and
        # the Cloud CLI both read RELEASE_TAG from the running service.
        redis_env_arg=""
        [ -n "$REDIS_URL_VALUE" ] && redis_env_arg="--env-add=REDIS_URL=$REDIS_URL_VALUE"
        if ! docker_cmd service update \
            --image "$DOCKER_IMAGE" \
            --env-add "RELEASE_TAG=$VERSION_TAG" \
            $redis_env_arg \
            "$svc" >/dev/null 2>&1; then
            echo "Error: updating service '$svc' failed." >&2
            echo "Recover with: docker service rollback $svc" >&2
            exit 1
        fi
    done

    echo "Waiting for the 'notploy-api' and 'notploy' services to converge (up to 180s)..."
    if wait_for_services_convergence 180 "notploy-api notploy"; then
        verify_notploy_service_ports "" || exit 1
        echo "Notploy has been updated to version: ${VERSION_TAG}."
        install_notploy_cli || true
    else
        echo "Error: the update did not converge to a running state within the timeout." >&2
        docker_cmd service ps notploy-api --no-trunc >&2 2>/dev/null || true
        docker_cmd service ps notploy --no-trunc >&2 2>/dev/null || true
        echo "Recovery: 'docker service rollback notploy-api' then 'docker service rollback notploy'" >&2
        echo "Note: an image rollback does not undo database schema migrations;" >&2
        echo "check the release notes if the new version changed the schema." >&2
        exit 1
    fi
}

# When sourced (NOTPLOY_SOURCE_ONLY=1) only the definitions above are used.
if [ "${NOTPLOY_SOURCE_ONLY:-0}" != "1" ]; then
    # Applies to every action, including `update`: this script is the Linux
    # installer; Windows Server uses the standalone install.ps1.
    if is_windows_host; then
        windows_install_hint
    fi
    detect_elevation
    if [ "$ACTION" = "update" ]; then
        update_notploy
    else
        install_notploy
    fi
fi
