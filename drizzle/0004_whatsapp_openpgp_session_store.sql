CREATE TABLE IF NOT EXISTS whatsapp_session_store (
  id text PRIMARY KEY CHECK (id = 'primary'),
  encrypted_payload text NOT NULL,
  key_fingerprint text NOT NULL,
  format_version smallint NOT NULL DEFAULT 1 CHECK (format_version = 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE whatsapp_session_store IS
  'Single-row Baileys auth state encrypted with OpenPGP; plaintext session credentials and Signal keys are never stored.';
