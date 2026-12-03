ALTER TABLE treasury_accounts
  ADD COLUMN IF NOT EXISTS ledger_account_code text REFERENCES ledger_accounts(code);

-- Do not make a fresh, otherwise-empty database look finance-seeded: the
-- finance bootstrapper must still insert its full deterministic fixture set.
-- Existing finance databases already have other ledger accounts and need the
-- additional MVR cash account for the new treasury mapping.
INSERT INTO ledger_accounts (code, name, type, currency)
SELECT '1050', 'Local Bank Account (MVR)', 'Asset', 'MVR'
WHERE EXISTS (SELECT 1 FROM ledger_accounts WHERE code <> '1050')
  AND EXISTS (SELECT 1 FROM treasury_accounts WHERE id = 'tr-bml-mvr')
ON CONFLICT (code) DO NOTHING;

UPDATE treasury_accounts SET ledger_account_code = CASE id
  WHEN 'tr-bml-usd' THEN '1010'
  WHEN 'tr-hsbc-eur' THEN '1020'
  WHEN 'tr-card-gw' THEN '1030'
  WHEN 'tr-wallet-usdc' THEN '1040'
  WHEN 'tr-bml-mvr' THEN '1050'
  ELSE ledger_account_code
END
WHERE ledger_account_code IS NULL;

CREATE INDEX IF NOT EXISTS treasury_accounts_ledger_account_code_idx
  ON treasury_accounts (ledger_account_code);
