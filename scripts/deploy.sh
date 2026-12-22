#!/usr/bin/env bash
# Deploys the committed code. Usage: DEPLOY_KEY=path/to/key ./scripts/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."
HOST="${DEPLOY_HOST:-ubuntu@164.152.16.129}"
APP=/home/ubuntu/apps/twiggy-genie
: "${DEPLOY_KEY:?set DEPLOY_KEY to the SSH private key path}"
[ -z "$(git status --porcelain)" ] || { echo "Commit your changes first."; exit 1; }
SSH=(ssh -i "$DEPLOY_KEY" -o IdentitiesOnly=yes -o BatchMode=yes -o ServerAliveInterval=15 "$HOST")
git archive HEAD | "${SSH[@]}" "mkdir -p $APP && rm -rf $APP/release.new && mkdir $APP/release.new && tar -x -C $APP/release.new && rm -rf $APP/release && mv $APP/release.new $APP/release"
"${SSH[@]}" "bash $APP/release/deploy/remote.sh"
curl -fsS -m 20 "${PUBLIC_URL:-https://twiggy.masumkabirbiswas.com}/health"; echo
