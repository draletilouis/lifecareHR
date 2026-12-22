CREATE TABLE "deal_targets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid DEFAULT nullif(current_setting('app.tenant_id', true), '')::uuid NOT NULL,
	"owner" uuid NOT NULL,
	"owner_name" text NOT NULL,
	"month" text NOT NULL,
	"amount" bigint DEFAULT 0 NOT NULL,
	"actor" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deal_targets_tenant_id_owner_month_unique" UNIQUE("tenant_id","owner","month")
);
--> statement-breakpoint
CREATE TABLE "deals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid DEFAULT nullif(current_setting('app.tenant_id', true), '')::uuid NOT NULL,
	"no" text NOT NULL,
	"title" text NOT NULL,
	"customer_id" uuid NOT NULL,
	"customer" text NOT NULL,
	"kind" text NOT NULL,
	"stage" text NOT NULL,
	"status" text DEFAULT 'Open' NOT NULL,
	"owner" uuid NOT NULL,
	"owner_name" text NOT NULL,
	"value" bigint DEFAULT 0 NOT NULL,
	"probability" integer NOT NULL,
	"close_on" date NOT NULL,
	"tender" jsonb,
	"activities" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"costs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"sale_id" uuid,
	"closed_on" text DEFAULT '' NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deals_tenant_id_no_unique" UNIQUE("tenant_id","no")
);
--> statement-breakpoint
CREATE TABLE "document_signatures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid DEFAULT nullif(current_setting('app.tenant_id', true), '')::uuid NOT NULL,
	"source" text NOT NULL,
	"record_id" uuid NOT NULL,
	"no" text NOT NULL,
	"version" integer NOT NULL,
	"hash" text NOT NULL,
	"snapshot" jsonb NOT NULL,
	"signer" uuid NOT NULL,
	"signer_name" text NOT NULL,
	"title" text NOT NULL,
	"stamp" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"code" text NOT NULL,
	"signed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked" text DEFAULT '' NOT NULL,
	"revoked_by" text DEFAULT '' NOT NULL,
	CONSTRAINT "document_signatures_tenant_id_code_unique" UNIQUE("tenant_id","code")
);
--> statement-breakpoint
CREATE TABLE "menu_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid DEFAULT nullif(current_setting('app.tenant_id', true), '')::uuid NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"station" text NOT NULL,
	"kind" text NOT NULL,
	"ref_id" uuid NOT NULL,
	"price" bigint DEFAULT 0 NOT NULL,
	"blocked" boolean DEFAULT false NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "menu_items_tenant_id_ref_id_unique" UNIQUE("tenant_id","ref_id")
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid DEFAULT nullif(current_setting('app.tenant_id', true), '')::uuid NOT NULL,
	"recipient" text NOT NULL,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"link_id" uuid,
	"status" text DEFAULT 'Queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_at" timestamp with time zone DEFAULT now() NOT NULL,
	"error" text DEFAULT '' NOT NULL,
	"sent_at" timestamp with time zone,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "public_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid DEFAULT nullif(current_setting('app.tenant_id', true), '')::uuid NOT NULL,
	"token_hash" text NOT NULL,
	"source" text NOT NULL,
	"record_id" uuid NOT NULL,
	"no" text NOT NULL,
	"hash" text NOT NULL,
	"snapshot" jsonb NOT NULL,
	"expires_on" date NOT NULL,
	"views" integer DEFAULT 0 NOT NULL,
	"last_viewed" timestamp with time zone,
	"created_by" text NOT NULL,
	"revoked" text DEFAULT '' NOT NULL,
	"revoked_by" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "public_links_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "report_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid DEFAULT nullif(current_setting('app.tenant_id', true), '')::uuid NOT NULL,
	"schedule_id" uuid NOT NULL,
	"report" text NOT NULL,
	"name" text NOT NULL,
	"day" date NOT NULL,
	"recipients" uuid[] NOT NULL,
	"content" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "report_runs_tenant_id_schedule_id_day_unique" UNIQUE("tenant_id","schedule_id","day")
);
--> statement-breakpoint
CREATE TABLE "report_schedules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid DEFAULT nullif(current_setting('app.tenant_id', true), '')::uuid NOT NULL,
	"report" text NOT NULL,
	"name" text NOT NULL,
	"frequency" text NOT NULL,
	"start_on" date NOT NULL,
	"next_on" date NOT NULL,
	"status" text DEFAULT 'Active' NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"owner" uuid NOT NULL,
	"owner_name" text NOT NULL,
	"recipients" uuid[] NOT NULL,
	"email" boolean DEFAULT false NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "restaurant_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid DEFAULT nullif(current_setting('app.tenant_id', true), '')::uuid NOT NULL,
	"no" text NOT NULL,
	"kind" text NOT NULL,
	"label" text NOT NULL,
	"location" text NOT NULL,
	"status" text DEFAULT 'Open' NOT NULL,
	"customer_id" uuid,
	"customer" text DEFAULT '' NOT NULL,
	"due_on" text DEFAULT '' NOT NULL,
	"lines" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"sale_id" uuid,
	"waiter" text NOT NULL,
	"closed_by" text DEFAULT '' NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "restaurant_checks_tenant_id_no_unique" UNIQUE("tenant_id","no")
);
--> statement-breakpoint
CREATE TABLE "signers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid DEFAULT nullif(current_setting('app.tenant_id', true), '')::uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"title" text NOT NULL,
	"stamp" text DEFAULT '' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "signers_tenant_id_user_id_unique" UNIQUE("tenant_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "module_settings" ALTER COLUMN "enabled" SET DEFAULT '{"people","contracts","inventory","transfers","supplies","purchases","sales","services","deals","restaurant","signatures","finance","tax","payroll","attendance","leave","roster","expenses","deposits","cashbook","cashflow","reports","communications","tasks"}';--> statement-breakpoint
ALTER TABLE "module_settings" ADD COLUMN "comm_config" jsonb;--> statement-breakpoint
ALTER TABLE "deal_targets" ADD CONSTRAINT "deal_targets_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deals" ADD CONSTRAINT "deals_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deals" ADD CONSTRAINT "deals_customer_id_sales_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."sales_customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deals" ADD CONSTRAINT "deals_sale_id_sales_documents_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales_documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_signatures" ADD CONSTRAINT "document_signatures_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_link_id_public_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."public_links"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_links" ADD CONSTRAINT "public_links_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_runs" ADD CONSTRAINT "report_runs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_runs" ADD CONSTRAINT "report_runs_schedule_id_report_schedules_id_fk" FOREIGN KEY ("schedule_id") REFERENCES "public"."report_schedules"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_schedules" ADD CONSTRAINT "report_schedules_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "restaurant_checks" ADD CONSTRAINT "restaurant_checks_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "restaurant_checks" ADD CONSTRAINT "restaurant_checks_customer_id_sales_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."sales_customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "restaurant_checks" ADD CONSTRAINT "restaurant_checks_sale_id_sales_documents_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales_documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signers" ADD CONSTRAINT "signers_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "deal_owner" ON "deals" USING btree ("tenant_id","owner","status");--> statement-breakpoint
CREATE INDEX "signature_record" ON "document_signatures" USING btree ("tenant_id","source","record_id");--> statement-breakpoint
CREATE INDEX "message_queue" ON "messages" USING btree ("tenant_id","status","next_at");--> statement-breakpoint
CREATE INDEX "public_link_record" ON "public_links" USING btree ("tenant_id","source","record_id");--> statement-breakpoint
CREATE INDEX "report_due" ON "report_schedules" USING btree ("tenant_id","status","next_on");--> statement-breakpoint
CREATE INDEX "check_status" ON "restaurant_checks" USING btree ("tenant_id","status");--> statement-breakpoint
ALTER TABLE "deals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "deals" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "deal_targets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "deal_targets" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "menu_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "menu_items" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "restaurant_checks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "restaurant_checks" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "signers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "signers" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "document_signatures" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "document_signatures" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "report_schedules" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "report_schedules" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "report_runs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "report_runs" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "public_links" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "public_links" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "messages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "messages" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
-- New released modules start on wherever their requirements are on, unless the platform restricted them
-- or an administrator already decided about them. External sharing itself stays off until it is configured.
UPDATE module_settings AS m
SET enabled = array_append(m.enabled, 'deals'), revision = revision + 1
WHERE 'sales' = ANY(m.enabled)
  AND NOT ('deals' = ANY(m.enabled))
  AND NOT ('deals' = ANY(m.restricted))
  AND NOT EXISTS (SELECT 1 FROM change_log_entries AS c WHERE c.tenant_id = m.tenant_id AND c.table_id = 'modules' AND c.field = 'deals');--> statement-breakpoint
UPDATE module_settings AS m
SET enabled = array_append(m.enabled, 'restaurant'), revision = revision + 1
WHERE 'services' = ANY(m.enabled)
  AND NOT ('restaurant' = ANY(m.enabled))
  AND NOT ('restaurant' = ANY(m.restricted))
  AND NOT EXISTS (SELECT 1 FROM change_log_entries AS c WHERE c.tenant_id = m.tenant_id AND c.table_id = 'modules' AND c.field = 'restaurant');--> statement-breakpoint
UPDATE module_settings AS m
SET enabled = array_append(m.enabled, 'signatures'), revision = revision + 1
WHERE ('sales' = ANY(m.enabled) OR 'purchases' = ANY(m.enabled))
  AND NOT ('signatures' = ANY(m.enabled))
  AND NOT ('signatures' = ANY(m.restricted))
  AND NOT EXISTS (SELECT 1 FROM change_log_entries AS c WHERE c.tenant_id = m.tenant_id AND c.table_id = 'modules' AND c.field = 'signatures');--> statement-breakpoint
UPDATE module_settings AS m
SET enabled = array_append(m.enabled, 'reports'), revision = revision + 1
WHERE true
  AND NOT ('reports' = ANY(m.enabled))
  AND NOT ('reports' = ANY(m.restricted))
  AND NOT EXISTS (SELECT 1 FROM change_log_entries AS c WHERE c.tenant_id = m.tenant_id AND c.table_id = 'modules' AND c.field = 'reports');--> statement-breakpoint
UPDATE module_settings AS m
SET enabled = array_append(m.enabled, 'communications'), revision = revision + 1
WHERE true
  AND NOT ('communications' = ANY(m.enabled))
  AND NOT ('communications' = ANY(m.restricted))
  AND NOT EXISTS (SELECT 1 FROM change_log_entries AS c WHERE c.tenant_id = m.tenant_id AND c.table_id = 'modules' AND c.field = 'communications');
