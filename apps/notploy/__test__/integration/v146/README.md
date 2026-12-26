# Notploy v1.4.6 integration environment

Run from the repository root:

```bash
bash apps/notploy/__test__/integration/v146/run.sh
```

What it runs:

- Real `traefik:v3.3` with the Docker provider and an ACME HTTP-01 resolver.
- Real Pebble ACME server (`ghcr.io/letsencrypt/pebble:latest`) with an
  isolated Compose network and loopback-only ports.
- A `busybox:1.36.1` backend that starts after Traefik with the deterministic
  response `NOTPLOY_V146_INTEGRATION_OK`. This simulates an existing v1.4.5
  domain initially presenting `TRAEFIK DEFAULT CERT`.
- Real HTTP-01 validation inside the Compose network via the `traefik.test`
  alias. No production ACME endpoint or host DNS record is used.
- Explicit trust of the isolated Pebble root for the final TLS handshake.
  Certificate verification is never disabled for the target handshake.
- Traefik Docker discovery is restricted to the isolated Compose project with
  `exposedByDefault: false` and a `com.docker.compose.project` constraint.

What it verifies:

1. Before the domain and router are added, Traefik serves its default cert
   (diagnostic inspection only, kept separate from trusted verification).
2. After the router labels appear, Traefik obtains a certificate from Pebble
   through HTTP-01.
3. The served leaf is not `TRAEFIK DEFAULT CERT`, covers `traefik.test`, is
   within its validity period, has a chain, and verifies against the Pebble
   root with hostname checking enabled.
4. The issued certificate is parsed from `acme.json` and matches the served
   leaf fingerprint.
5. Traefik is restarted and still serves the persisted certificate; the stored
   certificate fingerprint and serial are unchanged (no reissuance).
6. An HTTPS request with hostname/SNI checks returns HTTP 200 with the exact
   backend marker. Redirects, 4xx, 5xx, empty or foreign responses fail.

Scope and limitations:

- This test covers the real Traefik ACME/TLS runtime path and recovery from a
  default-certificate presentation.
- It does not boot the full Notploy backend or an isolated PostgreSQL database,
  and it does not exercise native DNS-01 order issuance (no DNS provider
  credentials or controlled authoritative DNS server are configured). The
  Notploy-side ACME, DNS, Compose confirmation, inventory and recovery logic
  is covered by the unit and mocked-database regression tests under
  `apps/notploy/__test__/v146/`.
- Do not point this environment at production ACME endpoints.
