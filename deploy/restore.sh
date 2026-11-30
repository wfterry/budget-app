#!/usr/bin/env bash
# Restore a dump into a scratch database (never the live one).
set -euo pipefail

if [ $# -lt 1 ] || [ -z "${1:-}" ]; then
  echo "usage: restore.sh <dumpfile>" >&2
  exit 1
fi
dump="$1"
if [ ! -f "$dump" ]; then
  echo "restore.sh: dump file not found: $dump" >&2
  exit 1
fi
if [ -z "${DATABASE_URL:-}" ]; then
  echo "restore.sh: DATABASE_URL must be set" >&2
  exit 1
fi

RESTORE_DB="${RESTORE_DB:-budget_restore_test}"
base="${DATABASE_URL%%\?*}"
server="${base%/*}"

# Only ever drop a scratch database named *_restore_test.
case "$RESTORE_DB" in
  ""|*[!A-Za-z0-9_]*) echo "restore.sh: refusing: RESTORE_DB must match [A-Za-z0-9_]+" >&2; exit 1 ;;
  *_restore_test) ;;
  *) echo "restore.sh: refusing: RESTORE_DB must end in _restore_test" >&2; exit 1 ;;
esac

# Ask the server for the live database name; never trust the URL string.
live_db="$(psql "$DATABASE_URL" -Atqc 'select current_database()' 2>/dev/null || true)"
if [ -z "$live_db" ]; then
  echo "restore.sh: refusing: could not determine the live database name from the server" >&2
  exit 1
fi
if [ "$RESTORE_DB" = "$live_db" ]; then
  echo "restore.sh: refusing to restore over the live database '$live_db'" >&2
  exit 1
fi

psql "$server/postgres" -v ON_ERROR_STOP=1 -q \
  -c "DROP DATABASE IF EXISTS \"$RESTORE_DB\"" \
  -c "CREATE DATABASE \"$RESTORE_DB\""
pg_restore --no-owner --exit-on-error --dbname="$server/$RESTORE_DB" "$dump"
echo "restore.sh: restored into $RESTORE_DB"
