# Firebase Hosting setup

- Firebase project: `maldives-live-6424`
- Hosting site/target: `atoll-1c113` (`https://atoll-1c113.web.app`)
- Registered web app: `1:183385031114:web:162281b0103acfb696cf33`
- Hosting serves the Vite production build from `dist/` and rewrites browser routes to `index.html`.

## Important deployment gate

This repository is a full-stack Express application. Firebase Hosting configuration here serves the browser application only. The `/api/**` routes still require a separately deployed, secured backend (for example Cloud Run) and a Hosting rewrite to that verified service. At the time of initial setup, no Cloud Run service was found. A later read-only refresh (2026-12-01) confirmed existing Cloud Run services, including `atoll-desk`, but its latest template references a missing image while traffic remains on an older healthy revision. No backend rewrite, deployment, API enablement, billing change, or production release has been performed. Do not treat the app as production-ready until the backend, database, Firebase Auth authorized domains, and required secrets are configured and smoke-tested.

The Firebase web SDK values in `firebase-applet-config.json` are public client configuration retrieved from the registered Firebase web app; server credentials must never be placed there.
