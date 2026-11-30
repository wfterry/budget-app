#!/usr/bin/env bash
# Backup -> restore round trip against the test database. Writes no data.
set -euo pipefail

: "${DATABASE_URL_TEST:?DATABASE_URL_TEST must be set}"
HERE="$(cd "$(dirname "$0")" && pwd)"
SCRATCH_DB="budget_restore_test"

base="${DATABASE_URL_TEST%%\?*}"
src_db="$(psql "$DATABASE_URL_TEST" -Atqc 'select current_database()')"
if [ -z "$src_db" ] || [ "$src_db" = "$SCRATCH_DB" ]; then
  echo "FAIL: source database name is empty or equals scratch name '$SCRATCH_DB'" >&2
  exit 1
fi
admin_url="${base%/*}/postgres"
scratch_url="${base%/*}/${SCRATCH_DB}"

tmpdir="$(mktemp -d)"
cleanup() {
  psql "$admin_url" -v ON_ERROR_STOP=1 -qc "DROP DATABASE IF EXISTS \"${SCRATCH_DB}\"" >/dev/null 2>&1 || true
  rm -rf "$tmpdir"
}
trap cleanup EXIT

export DATABASE_URL="$DATABASE_URL_TEST"

BACKUP_DIR="$tmpdir" "$HERE/backup.sh"
dump="$(ls -t "$tmpdir"/budget-*.dump | head -n 1)"
[ -s "$dump" ] || { echo "FAIL: no dump produced" >&2; exit 1; }

RESTORE_DB="$SCRATCH_DB" "$HERE/restore.sh" "$dump"

src_count="$(psql "$DATABASE_URL_TEST" -Atc 'select count(*) from "transaction"')"
dst_count="$(psql "$scratch_url" -Atc 'select count(*) from "transaction"')"
if [ "$src_count" != "$dst_count" ]; then
  echo "FAIL: transaction count mismatch (source=$src_count restored=$dst_count)" >&2
  exit 1
fi
echo "OK: transaction counts match ($src_count)"

# Safety: restore must refuse to target the source DB. Use an unreachable server
# so this check can never touch a real database.
out="$(DATABASE_URL="postgres://x@127.0.0.1:1/${src_db}" RESTORE_DB="$src_db" "$HERE/restore.sh" "$dump" 2>&1)" && rc=0 || rc=$?
if [ "$rc" -eq 0 ] || ! grep -q 'refusing' <<<"$out"; then
  echo "FAIL: restore.sh did not refuse (rc=$rc): $out" >&2
  exit 1
fi
echo "OK: restore refuses (guard message: $out)"

# Valid scratch name but unreachable server: must refuse (cannot confirm live DB name).
out="$(DATABASE_URL="postgres://x@127.0.0.1:1/${src_db}" RESTORE_DB="$SCRATCH_DB" "$HERE/restore.sh" "$dump" 2>&1)" && rc=0 || rc=$?
if [ "$rc" -eq 0 ] || ! grep -q 'refusing' <<<"$out"; then
  echo "FAIL: restore.sh did not refuse with unreachable server (rc=$rc): $out" >&2
  exit 1
fi
echo "OK: restore refuses when live DB name cannot be confirmed"
