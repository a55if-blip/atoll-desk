#!/bin/sh
set -eu

cd "$(dirname "$0")/.."

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker is required. Install/start Docker Desktop first." >&2
  exit 1
fi

if [ ! -f .env.app ]; then
  cp .env.example .env.app
  chmod 600 .env.app
  echo "Created .env.app from .env.example. Add server configuration locally; do not paste secrets into chat."
fi

printf 'Choose Atoll Desk login username [atoll-admin]: '
read ATOLL_USERNAME
ATOLL_USERNAME=${ATOLL_USERNAME:-atoll-admin}
case "$ATOLL_USERNAME" in
  *[!a-zA-Z0-9._-]*|'') echo "Username may contain only letters, numbers, dot, underscore, and hyphen." >&2; exit 1 ;;
esac

printf 'Choose a strong Atoll Desk password (minimum 16 characters): '
stty -echo
read ATOLL_PASSWORD
stty echo
printf '\n'
if [ "${#ATOLL_PASSWORD}" -lt 16 ]; then
  echo "Password must be at least 16 characters." >&2
  exit 1
fi

# Hash with Caddy's bcrypt implementation; only the hash is written to disk.
ATOLL_PASSWORD_HASH=$(docker run --rm caddy:2-alpine caddy hash-password --plaintext "$ATOLL_PASSWORD")
umask 077
printf 'ATOLL_USERNAME=%s\nATOLL_PASSWORD_HASH=%s\n' "$ATOLL_USERNAME" "$ATOLL_PASSWORD_HASH" > .env.proxy
chmod 600 .env.proxy
unset ATOLL_PASSWORD ATOLL_PASSWORD_HASH

echo "Password hash saved in .env.proxy (mode 600). The raw password was not saved."
echo "Gateway binds only to 127.0.0.1:8080; it is not public or tunneled."
echo "Complete .env.app, then run: docker compose up --build -d"
