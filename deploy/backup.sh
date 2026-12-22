#!/usr/bin/env bash
# Nightly database backup on the server. Keeps 14 days.
# Restore: gunzip -c FILE | docker exec -i twiggy-genie-db-1 psql -U twiggy -d twiggy
set -euo pipefail
umask 077
DIR="$HOME/backups/twiggy-genie"
mkdir -p "$DIR"
FILE="$DIR/$(date +%F-%H%M).sql.gz"
docker exec twiggy-genie-db-1 pg_dump -U twiggy --clean --if-exists twiggy | gzip > "$FILE.part"
gunzip -c "$FILE.part" | tail -5 | grep -q "PostgreSQL database dump complete"
mv "$FILE.part" "$FILE"
find "$DIR" -name '*.sql.gz' -mtime +14 -delete
echo "saved $FILE ($(du -h "$FILE" | cut -f1))"
