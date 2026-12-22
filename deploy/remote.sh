#!/usr/bin/env bash
# Runs on the server from the uploaded release. Keeps .env and the database volume.
set -euo pipefail
cd "$(dirname "$0")"
umask 077
ENV_FILE=/home/ubuntu/apps/twiggy-genie/.env
[ -f "$ENV_FILE" ] || echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)" > "$ENV_FILE"
docker compose --env-file "$ENV_FILE" up -d --build --remove-orphans

# Nightly backup, as a systemd user timer (this server has no cron).
export XDG_RUNTIME_DIR="/run/user/$(id -u)"
UNITS="$HOME/.config/systemd/user"
mkdir -p "$UNITS"
printf '[Unit]\nDescription=Twiggy Genie database backup\n[Service]\nType=oneshot\nExecStart=/usr/bin/bash %s/backup.sh\n' "$PWD" > "$UNITS/twiggy-backup.service"
printf '[Unit]\nDescription=Nightly Twiggy Genie backup\n[Timer]\nOnCalendar=*-*-* 21:30:00 UTC\nPersistent=true\n[Install]\nWantedBy=timers.target\n' > "$UNITS/twiggy-backup.timer"
systemctl --user daemon-reload
systemctl --user enable --now twiggy-backup.timer
for _ in $(seq 60); do
  if curl -fs http://127.0.0.1:3201/health >/dev/null && curl -fs -o /dev/null http://127.0.0.1:3200/ \
    && docker compose --env-file "$ENV_FILE" exec -T web node -e 'Promise.all(["http://voice:8080/","http://speech:8090/"].map(u=>fetch(u).then(r=>{if(!r.ok)throw 1}))).then(()=>process.exit(0),()=>process.exit(1))'; then
    echo "healthy"; docker compose --env-file "$ENV_FILE" ps --format '{{.Service}} {{.Status}}'; exit 0
  fi
  sleep 1
done
echo "not healthy"; docker compose --env-file "$ENV_FILE" logs --tail 40; exit 1
