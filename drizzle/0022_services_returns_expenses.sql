CREATE TABLE "expense_claims" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid DEFAULT nullif(current_setting('app.tenant_id', true), '')::uuid NOT NULL,
	"no" text NOT NULL,
	"claimant" uuid NOT NULL,
	"claimant_name" text NOT NULL,
	"day" date NOT NULL,
	"account" text NOT NULL,
	"amount" bigint DEFAULT 0 NOT NULL,
	"description" text NOT NULL,
	"status" text DEFAULT 'Draft' NOT NULL,
	"approver" uuid,
	"approved_by" text DEFAULT '' NOT NULL,
	"decision_note" text DEFAULT '' NOT NULL,
	"paid_from" text DEFAULT '' NOT NULL,
	"paid_by" text DEFAULT '' NOT NULL,
	"entry_no" text DEFAULT '' NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expense_claims_tenant_id_no_unique" UNIQUE("tenant_id","no")
);
--> statement-breakpoint
CREATE TABLE "sales_returns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid DEFAULT nullif(current_setting('app.tenant_id', true), '')::uuid NOT NULL,
	"no" text NOT NULL,
	"sale_id" uuid NOT NULL,
	"lines" jsonb NOT NULL,
	"reason" text NOT NULL,
	"status" text DEFAULT 'Requested' NOT NULL,
	"requester" uuid NOT NULL,
	"requested_by" text NOT NULL,
	"approved_by" text DEFAULT '' NOT NULL,
	"decision_note" text DEFAULT '' NOT NULL,
	"credit" bigint DEFAULT 0 NOT NULL,
	"vat" bigint DEFAULT 0 NOT NULL,
	"cost" bigint DEFAULT 0 NOT NULL,
	"refund" bigint DEFAULT 0 NOT NULL,
	"refund_method" text DEFAULT '' NOT NULL,
	"refund_reference" text DEFAULT '' NOT NULL,
	"journal_id" uuid,
	"posted" text DEFAULT '' NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_returns_tenant_id_no_unique" UNIQUE("tenant_id","no")
);
--> statement-breakpoint
CREATE TABLE "sales_services" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid DEFAULT nullif(current_setting('app.tenant_id', true), '')::uuid NOT NULL,
	"no" text NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"price" bigint DEFAULT 0 NOT NULL,
	"tax_code" text DEFAULT '' NOT NULL,
	"blocked" boolean DEFAULT false NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_services_tenant_id_no_unique" UNIQUE("tenant_id","no")
);
--> statement-breakpoint
ALTER TABLE "module_settings" ALTER COLUMN "enabled" SET DEFAULT '{"people","contracts","inventory","transfers","supplies","purchases","sales","services","finance","tax","payroll","attendance","leave","roster","expenses","cashbook","tasks"}';--> statement-breakpoint
ALTER TABLE "module_settings" ADD COLUMN "sales_config" jsonb;--> statement-breakpoint
ALTER TABLE "sales_documents" ADD COLUMN "returned" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_documents" ADD COLUMN "refunded" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_documents" ADD COLUMN "override" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_documents" ADD COLUMN "override_by" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "expense_claims" ADD CONSTRAINT "expense_claims_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_sale_id_sales_documents_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales_documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_journal_id_stock_journals_id_fk" FOREIGN KEY ("journal_id") REFERENCES "public"."stock_journals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_services" ADD CONSTRAINT "sales_services_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "expense_claimant" ON "expense_claims" USING btree ("tenant_id","claimant","status");--> statement-breakpoint
CREATE INDEX "sales_return_sale" ON "sales_returns" USING btree ("tenant_id","sale_id");--> statement-breakpointALTER TABLE "sales_services" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "sales_services" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "sales_returns" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "sales_returns" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "expense_claims" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "expense_claims" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
-- New released modules start on wherever their requirements are on, unless the platform restricted them
-- or an administrator already decided about them.
UPDATE module_settings AS m
SET enabled = array_append(m.enabled, 'services'), revision = revision + 1
WHERE 'sales' = ANY(m.enabled)
  AND NOT ('services' = ANY(m.enabled))
  AND NOT ('services' = ANY(m.restricted))
  AND NOT EXISTS (SELECT 1 FROM change_log_entries AS c WHERE c.tenant_id = m.tenant_id AND c.table_id = 'modules' AND c.field = 'services');--> statement-breakpoint
UPDATE module_settings AS m
SET enabled = array_append(m.enabled, 'expenses'), revision = revision + 1
WHERE NOT ('expenses' = ANY(m.enabled))
  AND NOT ('expenses' = ANY(m.restricted))
  AND NOT EXISTS (SELECT 1 FROM change_log_entries AS c WHERE c.tenant_id = m.tenant_id AND c.table_id = 'modules' AND c.field = 'expenses');--> statement-breakpoint
UPDATE module_settings AS m
SET enabled = array_append(m.enabled, 'cashbook'), revision = revision + 1
WHERE 'finance' = ANY(m.enabled)
  AND NOT ('cashbook' = ANY(m.enabled))
  AND NOT ('cashbook' = ANY(m.restricted))
  AND NOT EXISTS (SELECT 1 FROM change_log_entries AS c WHERE c.tenant_id = m.tenant_id AND c.table_id = 'modules' AND c.field = 'cashbook');
