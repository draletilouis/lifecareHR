CREATE TABLE "finance_budgets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid DEFAULT nullif(current_setting('app.tenant_id', true), '')::uuid NOT NULL,
	"code" text NOT NULL,
	"month" text NOT NULL,
	"amount" bigint DEFAULT 0 NOT NULL,
	"actor" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "finance_budgets_tenant_id_code_month_unique" UNIQUE("tenant_id","code","month")
);
--> statement-breakpoint
CREATE TABLE "deposits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid DEFAULT nullif(current_setting('app.tenant_id', true), '')::uuid NOT NULL,
	"no" text NOT NULL,
	"side" text NOT NULL,
	"party_id" uuid NOT NULL,
	"party" text NOT NULL,
	"kind" text NOT NULL,
	"day" date NOT NULL,
	"amount" bigint DEFAULT 0 NOT NULL,
	"method" text DEFAULT '' NOT NULL,
	"reference" text DEFAULT '' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"applications" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"refunds" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"reversed" text DEFAULT '' NOT NULL,
	"reversed_by" text DEFAULT '' NOT NULL,
	"actor" text NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deposits_tenant_id_no_unique" UNIQUE("tenant_id","no")
);
--> statement-breakpoint
ALTER TABLE "module_settings" ALTER COLUMN "enabled" SET DEFAULT '{"people","contracts","inventory","transfers","supplies","purchases","sales","services","finance","tax","payroll","attendance","leave","roster","expenses","deposits","cashbook","cashflow","tasks"}';--> statement-breakpoint
ALTER TABLE "finance_budgets" ADD CONSTRAINT "finance_budgets_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deposits" ADD CONSTRAINT "deposits_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "deposit_party" ON "deposits" USING btree ("tenant_id","side","party_id");--> statement-breakpointALTER TABLE "deposits" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "deposits" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "finance_budgets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "finance_budgets" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
-- New released modules start on wherever their requirements are on, unless the platform restricted them
-- or an administrator already decided about them.
UPDATE module_settings AS m
SET enabled = array_append(m.enabled, 'deposits'), revision = revision + 1
WHERE ('sales' = ANY(m.enabled) OR 'purchases' = ANY(m.enabled))
  AND NOT ('deposits' = ANY(m.enabled))
  AND NOT ('deposits' = ANY(m.restricted))
  AND NOT EXISTS (SELECT 1 FROM change_log_entries AS c WHERE c.tenant_id = m.tenant_id AND c.table_id = 'modules' AND c.field = 'deposits');--> statement-breakpoint
UPDATE module_settings AS m
SET enabled = array_append(m.enabled, 'cashflow'), revision = revision + 1
WHERE 'cashbook' = ANY(m.enabled)
  AND NOT ('cashflow' = ANY(m.enabled))
  AND NOT ('cashflow' = ANY(m.restricted))
  AND NOT EXISTS (SELECT 1 FROM change_log_entries AS c WHERE c.tenant_id = m.tenant_id AND c.table_id = 'modules' AND c.field = 'cashflow');
