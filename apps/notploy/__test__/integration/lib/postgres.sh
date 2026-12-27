# Shared disposable PostgreSQL helper for integration harnesses.
#
# Usage:
#   source apps/notploy/__test__/integration/lib/postgres.sh
#   notploy_start_isolated_postgres "$CONTAINER" "$PG_IMAGE" db_name user password [port|auto]
#
# The helper:
# - starts a throwaway container bound to 127.0.0.1 on an explicit port or a
#   Docker-assigned free loopback port (no fixed-port collisions);
# - polls readiness with a bounded loop (no arbitrary long sleeps);
# - detects an exited container and dumps sanitized diagnostics before cleanup;
# - exports NOTPLOY_DB_URL for the caller.
#
# Callers must still register a cleanup trap removing "$CONTAINER".

notploy_pg_diagnostics() {
  local container="$1"
  echo "--- PostgreSQL container diagnostics ($container) ---" >&2
  docker inspect --format 'status={{.State.Status}} running={{.State.Running}} exit={{.State.ExitCode}} error={{.State.Error}}' "$container" >&2 2>&1 || true
  echo "--- last container logs (sanitized) ---" >&2
  docker logs --tail 80 "$container" 2>&1 \
    | sed -E 's/(PASSWORD|password|POSTGRES_PASSWORD|token|secret)=[^ ]+/\1=[redacted]/g' >&2 || true
  echo "--- end diagnostics ---" >&2
}

notploy_start_isolated_postgres() {
  local container="$1"
  local image="$2"
  local database="$3"
  local user="$4"
  local password="$5"
  local port="${6:-auto}"

  if ! command -v docker >/dev/null 2>&1; then
    echo "Docker is required to start the isolated PostgreSQL container." >&2
    return 1
  fi

  local publish="127.0.0.1::5432"
  if [ "$port" != "auto" ] && [ -n "$port" ]; then
    publish="127.0.0.1:${port}:5432"
  fi

  echo "Starting isolated PostgreSQL ($image) on ${publish}..."
  if ! docker run -d --name "$container" \
      -e "POSTGRES_USER=$user" \
      -e "POSTGRES_PASSWORD=$password" \
      -e "POSTGRES_DB=$database" \
      -p "$publish" \
      "$image" >/dev/null; then
    echo "docker run failed for PostgreSQL image $image." >&2
    notploy_pg_diagnostics "$container"
    return 1
  fi

  local mapped=""
  if [ "$port" = "auto" ] || [ -z "$port" ]; then
    mapped="$(docker port "$container" 5432/tcp 2>/dev/null | head -n 1 | sed -E 's/.*:([0-9]+)$/\1/')"
    if [ -z "$mapped" ]; then
      echo "Could not resolve Docker-assigned PostgreSQL port." >&2
      notploy_pg_diagnostics "$container"
      return 1
    fi
  else
    mapped="$port"
  fi

  local ready=0
  local attempt=0
  local running=""
  while [ "$attempt" -lt 120 ]; do
    attempt=$((attempt + 1))
    running="$(docker inspect --format '{{.State.Running}}' "$container" 2>/dev/null || echo false)"
    if [ "$running" != "true" ]; then
      echo "PostgreSQL container exited before becoming ready (attempt $attempt)." >&2
      notploy_pg_diagnostics "$container"
      return 1
    fi
    if docker exec "$container" pg_isready -U "$user" -d "$database" >/dev/null 2>&1 \
      && docker exec "$container" psql -U "$user" -d "$database" -c 'SELECT 1' >/dev/null 2>&1; then
      ready=1
      break
    fi
    sleep 1
  done

  if [ "$ready" != "1" ]; then
    echo "PostgreSQL did not become ready within 120 seconds." >&2
    notploy_pg_diagnostics "$container"
    return 1
  fi

  echo "PostgreSQL is ready on 127.0.0.1:$mapped."
  NOTPLOY_DB_URL="postgres://${user}:${password}@127.0.0.1:${mapped}/${database}"
  export NOTPLOY_DB_URL
}
