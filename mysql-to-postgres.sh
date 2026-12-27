#!/usr/bin/env bash
# Sends an encrypted MySQL backup made by db-backup-cloudflare to a PostgreSQL database.
# Usage: ./mysql-to-postgres.sh [backup.sql.gz.gpg] [postgresql-url] [--skip-terabox] [--replace]
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"

usage() {
  cat <<USAGE
Usage: $0 [backup.sql.gz.gpg] [postgresql-url] [--skip-terabox] [--replace]

  backup           the file from Google Drive: db-backups/<name>/<name>_<date>.sql.gz.gpg
                   Left out, the newest one in ~/Downloads is offered.
                   Decrypted .sql.gz and .sql files work too.
  postgresql-url   postgresql://user:password@host:5432/database
                   Left out, it is read from POSTGRES_URL or asked for, which keeps the
                   password out of your shell history.
  --skip-terabox   leave out the Terabox videos and their views
  --replace        delete what the PostgreSQL database already holds first

The backup's passphrase is asked for, or read from BACKUP_PASSPHRASE.

Example: $0 ~/Downloads/mydb_2026-12-20_23-50.sql.gz.gpg --skip-terabox
USAGE
}

fail() {
  echo "$1" >&2
  exit 1
}

newest_download() {
  local newest="" candidate
  for candidate in "$HOME/Downloads"/*.sql.gz.gpg; do
    [ -f "$candidate" ] || continue
    if [ -z "$newest" ] || [ "$candidate" -nt "$newest" ]; then newest="$candidate"; fi
  done
  echo "$newest"
}

file=""
url="${POSTGRES_URL:-}"
options=()
for arg in "$@"; do
  case "$arg" in
    -h|--help) usage; exit 0 ;;
    --replace|--skip-terabox) options+=("$arg") ;;
    postgres://*|postgresql://*) url="$arg" ;;
    -*) fail "Unknown option: $arg" ;;
    *://*) fail "The database URL must start with postgresql://" ;;
    *) [ -z "$file" ] || fail "Give only one backup file"; file="$arg" ;;
  esac
done

if [ -z "$file" ]; then
  file="$(newest_download)"
  [ -n "$file" ] || fail "No .sql.gz.gpg file in ~/Downloads. Download one from Google Drive (db-backups/<name>/) first."
  [ -t 0 ] || fail "Give the backup file as an argument"
  read -rp "Use $(basename "$file")? [y/N] " answer
  case "$answer" in y|Y|yes) ;; *) fail "Cancelled" ;; esac
fi
[ -f "$file" ] || fail "There is no file $file"
file="$(cd "$(dirname "$file")" && pwd)/$(basename "$file")"

if [ -z "$url" ]; then
  [ -t 0 ] || fail "Give the PostgreSQL URL as an argument or in POSTGRES_URL"
  read -rsp "PostgreSQL URL (hidden): " url
  echo
fi
case "$url" in
  postgres://*|postgresql://*) ;;
  *) fail "The database URL must start with postgresql://" ;;
esac

command -v node >/dev/null || fail "Node.js isn't installed"
case "$file" in
  *.gpg) command -v gpg >/dev/null || fail "gpg isn't installed (macOS: brew install gnupg)" ;;
esac
cd "$ROOT/server"
if [ ! -d node_modules/pg ]; then
  echo "Installing the server's packages..."
  npm install
fi

target="${url##*@}"
echo "Sending $(basename "$file") to ${target%%\?*}"
# A real environment variable wins over server/.env, which still supplies ACCOUNT_PEPPER.
DATABASE_URL="$url" exec node --env-file-if-exists=.env scripts/import-mysql-backup.js "$file" ${options[@]+"${options[@]}"}
