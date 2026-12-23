#!/usr/bin/env bash
# Replaces the whole database with a backup. Usage, on the server: restore.sh FILE.sql.gz
# Either everything is restored or nothing changes. The current data is saved first.
set -euo pipefail
export DB="${DB:-twiggy-genie-db-1}"
API="${API:-twiggy-genie-api-1}"
FILE="${1:?usage: restore.sh FILE.sql.gz}"

# A cut-off file must be caught here: psql cannot tell it from a short one.
gunzip -t "$FILE"
gunzip -c "$FILE" | tail -10 | grep -q "PostgreSQL database dump complete" || { echo "$FILE is not a complete backup."; exit 1; }
docker exec "$DB" pg_isready -q -U twiggy -d twiggy || { echo "The database is not running."; exit 1; }
docker inspect "$API" > /dev/null

echo "This replaces ALL current data in $DB with $FILE."
echo "Accounts and orders made after that backup will be gone. The site is down meanwhile."
read -r -p 'Type "restore" to continue: ' answer
[ "$answer" = restore ] || { echo "Nothing was changed."; exit 1; }

trap 'docker start "$API" > /dev/null && echo "The api is started again."' EXIT
docker stop "$API" > /dev/null
bash "$(dirname "$0")/backup.sh" before-restore

# Emptying the schema first also removes tables that are newer than the backup.
if {
  echo "SET client_min_messages = warning; SET lock_timeout = '10s';"
  echo "DROP SCHEMA public CASCADE; CREATE SCHEMA public AUTHORIZATION pg_database_owner; GRANT USAGE ON SCHEMA public TO PUBLIC;"
  echo "COMMENT ON SCHEMA public IS 'standard public schema';"
  gunzip -c "$FILE"
} | docker exec -i "$DB" psql -X -q -o /dev/null -v ON_ERROR_STOP=1 --single-transaction -U twiggy -d twiggy; then
  echo "Restored $FILE."
else
  echo "RESTORE FAILED. Nothing was changed."
  exit 1
fi
