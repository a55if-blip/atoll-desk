# TimelinesAI → Atoll Desk inbound webhook setup

## Verified workspace facts
- Connected WhatsApp number: `+9609633388`
- TimelinesAI account ID: `9609633388@s.whatsapp.net`
- Connected account status: active
- MSRA enquiries group: `MSRA Enquiries`
- TimelinesAI chat ID: `63944051`
- Group JID: `120363411614857194@g.us`
- Target tenant: `tenant-reservationsandsales`
- Existing TimelinesAI webhook subscriptions at inspection: none

## Local receiver implemented
`POST /api/webhooks/timelinesai/:secret`

The receiver:
- Accepts only `message:received:new`.
- Requires an exact match for both the configured MSRA group chat ID and connected WhatsApp account ID; missing account IDs are rejected.
- Ignores ordinary outbound echoes (`from_me=true`); the MSRA group’s structured operator-posted lead batches are accepted only when the strict parser extracts structured lead rows.
- Requires a high-entropy path secret (minimum 32 characters) because TimelinesAI webhook delivery does not currently include a verifiable signature header. Provider documentation describes a 5-second timeout and up to three delivery retries, so the database idempotency key is mandatory from the first event.
- Uses provider `message_uid` as an idempotency key and rejects text payloads over 100 KB.
- Stores only a keyed HMAC payload digest, provider metadata, masked phone/email hints and tenant-scoped lead records. Raw webhook text and raw contact details are not persisted.
- Accepts provider timestamps in ISO-8601, Unix-seconds or Unix-milliseconds form, and records both provider message time and server webhook-received time.
- Parses numbered compact group lines (resort, guest, country, phone, email, date range, villa and occupancy).
- Validates E.164 phone numbers against the stated country using libphonenumber metadata; a mismatch keeps the lead unqualified and records a verification follow-up.
- Does not ask for a meal plan when children are present in the parsed enquiry.
- Never sends a WhatsApp reply. Outbound messaging remains a separate human-approved workflow.

## Required runtime configuration
Provision through the secret manager, not source control or chat:
- `TIMELINESAI_WEBHOOK_SECRET`: random 32+ character secret.
- `CONTACT_HASH_SECRET`: random 32+ character HMAC key.
- `LEAD_CONTACT_ENCRYPTION_KEYRING`: JSON map of key IDs to base64-encoded 32-byte AES keys.
- `LEAD_CONTACT_ENCRYPTION_ACTIVE_KEY_ID`: key ID used for new lead contacts; retain old key IDs for decryption during rotation.

Non-secret identifiers:
- `TIMELINESAI_MSRA_CHAT_ID=63944051`
- `TIMELINESAI_MSRA_WHATSAPP_ACCOUNT_ID=9609633388@s.whatsapp.net`
- `TIMELINESAI_MSRA_TENANT_ID=tenant-reservationsandsales`

## Activation sequence (not yet performed)
1. Approve a production/staging HTTPS host and deploy the receiver to that host.
2. Configure the required secrets and identifiers in that runtime.
3. Confirm health and a synthetic authenticated webhook test on staging.
4. Register exactly one TimelinesAI webhook:
   - Event: `message:received:new`
   - URL: `https://<approved-host>/api/webhooks/timelinesai/<secret>`
   - Enabled: true
5. Send a controlled test message to the MSRA group and confirm:
   - One tenant-scoped lead is created.
   - Re-delivery of the same message UID creates no duplicate.
   - Provider timestamp and server-received timestamp are both recorded.
   - The event is ignored if chat ID, account ID or sender direction does not match.
   - No outbound message is sent.
6. Check TimelinesAI webhook delivery status and Atoll Desk audit events.

## Current state
The WhatsApp account and group were verified through read-only connector calls. No webhook subscription was created because there is no approved public HTTPS endpoint, and the user has not authorized DNS changes, a tunnel or deployment. Do not create the subscription until the endpoint is live and the user approves activation.

## Verified workspace binding (read-only check, 2026-12-01)
- MSRA Enquiries chat ID: `63944051`.
- Connected WhatsApp number: `+9609633388`.
- TimelinesAI account WID: `9609633388@s.whatsapp.net` (workspace reports active).
- Partner tenant: `tenant-reservationsandsales`.
- The connected TimelinesAI workspace currently has **zero webhook subscriptions**. The receiver code is ready, but it is not receiving live events until a public HTTPS endpoint is approved and the `message:received:new` webhook is registered with the secret path URL.
- The `.env.app` file is mode `0600`; production-grade HMAC/AES key material is not generated automatically because it needs a secure backup and rotation plan before first encrypted lead storage.
