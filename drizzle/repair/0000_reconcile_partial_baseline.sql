-- Reconcile the AI Studio Starter Tier database with the tracked 0000 baseline.
-- Read-only schema diff on the pre-migration production backup found exactly four
-- missing baseline tables; all columns, foreign keys and indexes on existing
-- baseline tables already matched drizzle/meta/0000_snapshot.json.
-- Safe to re-run: tables, constraints and indexes are guarded idempotently.

CREATE TABLE IF NOT EXISTS public.commercial_properties (
  id text PRIMARY KEY NOT NULL,
  name text NOT NULL,
  atoll text NOT NULL,
  kind text NOT NULL,
  star_rating double precision NOT NULL,
  transfer_type text NOT NULL,
  transfer_return_adult_usd double precision NOT NULL,
  transfer_return_child_usd double precision NOT NULL,
  green_tax_per_pax_night_usd double precision NOT NULL,
  default_commission_pct double precision NOT NULL,
  image_url text NOT NULL,
  image_alt text NOT NULL,
  supplier_name text NOT NULL,
  rooms_json text NOT NULL,
  created_at timestamp DEFAULT now() NOT NULL,
  updated_at timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.availability_records (
  id text PRIMARY KEY NOT NULL,
  property_id text NOT NULL,
  room_category_id text NOT NULL,
  date text NOT NULL,
  state text NOT NULL,
  source text NOT NULL,
  verified_at text NOT NULL,
  restriction_note text,
  min_stay_nights integer,
  updated_by_user_id integer,
  created_at timestamp DEFAULT now() NOT NULL,
  updated_at timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.commercial_enquiries (
  id text PRIMARY KEY NOT NULL,
  channel text NOT NULL,
  received_at text NOT NULL,
  guest_name text NOT NULL,
  guest_email text NOT NULL,
  guest_phone text NOT NULL,
  contact_hash text NOT NULL,
  contact_verified boolean DEFAULT false NOT NULL,
  property_id text NOT NULL,
  room_category_id text NOT NULL,
  check_in text NOT NULL,
  nights integer NOT NULL,
  adults integer NOT NULL,
  children integer NOT NULL,
  meal_plan text NOT NULL,
  assigned_to text NOT NULL,
  duplicate_flag boolean DEFAULT false NOT NULL,
  quote_status text NOT NULL,
  human_approved_to_send boolean DEFAULT false NOT NULL,
  approved_by text,
  approved_at text,
  block_reason text,
  quoted_total_usd double precision,
  supplier_cost_usd double precision,
  commission_usd double precision,
  quote_version_hash text,
  approved_quote_hash text,
  booking_confirmation_ref text,
  created_by_user_id integer,
  created_at timestamp DEFAULT now() NOT NULL,
  updated_at timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.rate_records (
  id text PRIMARY KEY NOT NULL,
  property_id text NOT NULL,
  room_category_id text NOT NULL,
  season_label text NOT NULL,
  valid_from text NOT NULL,
  valid_to text NOT NULL,
  rate_usd double precision,
  source_tier text NOT NULL,
  source_url text NOT NULL,
  collected_at text NOT NULL,
  tax_rule_version text NOT NULL,
  offer_note text,
  status text NOT NULL,
  block_reason text,
  created_by_user_id integer,
  created_at timestamp DEFAULT now() NOT NULL,
  updated_at timestamp DEFAULT now() NOT NULL
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'availability_records_property_id_commercial_properties_id_fk'
      AND conrelid = 'public.availability_records'::regclass
  ) THEN
    ALTER TABLE public.availability_records
      ADD CONSTRAINT availability_records_property_id_commercial_properties_id_fk
      FOREIGN KEY (property_id) REFERENCES public.commercial_properties(id)
      ON DELETE CASCADE ON UPDATE NO ACTION;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'availability_records_updated_by_user_id_users_id_fk'
      AND conrelid = 'public.availability_records'::regclass
  ) THEN
    ALTER TABLE public.availability_records
      ADD CONSTRAINT availability_records_updated_by_user_id_users_id_fk
      FOREIGN KEY (updated_by_user_id) REFERENCES public.users(id)
      ON DELETE SET NULL ON UPDATE NO ACTION;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'commercial_enquiries_property_id_commercial_properties_id_fk'
      AND conrelid = 'public.commercial_enquiries'::regclass
  ) THEN
    ALTER TABLE public.commercial_enquiries
      ADD CONSTRAINT commercial_enquiries_property_id_commercial_properties_id_fk
      FOREIGN KEY (property_id) REFERENCES public.commercial_properties(id)
      ON DELETE CASCADE ON UPDATE NO ACTION;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'commercial_enquiries_created_by_user_id_users_id_fk'
      AND conrelid = 'public.commercial_enquiries'::regclass
  ) THEN
    ALTER TABLE public.commercial_enquiries
      ADD CONSTRAINT commercial_enquiries_created_by_user_id_users_id_fk
      FOREIGN KEY (created_by_user_id) REFERENCES public.users(id)
      ON DELETE SET NULL ON UPDATE NO ACTION;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'rate_records_property_id_commercial_properties_id_fk'
      AND conrelid = 'public.rate_records'::regclass
  ) THEN
    ALTER TABLE public.rate_records
      ADD CONSTRAINT rate_records_property_id_commercial_properties_id_fk
      FOREIGN KEY (property_id) REFERENCES public.commercial_properties(id)
      ON DELETE CASCADE ON UPDATE NO ACTION;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'rate_records_created_by_user_id_users_id_fk'
      AND conrelid = 'public.rate_records'::regclass
  ) THEN
    ALTER TABLE public.rate_records
      ADD CONSTRAINT rate_records_created_by_user_id_users_id_fk
      FOREIGN KEY (created_by_user_id) REFERENCES public.users(id)
      ON DELETE SET NULL ON UPDATE NO ACTION;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS availability_prop_room_date_uniq
  ON public.availability_records USING btree (property_id, room_category_id, date);
CREATE INDEX IF NOT EXISTS commercial_enquiries_contact_hash_idx
  ON public.commercial_enquiries USING btree (contact_hash);
CREATE INDEX IF NOT EXISTS commercial_enquiries_prop_room_idx
  ON public.commercial_enquiries USING btree (property_id, room_category_id);
CREATE INDEX IF NOT EXISTS rate_records_prop_room_status_idx
  ON public.rate_records USING btree (property_id, room_category_id, status);
