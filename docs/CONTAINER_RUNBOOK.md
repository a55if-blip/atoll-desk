# Atoll Desk — password-protected local container

## Security layout

- `app` is the production Node server in a Docker container, runs as the unprivileged `node` user, has a read-only root filesystem, drops Linux capabilities, and is not published to the host.
- `gateway` is a Caddy container that enforces HTTP Basic Authentication using a bcrypt password hash. The raw password is not stored in `.env.proxy`.
- The only published listener is `127.0.0.1:8080`. It is loopback-only: no LAN listener, public URL, or Cloudflare Tunnel is configured.
- Both containers share a private Docker bridge network. The gateway is the only entry point.
- `.env.app`, `.env.proxy`, and `.atoll-desk-login.txt` are local-only files and are excluded from Git and Docker build context.

## First-time setup

1. Start Docker Desktop.
2. Run `./scripts/setup-container-auth.sh` and choose a unique username and a strong password of at least 16 characters. The script stores only a bcrypt hash in `.env.proxy` (file mode 600).
3. Complete `.env.app` locally. For the loopback-only local Caddy gateway, explicitly set `ATOLL_ALLOW_LOCALHOST_API=true`; this opt-in is needed because production mode otherwise rejects localhost as an unregistered workspace host. Never set this flag on a publicly reachable deployment. At minimum, configure a real PostgreSQL `DATABASE_URL`, `FIREBASE_PROJECT_ID`, and `FIREBASE_AUDIENCE`. Before enabling lead intake, also provision `CONTACT_HASH_SECRET`, `LEAD_CONTACT_ENCRYPTION_KEYRING`, and `LEAD_CONTACT_ENCRYPTION_ACTIVE_KEY_ID` in the secret manager. Add the verified Firebase browser configuration as Docker build args if using Firebase sign-in. Do not put secrets in frontend `VITE_` variables.
4. Apply the repository migrations to the selected database and verify restore/backup before enabling live WhatsApp.
5. Build and start with `docker compose up --build -d`.
6. Open `http://127.0.0.1:8080`. The gateway asks for the Basic Auth username/password; Firebase sign-in and application role checks remain additional controls.

## Operations

- Status: `docker compose ps`
- Logs: `docker compose logs --tail=200 app gateway`
- Stop: `docker compose down` (persistent Caddy volumes are retained)
- Rebuild: `docker compose up --build -d`

Do not expose port 8080 to `0.0.0.0`, remove the gateway authentication, or create a Cloudflare Tunnel without explicit approval. This local container is not a substitute for the still-missing live WhatsApp, email, Google Ads/Yandex, tenant isolation, or production recovery prerequisites listed in `COMPLETION_GOAL_AND_RELEASE_GATE.md`.

## Current limitation

The container image can be built locally, but the app must not be started until `.env.app` has a real, verified PostgreSQL target and Firebase server identity. Production startup intentionally fails closed without PostgreSQL. No live database, credentials, provider connections, or public exposure are created by this runbook.
