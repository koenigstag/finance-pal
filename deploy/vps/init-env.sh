#!/usr/bin/env bash
# Finance Pal API: creates the service's env file with fresh secrets, or adds secrets a newer
# version of the API requires to an existing one. Never changes a value already there, so
# re-running is safe. Called by root-setup.sh and update.sh; no sudo needed.
#
# The database passwords are random hex (no characters that need escaping in a URL), generated
# here and never printed. root-setup.sh reads them from this file to create the roles.
set -euo pipefail

ENV_FILE="$HOME/.config/containers/env/finance-api.env"

mkdir -p "$(dirname "$ENV_FILE")"
umask 077

if [[ ! -e "$ENV_FILE" ]]; then
  api_password="$(openssl rand -hex 24)"
  user_password="$(openssl rand -hex 24)"

  cat >"$ENV_FILE" <<ENV
NODE_ENV=production
# Reachable only through nginx on this machine.
HOST=127.0.0.1
PORT=3002
# Runtime role: not the table owner, so row-level security applies to it.
DATABASE_URL=postgres://ft_user:${user_password}@127.0.0.1:5432/finance_tracker
# Schema owner for migrations; bypasses RLS on purpose.
MIGRATION_DATABASE_URL=postgres://ft_api:${api_password}@127.0.0.1:5432/finance_tracker
# The GitHub Pages site. Origins only, comma-separated, no paths.
CORS_ORIGINS=https://koenigstag.github.io
ENV
  echo "Created $ENV_FILE"
fi

# Secrets are appended only when missing: a key that already exists keeps its value, so
# sessions signed with it stay valid across deploys.
add_secret() {
  local name="$1" comment="$2"
  if ! grep -q "^${name}=" "$ENV_FILE"; then
    printf '# %s\n%s=%s\n' "$comment" "$name" "$(openssl rand -hex 48)" >>"$ENV_FILE"
    echo "Added $name to $ENV_FILE"
  fi
}

add_secret JWT_ACCESS_SECRET 'Signs access tokens.'
add_secret JWT_REFRESH_SECRET 'Signs refresh tokens; must differ from JWT_ACCESS_SECRET.'

# OAuth sign-in for apps reaching the MCP endpoint, an AI assistant say: where this API and the
# web app are reached from outside. Not secrets, but added the same way, once: a value changed by
# hand stays. The API wants both or neither.
if ! grep -q '^PUBLIC_API_URL=' "$ENV_FILE" && ! grep -q '^WEB_APP_URL=' "$ENV_FILE"; then
  cat >>"$ENV_FILE" <<'ENV'
# Sign-in for apps reaching the MCP endpoint: this API's public origin, and the web app's URL.
PUBLIC_API_URL=https://finance-api.tfc-russia.xyz
WEB_APP_URL=https://koenigstag.github.io/finance-pal
ENV
  echo "Added PUBLIC_API_URL and WEB_APP_URL to $ENV_FILE"
fi

# Monobank sync encrypts each person's bank token with this key (32 bytes, base64). Added once,
# like the secrets above. Should it ever be lost, each connection asks its owner for the token
# again: nothing else is lost. See docs/monobank.md.
if ! grep -q '^BANK_TOKEN_KEY=' "$ENV_FILE"; then
  printf '# %s\n%s=%s\n' 'Encrypts bank tokens for monobank sync; keep it.' BANK_TOKEN_KEY "$(openssl rand -base64 32)" >>"$ENV_FILE"
  echo "Added BANK_TOKEN_KEY to $ENV_FILE"
fi

# Push notifications, unlike the secrets above, are left commented out and filled in by hand.
# A VAPID pair is not rotatable: every device is registered against the public key it subscribed
# with, so a newly generated pair would stop reaching all of them, silently. A deploy must never
# be able to do that, which is why nothing here generates one.
if ! grep -q 'VAPID_PUBLIC_KEY' "$ENV_FILE"; then
  cat >>"$ENV_FILE" <<'NOTE'

# Push notifications (optional; the API runs without them and the app hides the switch).
# Generate one pair, once: pnpm --filter @ft/api exec web-push generate-vapid-keys
# Fill in all three — the API refuses to start with some of them — and restart it.
# See docs/push-notifications.md.
#VAPID_PUBLIC_KEY=
#VAPID_PRIVATE_KEY=
#VAPID_SUBJECT=mailto:you@example.com
NOTE
  echo "Added push notification placeholders to $ENV_FILE"
fi
