#!/usr/bin/env bash
set -euo pipefail

readonly STAGING_URL="https://partner-release-candidate---atoll-desk-staging-rhiad5tcea-uw.a.run.app"
readonly STAGING_HOST="partner-release-candidate---atoll-desk-staging-rhiad5tcea-uw.a.run.app"
readonly PROXY_PORT="${STAGING_PROXY_PORT:-18766}"

if [[ "${STAGING_BASE_URL:-$STAGING_URL}" != "$STAGING_URL" ]]; then
  echo "Refusing to run against any origin other than the no-traffic staging candidate." >&2
  exit 2
fi
export STAGING_BASE_URL="$STAGING_URL"
export STAGING_ALLOWED_HOSTS="$STAGING_HOST"
export STAGING_PLATFORM_HOST="$STAGING_HOST"
export STAGING_PARTNER_HOST="${STAGING_PARTNER_HOST:-reservationsandsales.staging.atolldesk.xyz}"
export STAGING_PROXY_URL="${STAGING_PROXY_URL:-http://127.0.0.1:${PROXY_PORT}}"
export STAGING_IAM_PROXY=true

# The proxy obtains Cloud Run IAM authorization without replacing the app's
# Authorization header, so the suite can exercise the staging test issuer.
gcloud run services proxy atoll-desk-staging \
  --project=maldivesagent-72de7-492913 --region=us-west1 \
  --tag=partner-release-candidate --port="$PROXY_PORT" >/tmp/atoll-staging-proxy.log 2>&1 &
proxy_pid=$!
cleanup() { kill "$proxy_pid" >/dev/null 2>&1 || true; }
trap cleanup EXIT

for _ in $(seq 1 30); do
  if node -e 'fetch(process.env.STAGING_PROXY_URL + "/").then(()=>process.exit(0)).catch(()=>process.exit(1))' >/dev/null 2>&1; then break; fi
  sleep 1
done

node scripts/run-staging-authorization.mjs
