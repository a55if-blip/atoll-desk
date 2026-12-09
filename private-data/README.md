# Private Atoll Desk data

Do not commit customer lead exports, WhatsApp archives, guest contacts, QR codes, or session credentials here. The lead-report API reads `lead_interception_report_0546ca1d.json` from this directory only when an operator has securely provisioned it on the server. The file is intentionally excluded from Git and from the remediation archive. Prefer importing normalized lead records into the authenticated PostgreSQL customer-intelligence tables; this file-based fallback is temporary.
