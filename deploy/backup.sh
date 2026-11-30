#!/usr/bin/env bash
# Dump the database in custom format and prune dumps older than 14 days.
set -euo pipefail

if [ -z "${DATABASE_URL:-}" ]; then
  echo "backup.sh: DATABASE_URL must be set" >&2
  exit 1
fi
BACKUP_DIR="${BACKUP_DIR:-/backups}"
mkdir -p "$BACKUP_DIR"

out="$BACKUP_DIR/budget-$(date +%Y%m%d).dump"
tmp="$out.partial"
trap 'rm -f "$tmp"' EXIT

pg_dump --format=custom --no-owner --file="$tmp" "$DATABASE_URL"
mv "$tmp" "$out"
echo "backup.sh: wrote $out"

# -mtime +13 deletes files 14+ days old, so about 14 daily dumps are kept.
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'budget-*.dump' -mtime +13 -delete
