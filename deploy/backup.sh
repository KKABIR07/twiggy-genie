#!/usr/bin/env bash
# Database backup on the server, nightly and before each deploy. Keeps 14 days.
# Usage: backup.sh [note for the file name]. To restore, use restore.sh.
set -euo pipefail
umask 077
DB="${DB:-twiggy-genie-db-1}"
DIR="$HOME/backups/twiggy-genie"
mkdir -p "$DIR"
FILE="$DIR/$(date +%F-%H%M%S)${1:+-$1}.sql.gz"
docker exec "$DB" pg_dump -U twiggy --clean --if-exists twiggy | gzip > "$FILE.part"
gunzip -c "$FILE.part" | tail -10 | grep -q "PostgreSQL database dump complete"
mv "$FILE.part" "$FILE"
find "$DIR" \( -name '*.sql.gz' -o -name '*.part' \) -mtime +14 -delete
echo "saved $FILE ($(du -h "$FILE" | cut -f1))"
