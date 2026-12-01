#!/usr/bin/env bash
set -euo pipefail

# This harness is intentionally pinned to the known staging Cloud Run URL.
# Never point it at production or a user-supplied arbitrary host.
readonly STAGING_URL="https://atoll-desk-staging-rhiad5tcea-uw.a.run.app"
readonly STAGING_HOST="atoll-desk-staging-rhiad5tcea-uw.a.run.app"

if [[ "${STAGING_BASE_URL:-}" != "$STAGING_URL" ]]; then
  echo "Refusing to run: set STAGING_BASE_URL exactly to $STAGING_URL" >&2
  exit 2
fi

required=(STAGING_IAM_TOKEN STAGING_ADMIN_TOKEN STAGING_FINANCE_TOKEN STAGING_SALES_TOKEN STAGING_RESERVATIONS_TOKEN STAGING_AUDITOR_TOKEN STAGING_UNPRIVILEGED_TOKEN STAGING_EXPIRED_TOKEN STAGING_REVOKED_TOKEN STAGING_USER_A_TOKEN STAGING_USER_B_TOKEN STAGING_CHAT_KEY_A STAGING_CHAT_KEY_B)
missing=()
for name in "${required[@]}"; do
  if [[ -z "${!name:-}" ]]; then missing+=("$name"); fi
done
if (( ${#missing[@]} )); then
  printf 'Refusing to run authenticated staging acceptance; missing: %s\n' "${missing[*]}" >&2
  exit 2
fi

export STAGING_ALLOWED_HOSTS="$STAGING_HOST"
# The controlled finance-write fixture is intentionally excluded. The suite
# checks finance read authorization and rejects unauthorized writes only.
unset STAGING_FINANCE_FIXTURE_JSON

exec bun test tests/staging-authorization.test.ts
