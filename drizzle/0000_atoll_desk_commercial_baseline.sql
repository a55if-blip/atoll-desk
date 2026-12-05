CREATE TABLE IF NOT EXISTS "audit_events" (
	"id" text PRIMARY KEY NOT NULL,
	"event_timestamp" text NOT NULL,
	"actor" text NOT NULL,
	"domain" text NOT NULL,
	"action" text NOT NULL,
	"detail" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "availability_records" (
	"id" text PRIMARY KEY NOT NULL,
	"property_id" text NOT NULL,
	"room_category_id" text NOT NULL,
	"date" text NOT NULL,
	"state" text NOT NULL,
	"source" text NOT NULL,
	"verified_at" text NOT NULL,
	"restriction_note" text,
	"min_stay_nights" integer,
	"updated_by_user_id" integer,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "bank_feed_lines" (
	"id" text PRIMARY KEY NOT NULL,
	"line_date" text NOT NULL,
	"account_id" text NOT NULL,
	"counterparty" text NOT NULL,
	"reference" text NOT NULL,
	"amount_usd" double precision NOT NULL,
	"direction" text NOT NULL,
	"matched_journal_id" text,
	"status" text NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "booking_finance_links" (
	"booking_ref" text PRIMARY KEY NOT NULL,
	"enquiry_id" text NOT NULL,
	"guest_name" text NOT NULL,
	"property_id" text NOT NULL,
	"property_name" text NOT NULL,
	"supplier_name" text NOT NULL,
	"check_in" text NOT NULL,
	"nights" integer NOT NULL,
	"guest_invoice_usd" double precision NOT NULL,
	"guest_paid_usd" double precision DEFAULT 0 NOT NULL,
	"ar_status" text NOT NULL,
	"supplier_payable_usd" double precision NOT NULL,
	"supplier_paid_usd" double precision DEFAULT 0 NOT NULL,
	"ap_status" text NOT NULL,
	"commission_usd" double precision NOT NULL,
	"due_date" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "chat_messages" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"session_id" text NOT NULL,
	"role" text NOT NULL,
	"model_used" text NOT NULL,
	"content" text NOT NULL,
	"grounding_sources_json" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ci_ai_extractions" (
	"id" serial PRIMARY KEY NOT NULL,
	"customer_id" text NOT NULL,
	"chat_id" text NOT NULL,
	"provider_message_id" text NOT NULL,
	"resort_name" text NOT NULL,
	"resort_provenance" text NOT NULL,
	"check_in" text NOT NULL,
	"check_out" text NOT NULL,
	"guests_summary" text NOT NULL,
	"villa_category" text NOT NULL,
	"meal_plan" text NOT NULL,
	"transfers" text NOT NULL,
	"budget_usd" double precision,
	"missing_fields_json" text NOT NULL,
	"confidence_pct" integer DEFAULT 85 NOT NULL,
	"source_excerpt" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "ci_ai_extractions_provider_message_id_unique" UNIQUE("provider_message_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ci_approval_records" (
	"id" text PRIMARY KEY NOT NULL,
	"customer_id" text,
	"chat_id" text,
	"contact_hash" text NOT NULL,
	"masked_ref" text NOT NULL,
	"thread_label" text NOT NULL,
	"property_name" text NOT NULL,
	"draft_text" text NOT NULL,
	"luxury_usd_total" double precision,
	"rate_gate_status" text NOT NULL,
	"availability_gate_status" text NOT NULL,
	"human_approved_to_send" boolean DEFAULT false NOT NULL,
	"approved_by" text,
	"approved_at" text,
	"delivery_status" text NOT NULL,
	"raw_contact_persisted" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ci_customers" (
	"id" text PRIMARY KEY NOT NULL,
	"display_label" text NOT NULL,
	"masked_whatsapp" text NOT NULL,
	"contact_hash" text NOT NULL,
	"masked_email" text NOT NULL,
	"email_provenance" text NOT NULL,
	"country" text NOT NULL,
	"country_provenance" text NOT NULL,
	"assigned_agent" text NOT NULL,
	"customer_status" text NOT NULL,
	"duplicate_review_flag" boolean DEFAULT false NOT NULL,
	"duplicate_note" text,
	"authorized_chat" boolean DEFAULT false NOT NULL,
	"authorized_by" text,
	"capture_paused" boolean DEFAULT false NOT NULL,
	"preferences_note" text NOT NULL,
	"next_follow_up" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "ci_customers_contact_hash_unique" UNIQUE("contact_hash")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ci_rollout_checklist" (
	"id" text PRIMARY KEY NOT NULL,
	"stage_number" integer NOT NULL,
	"phase_label" text NOT NULL,
	"title" text NOT NULL,
	"status" text NOT NULL,
	"owner_bot" text NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ci_whatsapp_chats" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"customer_id" text NOT NULL,
	"provider_chat_id" text NOT NULL,
	"thread_title" text NOT NULL,
	"masked_ref" text NOT NULL,
	"authorized_for_intake" boolean DEFAULT false NOT NULL,
	"authorized_by" text,
	"history_window" text NOT NULL,
	"message_count" integer DEFAULT 0 NOT NULL,
	"waiting_on_us" boolean DEFAULT false NOT NULL,
	"last_message_preview" text NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "ci_whatsapp_chats_provider_chat_id_unique" UNIQUE("provider_chat_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "commercial_enquiries" (
	"id" text PRIMARY KEY NOT NULL,
	"channel" text NOT NULL,
	"received_at" text NOT NULL,
	"guest_name" text NOT NULL,
	"guest_email" text NOT NULL,
	"guest_phone" text NOT NULL,
	"contact_hash" text NOT NULL,
	"contact_verified" boolean DEFAULT false NOT NULL,
	"property_id" text NOT NULL,
	"room_category_id" text NOT NULL,
	"check_in" text NOT NULL,
	"nights" integer NOT NULL,
	"adults" integer NOT NULL,
	"children" integer NOT NULL,
	"meal_plan" text NOT NULL,
	"assigned_to" text NOT NULL,
	"duplicate_flag" boolean DEFAULT false NOT NULL,
	"quote_status" text NOT NULL,
	"human_approved_to_send" boolean DEFAULT false NOT NULL,
	"approved_by" text,
	"approved_at" text,
	"block_reason" text,
	"quoted_total_usd" double precision,
	"supplier_cost_usd" double precision,
	"commission_usd" double precision,
	"quote_version_hash" text,
	"approved_quote_hash" text,
	"booking_confirmation_ref" text,
	"created_by_user_id" integer,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "commercial_properties" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"atoll" text NOT NULL,
	"kind" text NOT NULL,
	"star_rating" double precision NOT NULL,
	"transfer_type" text NOT NULL,
	"transfer_return_adult_usd" double precision NOT NULL,
	"transfer_return_child_usd" double precision NOT NULL,
	"green_tax_per_pax_night_usd" double precision NOT NULL,
	"default_commission_pct" double precision NOT NULL,
	"image_url" text NOT NULL,
	"image_alt" text NOT NULL,
	"supplier_name" text NOT NULL,
	"rooms_json" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "journal_entries" (
	"id" text PRIMARY KEY NOT NULL,
	"entry_date" text NOT NULL,
	"reference" text NOT NULL,
	"memo" text NOT NULL,
	"posted_by" text NOT NULL,
	"approved_by" text NOT NULL,
	"booking_ref" text,
	"is_reversal" boolean DEFAULT false NOT NULL,
	"reverses_entry_id" text,
	"reversed_by_entry_id" text,
	"created_by_user_id" integer,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "journal_lines" (
	"id" serial PRIMARY KEY NOT NULL,
	"journal_id" text NOT NULL,
	"account_code" text NOT NULL,
	"description" text NOT NULL,
	"debit_usd" double precision DEFAULT 0 NOT NULL,
	"credit_usd" double precision DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ledger_accounts" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"currency" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "property_media" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer,
	"property_key" text NOT NULL,
	"property_name" text NOT NULL,
	"category" text NOT NULL,
	"title" text NOT NULL,
	"caption" text,
	"image_url" text NOT NULL,
	"source" text NOT NULL,
	"is_hero" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "property_videos" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer,
	"property_key" text NOT NULL,
	"property_name" text NOT NULL,
	"prompt" text NOT NULL,
	"aspect_ratio" text NOT NULL,
	"duration" text NOT NULL,
	"source_image_title" text,
	"video_url" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "rate_records" (
	"id" text PRIMARY KEY NOT NULL,
	"property_id" text NOT NULL,
	"room_category_id" text NOT NULL,
	"season_label" text NOT NULL,
	"valid_from" text NOT NULL,
	"valid_to" text NOT NULL,
	"rate_usd" double precision,
	"source_tier" text NOT NULL,
	"source_url" text NOT NULL,
	"collected_at" text NOT NULL,
	"tax_rule_version" text NOT NULL,
	"offer_note" text,
	"status" text NOT NULL,
	"block_reason" text,
	"created_by_user_id" integer,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "refund_cases" (
	"id" text PRIMARY KEY NOT NULL,
	"booking_ref" text NOT NULL,
	"guest_name" text NOT NULL,
	"property_name" text NOT NULL,
	"original_payment_usd" double precision NOT NULL,
	"refundable_amount_usd" double precision NOT NULL,
	"commission_adjustment_usd" double precision NOT NULL,
	"cancellation_term" text NOT NULL,
	"supplier_refund_confirmed" boolean DEFAULT false NOT NULL,
	"human_approved" boolean DEFAULT false NOT NULL,
	"approved_by" text,
	"executed" boolean DEFAULT false NOT NULL,
	"executed_at" text,
	"reconciled" boolean DEFAULT false NOT NULL,
	"idempotency_key" text NOT NULL,
	"channel" text NOT NULL,
	"current_step" integer NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "refund_cases_idempotency_key_unique" UNIQUE("idempotency_key")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "treasury_accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"channel" text NOT NULL,
	"institution" text NOT NULL,
	"currency" text NOT NULL,
	"native_balance" double precision NOT NULL,
	"fx_rate_to_usd" double precision NOT NULL,
	"custody_control" text NOT NULL,
	"human_signoff_required" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"uid" text NOT NULL,
	"email" text NOT NULL,
	"display_name" text,
	"photo_url" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "users_uid_unique" UNIQUE("uid")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "whatsapp_accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"account_label" text NOT NULL,
	"masked_number" text NOT NULL,
	"connection_mode" text NOT NULL,
	"status" text NOT NULL,
	"history_scope" text NOT NULL,
	"capture_funded" boolean DEFAULT false NOT NULL,
	"capture_paused" boolean DEFAULT false NOT NULL,
	"webhook_events_json" text NOT NULL,
	"last_checked_at" text NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'availability_records_property_id_commercial_properties_id_fk' AND conrelid = 'public.availability_records'::regclass) THEN ALTER TABLE "availability_records" ADD CONSTRAINT "availability_records_property_id_commercial_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "public"."commercial_properties"("id") ON DELETE cascade ON UPDATE no action; END IF; END $$;--> statement-breakpoint
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'availability_records_updated_by_user_id_users_id_fk' AND conrelid = 'public.availability_records'::regclass) THEN ALTER TABLE "availability_records" ADD CONSTRAINT "availability_records_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action; END IF; END $$;--> statement-breakpoint
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bank_feed_lines_account_id_treasury_accounts_id_fk' AND conrelid = 'public.bank_feed_lines'::regclass) THEN ALTER TABLE "bank_feed_lines" ADD CONSTRAINT "bank_feed_lines_account_id_treasury_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."treasury_accounts"("id") ON DELETE no action ON UPDATE no action; END IF; END $$;--> statement-breakpoint
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bank_feed_lines_matched_journal_id_journal_entries_id_fk' AND conrelid = 'public.bank_feed_lines'::regclass) THEN ALTER TABLE "bank_feed_lines" ADD CONSTRAINT "bank_feed_lines_matched_journal_id_journal_entries_id_fk" FOREIGN KEY ("matched_journal_id") REFERENCES "public"."journal_entries"("id") ON DELETE set null ON UPDATE no action; END IF; END $$;--> statement-breakpoint
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chat_messages_user_id_users_id_fk' AND conrelid = 'public.chat_messages'::regclass) THEN ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action; END IF; END $$;--> statement-breakpoint
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ci_ai_extractions_customer_id_ci_customers_id_fk' AND conrelid = 'public.ci_ai_extractions'::regclass) THEN ALTER TABLE "ci_ai_extractions" ADD CONSTRAINT "ci_ai_extractions_customer_id_ci_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."ci_customers"("id") ON DELETE cascade ON UPDATE no action; END IF; END $$;--> statement-breakpoint
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ci_ai_extractions_chat_id_ci_whatsapp_chats_id_fk' AND conrelid = 'public.ci_ai_extractions'::regclass) THEN ALTER TABLE "ci_ai_extractions" ADD CONSTRAINT "ci_ai_extractions_chat_id_ci_whatsapp_chats_id_fk" FOREIGN KEY ("chat_id") REFERENCES "public"."ci_whatsapp_chats"("id") ON DELETE cascade ON UPDATE no action; END IF; END $$;--> statement-breakpoint
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ci_approval_records_customer_id_ci_customers_id_fk' AND conrelid = 'public.ci_approval_records'::regclass) THEN ALTER TABLE "ci_approval_records" ADD CONSTRAINT "ci_approval_records_customer_id_ci_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."ci_customers"("id") ON DELETE set null ON UPDATE no action; END IF; END $$;--> statement-breakpoint
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ci_approval_records_chat_id_ci_whatsapp_chats_id_fk' AND conrelid = 'public.ci_approval_records'::regclass) THEN ALTER TABLE "ci_approval_records" ADD CONSTRAINT "ci_approval_records_chat_id_ci_whatsapp_chats_id_fk" FOREIGN KEY ("chat_id") REFERENCES "public"."ci_whatsapp_chats"("id") ON DELETE set null ON UPDATE no action; END IF; END $$;--> statement-breakpoint
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ci_whatsapp_chats_account_id_whatsapp_accounts_id_fk' AND conrelid = 'public.ci_whatsapp_chats'::regclass) THEN ALTER TABLE "ci_whatsapp_chats" ADD CONSTRAINT "ci_whatsapp_chats_account_id_whatsapp_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."whatsapp_accounts"("id") ON DELETE cascade ON UPDATE no action; END IF; END $$;--> statement-breakpoint
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ci_whatsapp_chats_customer_id_ci_customers_id_fk' AND conrelid = 'public.ci_whatsapp_chats'::regclass) THEN ALTER TABLE "ci_whatsapp_chats" ADD CONSTRAINT "ci_whatsapp_chats_customer_id_ci_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."ci_customers"("id") ON DELETE cascade ON UPDATE no action; END IF; END $$;--> statement-breakpoint
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'commercial_enquiries_property_id_commercial_properties_id_fk' AND conrelid = 'public.commercial_enquiries'::regclass) THEN ALTER TABLE "commercial_enquiries" ADD CONSTRAINT "commercial_enquiries_property_id_commercial_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "public"."commercial_properties"("id") ON DELETE cascade ON UPDATE no action; END IF; END $$;--> statement-breakpoint
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'commercial_enquiries_created_by_user_id_users_id_fk' AND conrelid = 'public.commercial_enquiries'::regclass) THEN ALTER TABLE "commercial_enquiries" ADD CONSTRAINT "commercial_enquiries_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action; END IF; END $$;--> statement-breakpoint
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'journal_entries_created_by_user_id_users_id_fk' AND conrelid = 'public.journal_entries'::regclass) THEN ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action; END IF; END $$;--> statement-breakpoint
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'journal_lines_journal_id_journal_entries_id_fk' AND conrelid = 'public.journal_lines'::regclass) THEN ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_journal_id_journal_entries_id_fk" FOREIGN KEY ("journal_id") REFERENCES "public"."journal_entries"("id") ON DELETE cascade ON UPDATE no action; END IF; END $$;--> statement-breakpoint
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'journal_lines_account_code_ledger_accounts_code_fk' AND conrelid = 'public.journal_lines'::regclass) THEN ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_account_code_ledger_accounts_code_fk" FOREIGN KEY ("account_code") REFERENCES "public"."ledger_accounts"("code") ON DELETE no action ON UPDATE no action; END IF; END $$;--> statement-breakpoint
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'property_media_user_id_users_id_fk' AND conrelid = 'public.property_media'::regclass) THEN ALTER TABLE "property_media" ADD CONSTRAINT "property_media_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action; END IF; END $$;--> statement-breakpoint
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'property_videos_user_id_users_id_fk' AND conrelid = 'public.property_videos'::regclass) THEN ALTER TABLE "property_videos" ADD CONSTRAINT "property_videos_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action; END IF; END $$;--> statement-breakpoint
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rate_records_property_id_commercial_properties_id_fk' AND conrelid = 'public.rate_records'::regclass) THEN ALTER TABLE "rate_records" ADD CONSTRAINT "rate_records_property_id_commercial_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "public"."commercial_properties"("id") ON DELETE cascade ON UPDATE no action; END IF; END $$;--> statement-breakpoint
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rate_records_created_by_user_id_users_id_fk' AND conrelid = 'public.rate_records'::regclass) THEN ALTER TABLE "rate_records" ADD CONSTRAINT "rate_records_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action; END IF; END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "availability_prop_room_date_uniq" ON "availability_records" USING btree ("property_id","room_category_id","date");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "commercial_enquiries_contact_hash_idx" ON "commercial_enquiries" USING btree ("contact_hash");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "commercial_enquiries_prop_room_idx" ON "commercial_enquiries" USING btree ("property_id","room_category_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "rate_records_prop_room_status_idx" ON "rate_records" USING btree ("property_id","room_category_id","status");