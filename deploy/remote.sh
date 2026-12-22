#!/usr/bin/env bash
# Runs on the server from the uploaded release. Keeps .env and the database volume.
set -euo pipefail
cd "$(dirname "$0")"
umask 077
ENV_FILE=/home/ubuntu/apps/twiggy-genie/.env
[ -f "$ENV_FILE" ] || echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)" > "$ENV_FILE"
docker compose --env-file "$ENV_FILE" up -d --build --remove-orphans
for _ in $(seq 60); do
  if curl -fs http://127.0.0.1:3201/health >/dev/null && curl -fs -o /dev/null http://127.0.0.1:3200/; then
    echo "healthy"; docker compose --env-file "$ENV_FILE" ps --format '{{.Service}} {{.Status}}'; exit 0
  fi
  sleep 1
done
echo "not healthy"; docker compose --env-file "$ENV_FILE" logs --tail 40; exit 1
