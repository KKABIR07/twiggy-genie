#!/usr/bin/env bash
# Runs on the server, from an uploaded release. Usage: remote.sh deploy | rollback | restart
#
# The app folder holds .env, releases/<commit>, and two links: `release` is the one that is
# running and `release.previous` the one before it. Images are tagged with the same commit.
# The database volume is never touched.
set -euo pipefail
umask 077
HERE="$(cd "$(dirname "$0")/.." && pwd -P)"
APP="$(dirname "$(dirname "$HERE")")"
ENV_FILE="$APP/.env"
SERVICES=(api web voice speech)

compose() { RELEASE="$1" docker compose --env-file "$ENV_FILE" -f "$APP/releases/$1/deploy/compose.yml" "${@:2}"; }
linked() { if [ -L "$APP/$1" ]; then basename "$(readlink "$APP/$1")"; fi; }
link() { ln -sfn "releases/$2" "$APP/$1"; }

# Releases made before images had tags become the release "legacy", so there is a way back to them.
adopt_legacy() {
  if [ -L "$APP/release" ] || [ ! -d "$APP/release" ]; then return; fi
  local service image
  for service in "${SERVICES[@]}"; do
    image="$(docker inspect -f '{{.Image}}' "twiggy-genie-$service-1")" || {
      echo "The $service container is gone, so the running version cannot be kept for a rollback."
      echo "To deploy without one, first rename $APP/release."
      exit 1
    }
    docker tag "$image" "twiggy-genie-$service:legacy"
  done
  rm -rf "$APP/releases/legacy"
  mv "$APP/release" "$APP/releases/legacy" && link release legacy
  # Its own scripts know nothing about releases. Its compose file stays as it was.
  cp "$HERE"/deploy/*.sh "$APP/releases/legacy/deploy/"
}

start() {
  local service
  if [ "$1" = legacy ]; then # Its compose file has no image names, so it uses "latest".
    for service in "${SERVICES[@]}"; do
      docker tag "twiggy-genie-$service:legacy" "twiggy-genie-$service:latest" || return 1
    done
  fi
  compose "$1" up -d --no-build --remove-orphans
}

healthy() {
  local _
  for _ in $(seq "${HEALTH_TRIES:-90}"); do
    if curl -fs -m 5 -o /dev/null http://127.0.0.1:3201/health && curl -fs -m 5 -o /dev/null http://127.0.0.1:3200/ \
      && docker exec twiggy-genie-web-1 node -e 'Promise.all(["http://voice:8080/","http://speech:8090/"].map(u=>fetch(u).then(r=>{if(!r.ok)throw 1}))).then(()=>process.exit(0),()=>process.exit(1))'; then
      return 0
    fi
    sleep 1
  done
  return 1
}

# Starts release $1. If it is not healthy, starts $2 again and fails.
switch() {
  if start "$1" && healthy; then echo "healthy: $1"; return; fi
  compose "$1" logs --tail 40 || true
  echo "FAILED: release $1 is not healthy."
  if [ -z "$2" ]; then
    echo "There is no earlier release to go back to."
  elif start "$2" && healthy; then
    echo "Went back to $2, which is healthy."
  else
    compose "$2" logs --tail 40 || true
    echo "GOING BACK TO $2 FAILED TOO. THE SITE IS DOWN. See Rollback in docs/OPERATIONS.md."
  fi
  exit 1
}

save_database() {
  if docker exec twiggy-genie-db-1 pg_isready -q -U twiggy -d twiggy; then
    bash "$HERE/deploy/backup.sh" "$1"
  else
    echo "WARNING: the database is not running, so it was not backed up first."
  fi
}

# Keeps the current and previous releases. Only ever removes this app's own images.
remove_old() {
  local now before name service
  now="$(linked release)" before="$(linked release.previous)"
  for name in "$APP"/releases/*; do
    name="$(basename "$name")"
    [ "$name" = "$now" ] || [ "$name" = "$before" ] || rm -rf "$APP/releases/$name"
  done
  for service in "${SERVICES[@]}"; do
    for name in $(docker images "twiggy-genie-$service" --format '{{.Tag}}'); do
      [ "$name" = "$now" ] || [ "$name" = "$before" ] || docker rmi "twiggy-genie-$service:$name" >/dev/null 2>&1 || true
    done
  done
}

# Nightly backup, as a systemd user timer (this server has no cron).
nightly_backup() {
  local units="$HOME/.config/systemd/user" user
  user="$(id -un)"
  XDG_RUNTIME_DIR="/run/user/$(id -u)"
  export XDG_RUNTIME_DIR
  mkdir -p "$units"
  printf '[Unit]\nDescription=Twiggy Genie database backup\n[Service]\nType=oneshot\nExecStart=/usr/bin/bash %s/release/deploy/backup.sh\n' "$APP" > "$units/twiggy-backup.service"
  printf '[Unit]\nDescription=Nightly Twiggy Genie backup\n[Timer]\nOnCalendar=*-*-* 21:30:00 UTC\nPersistent=true\n[Install]\nWantedBy=timers.target\n' > "$units/twiggy-backup.timer"
  if ! systemctl --user daemon-reload || ! systemctl --user enable --now twiggy-backup.timer; then
    echo "WARNING: THE NIGHTLY BACKUP TIMER COULD NOT BE STARTED. There are no automatic backups."
    return
  fi
  # Without lingering, user timers stop when the last SSH session ends.
  lingers() { [ "$(loginctl show-user "$user" -p Linger --value 2>/dev/null)" = yes ]; }
  lingers || loginctl --no-ask-password enable-linger "$user" 2>/dev/null || sudo -n loginctl enable-linger "$user" 2>/dev/null || true
  if ! lingers; then
    echo "WARNING: NIGHTLY BACKUPS WILL NOT RUN while nobody is logged in."
    echo "WARNING: run this once on the server: sudo loginctl enable-linger $user"
  fi
}

deploy() {
  local new old back
  new="$(basename "$HERE")"
  [ -f "$ENV_FILE" ] || echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)" > "$ENV_FILE"
  adopt_legacy
  old="$(linked release)" back="$old"
  [ "$old" != "$new" ] || back="$(linked release.previous)"
  compose "$new" build
  if [ -n "$old" ]; then save_database "before-$new"; fi
  switch "$new" "$back"
  if [ "$old" != "$new" ]; then
    [ -z "$old" ] || link release.previous "$old"
    link release "$new"
  fi
  remove_old
  nightly_backup
}

rollback() {
  local now back
  now="$(linked release)" back="$(linked release.previous)"
  [ -n "$back" ] || { echo "There is no previous release."; exit 1; }
  save_database "before-rollback"
  switch "$back" "$now"
  link release "$back"
  link release.previous "$now"
}

# Needed after editing .env.
restart() {
  local now
  now="$(linked release)"
  [ -n "$now" ] || { echo "Nothing has been deployed yet."; exit 1; }
  switch "$now" ""
}

exec 9> "$APP/.lock"
flock -n 9 || { echo "Another deploy is running."; exit 1; }
case "${1:-}" in
  deploy | rollback | restart) "$1" ;;
  *) echo "Usage: remote.sh deploy | rollback | restart"; exit 2 ;;
esac
docker ps --filter label=com.docker.compose.project=twiggy-genie --format '{{.Names}} {{.Image}} {{.Status}}'
