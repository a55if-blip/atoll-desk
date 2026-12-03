---
version: alpha
name: "Atoll Desk"
description: "A Maldives resort sales and operations control plane for verified supplier facts, human-supervised guest service, partner workspaces and auditable finance."
colors:
  primary: "#134e4a"
  background: "#f8fafc"
  surface: "#ffffff"
  ocean: "#071c25"
  lagoon: "#0b3038"
  journeyDestination: "#7dd3c7"
  journeyEnquiry: "#60a5fa"
  journeyApproval: "#fbbf72"
  gridline: "rgba(180,230,220,.25)"
typography:
  display:
    fontFamily: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif'
  sans:
    fontFamily: '"DM Sans", ui-sans-serif, system-ui, sans-serif'
  mono:
    fontFamily: '"IBM Plex Mono", ui-monospace, SFMono-Regular, monospace'
rounded:
  DEFAULT: "0.5rem"
  sm: "0.375rem"
  md: "0.5rem"
  lg: "0.75rem"
  xl: "1rem"
spacing:
  page-max: "90rem"
  page-gutter: "1.5rem"
  section-gap: "2rem"
components:
  button: {}
  card: {}
  table: {}
  field: {}
  status: {}
---
# Atoll Desk Design System

## Overview

### Creative North Star
A Maldives operations chart table: the calm precision of a seaplane dispatch desk, with the atoll's deep-water teal as its navigational ink. This is an operations product, not a resort booking brochure. It must remain dependable during a live guest enquiry and legible when an operator checks a booking or ledger entry on a phone.

### Product context and register
- Audience: platform administrators and Reservations & Sales operators managing resort enquiries, verified rates, WhatsApp leads, partner workspaces, advertising governance and auditable booking finance.
- Target market: Maldives resort sales and partner operations, based on the product requirements and repository contracts.
- Locale: English UI initially; operational timestamps use Maldives local time where applicable.
- Usage: frequent desktop control-plane use and mobile/iPhone lead triage.
- Register: authenticated operational product; public property microsites may use a separate editorial register while sharing brand tokens.
- Signature: a fine teal tide-line denotes verified progress, source freshness and controlled handoffs; never imply unverified data is live.
- Restraint: keep booking status, permissions and financial controls quiet and explicit. No decorative motion in high-risk flows.
- Anti-references: generic booking widgets, neon crypto dashboards, excessive glassmorphism, or green success states used to disguise missing integrations.
- Token ownership: existing src/index.css Tailwind v4 theme and base layer remain canonical. This file mirrors accepted font and color values. Mapping: DESIGN.md to src/index.css to Tailwind utilities and shared components.

## Colors
Cool slate and white preserve legibility. Deep teal is reserved for primary actions and navigation; brighter teal marks verified progress and focus. Amber means incomplete or awaiting review; red means blocked or unsafe. Status is always written in text as well as color. Candidate/sample data keeps a persistent amber notice.

The public storytelling surface uses a dark ocean register (`#071c25`, `#0b3038`) with lagoon teal (`#5eead4`). The interactive journey instrument uses three semantic station accents: destination (`#7dd3c7`), enquiry (`#60a5fa`) and human approval (`#fbbf72`). These colors identify stages only; they do not indicate live connection or success. The hero gridline uses `rgba(180,230,220,.25)` as a low-contrast decorative line.

## Typography
Plus Jakarta Sans carries short display headings; DM Sans is the reading and control face; IBM Plex Mono is reserved for IDs, timestamps, financial values and technical references. Use tabular numerals. Keep body copy around 14–16px; dense tables may use 12–13px but remain zoomable. Use system sans and monospace fallbacks.

## Layout
Use a 16rem desktop navigation rail, sticky 4rem top bar and centered main content up to 90rem. Canvas is slate-50 with white panels, 1px slate borders and 1.5rem desktop gutters. On narrow screens navigation becomes an overlay drawer and tables scroll inside their own region. Forms retain natural document scrolling; a table must never impose fixed height or hidden overflow on its parent. Spacing follows the existing Tailwind 4px utility rhythm.

## Elevation & Depth
Hierarchy is primarily tonal and typographic. White panels use a fine slate border; reserve shadows for transient overlays and sign-in. Avoid blur and glass effects on data surfaces. Sticky navigation stays opaque.

## Shapes
Controls and cards use restrained 6–12px radii. Avoid pill-shaped controls except compact status chips. Tables use hairline row dividers. Focus rings are visible and teal. Global scrollbars use a visible slate thumb on a pale slate track, with a stronger hover state; forced-colors defers to the system.

## Components
### Foundational visual states
Interactive elements have default, hover, focus-visible, pressed, disabled and busy states. Busy controls retain dimensions. Status uses icon/label plus semantic color. Loading uses a stable inline indicator with a retry path.

### Buttons and actions
Primary solid teal is for the main safe action. Outline is secondary; ghost is tertiary. Warning is for recoverable review; danger is for irreversible or security-sensitive actions. Labels name the outcome.

### Navigation and data display
Use Lucide icons with consistent 16–20px stroke and text labels. Navigation is grouped by operational responsibility. Tables use semantic HTML, visible headers, deliberate horizontal overflow on mobile and clear empty/error states. Important IDs and amounts use IBM Plex Mono.

### Forms and overlays
Labels remain visible. Validation is inline, preserves non-sensitive input and focuses the first invalid field. Native dialogs are not used. Destructive actions use an app-owned confirmation surface. Toasts acknowledge success but never replace persistent error or audit details. Secret fields are masked by default.

### Motion
Motion is restrained: 150–250ms for feedback, no motion required for core workflows, and prefers-reduced-motion is respected. Loading and success states do not shift control geometry.

### Content and data visualization
Use direct operational language. Distinguish connected, configured, verified, live and ready; they are not synonyms. Never present seeded data, unverified rates, estimated spend or unverified booking values as confirmed facts. Include source and timestamp labels for external facts.

## Do's and Don'ts
- Do keep partner access isolated and explain why a blocked action is unavailable.
- Do show source, timestamp and verification state for live operational data.
- Don't mark an integration passed because an environment variable exists; require an authenticated provider check.
- Don't imply a policy cap is a hard technical spend stop until enforced and tested.
