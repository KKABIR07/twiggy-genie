#!/usr/bin/env bash
# Deploys the commit that is on origin/main, or goes back to the release before it.
# Usage: DEPLOY_KEY=path/to/key ./scripts/deploy.sh [rollback|restart]
# DEPLOY_ANYWAY=1 deploys HEAD even if it is not origin/main. Uncommitted changes are never sent.
set -euo pipefail
cd "$(dirname "$0")/.."
HOST="${DEPLOY_HOST:-ubuntu@164.152.16.129}"
APP=/home/ubuntu/apps/twiggy-genie
: "${DEPLOY_KEY:?set DEPLOY_KEY to the SSH private key path}"
on_server() { ssh -i "$DEPLOY_KEY" -o IdentitiesOnly=yes -o BatchMode=yes -o ServerAliveInterval=15 "$HOST" "$1"; }

case "${1:-deploy}" in
  rollback | restart) on_server "bash $APP/release/deploy/remote.sh $1" ;;
  deploy)
    problem=""
    [ -z "$(git status --porcelain)" ] || problem="There are uncommitted changes."
    git fetch -q origin main || problem="Could not reach origin."
    [ -n "$problem" ] || [ "$(git rev-parse HEAD)" = "$(git rev-parse FETCH_HEAD)" ] || problem="HEAD is not origin/main."
    if [ -n "$problem" ]; then
      echo "$problem"
      [ "${DEPLOY_ANYWAY:-}" = 1 ] || { echo "Set DEPLOY_ANYWAY=1 to deploy the commit at HEAD anyway."; exit 1; }
    fi
    TAG="$(git rev-parse --short=12 HEAD)"
    NEW="$APP/releases/$TAG"
    git archive HEAD | on_server "set -e; rm -rf $NEW.new; mkdir -p $NEW.new; tar -x -C $NEW.new; rm -rf $NEW; mv $NEW.new $NEW"
    on_server "bash $NEW/deploy/remote.sh deploy"
    ;;
  *) echo "Usage: deploy.sh [rollback|restart]"; exit 2 ;;
esac
curl -fsS -m 20 "${PUBLIC_URL:-https://twiggy.masumkabirbiswas.com}/health"; echo
