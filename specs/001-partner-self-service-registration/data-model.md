# Data Model: Partner Self-Service Registration

## Partner tenant

| Field | Type | Rule |
|---|---|---|
| id | text UUID | Immutable primary key |
| slug | text | Unique; lowercase DNS label; 3–50 characters; not reserved |
| display_name | text | Required; 2–120 characters |
| tenant_type | text | `partner` |
| status | text | `pending_setup` on self-registration; never active from this path |
| registered_by_uid | text nullable | Firebase UID of first registrant; unique when non-null |
| created_at / updated_at | timestamptz | Server-generated |

## Primary workspace domain

| Field | Type | Rule |
|---|---|---|
| id | text UUID | Immutable primary key |
| tenant_id | text FK | References partner tenant |
| hostname | text | Unique, server-derived `<slug>.<base-domain>` |
| domain_type | text | `partner_subdomain` |
| is_primary | boolean | `true` |
| verified_at | timestamptz nullable | `null` until platform-controlled DNS verification |

## First administrator membership

| Field | Type | Rule |
|---|---|---|
| id | text UUID | Immutable primary key |
| tenant_id | text FK | New tenant |
| email | text | Taken from verified Firebase token, normalized lowercase |
| user_id | integer FK | Server-resolved local user id |
| role | text | `partner_admin` |
| status | text | `active` membership identity link; tenant/domain gate still blocks access |

## Partner contact

| Field | Type | Rule |
|---|---|---|
| id | text UUID | Immutable primary key |
| tenant_id | text FK | New tenant |
| channel | text | `whatsapp` |
| identifier | text | Valid E.164 number supplied by partner; uniqueness constraint prevents reuse |
| is_primary | boolean | `true` |
| verified_at | timestamptz nullable | `null` until a separate contact verification flow exists |

## Audit event

- `partner.self_registered`: actor is verified Firebase email; target is tenant; details include slug, generated hostname and contact channel, not tokens or secrets.
- `partner.registration_profile_updated`: actor and target remain the same registered tenant; details record changed field names and non-secret values.
- All records are written in the same transaction as the corresponding change.

## Lifecycle

`pending_setup` → platform review → domain/provider/commercial readiness → platform-controlled activation. This feature implements only `pending_setup` and partner-owned profile updates. It does not implement the activation transition.
