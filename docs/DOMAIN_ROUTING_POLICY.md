# Atoll Desk domain routing policy

## Authoritative tenant namespace

Partner and platform workspace identity is resolved only from verified `tenant_domains` records and authenticated tenant memberships. The platform-owned tenant namespace is `atolldesk.xyz`; the initial partner workspace is intended to be `reservationsandsales.atolldesk.xyz` after DNS/TLS and ownership verification.

## Separate marketing and resort microsites

`reservationsandsales.com` remains the agency marketing domain and may host resort microsite candidate URLs such as `{resort-slug}.reservationsandsales.com`. These microsite hosts do not establish tenant identity, grant partner access, or override the verified tenant-domain lookup.

## Release controls

- No wildcard tenant mapping is inferred from a hostname suffix.
- A tenant hostname is inactive until ownership challenge and TLS are verified.
- A custom domain is an alias only after explicit verification and tenant mapping.
- Resort microsite subdomains are not allocated or activated as partner workspace domains.
- DNS and Cloud Run domain mappings remain an external provisioning gate; this policy does not claim they exist.
