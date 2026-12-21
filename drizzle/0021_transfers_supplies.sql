CREATE TABLE "requisitions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid DEFAULT nullif(current_setting('app.tenant_id', true), '')::uuid NOT NULL,
	"no" text NOT NULL,
	"department" text NOT NULL,
	"location" text NOT NULL,
	"status" text DEFAULT 'Draft' NOT NULL,
	"reason" text NOT NULL,
	"lines" jsonb NOT NULL,
	"legs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"requester" uuid NOT NULL,
	"requested_by" text NOT NULL,
	"approver" uuid,
	"approved_by" text DEFAULT '' NOT NULL,
	"decision_note" text DEFAULT '' NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "requisitions_tenant_id_no_unique" UNIQUE("tenant_id","no")
);
--> statement-breakpoint
CREATE TABLE "transfer_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid DEFAULT nullif(current_setting('app.tenant_id', true), '')::uuid NOT NULL,
	"no" text NOT NULL,
	"from_location" text NOT NULL,
	"to_location" text NOT NULL,
	"status" text DEFAULT 'Draft' NOT NULL,
	"reason" text NOT NULL,
	"lines" jsonb NOT NULL,
	"legs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"creator" uuid NOT NULL,
	"created_by" text NOT NULL,
	"dispatcher" uuid,
	"revision" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transfer_orders_tenant_id_no_unique" UNIQUE("tenant_id","no")
);
--> statement-breakpoint
ALTER TABLE "module_settings" ALTER COLUMN "enabled" SET DEFAULT '{"people","contracts","inventory","transfers","supplies","purchases","sales","finance","tax","payroll","attendance","leave","roster","tasks"}';--> statement-breakpoint
ALTER TABLE "requisitions" ADD CONSTRAINT "requisitions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfer_orders" ADD CONSTRAINT "transfer_orders_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "requisition_department" ON "requisitions" USING btree ("tenant_id","department","status");--> statement-breakpoint
ALTER TABLE "transfer_orders" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "transfer_orders" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "requisitions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "requisitions" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
-- New released modules start on wherever their requirements are on, unless the platform restricted them
-- or an administrator already decided about them.
UPDATE module_settings AS m
SET enabled = array_append(m.enabled, 'transfers'), revision = revision + 1
WHERE 'inventory' = ANY(m.enabled)
  AND NOT ('transfers' = ANY(m.enabled))
  AND NOT ('transfers' = ANY(m.restricted))
  AND NOT EXISTS (SELECT 1 FROM change_log_entries AS c WHERE c.tenant_id = m.tenant_id AND c.table_id = 'modules' AND c.field = 'transfers');--> statement-breakpoint
UPDATE module_settings AS m
SET enabled = array_append(m.enabled, 'supplies'), revision = revision + 1
WHERE 'inventory' = ANY(m.enabled) AND 'people' = ANY(m.enabled)
  AND NOT ('supplies' = ANY(m.enabled))
  AND NOT ('supplies' = ANY(m.restricted))
  AND NOT EXISTS (SELECT 1 FROM change_log_entries AS c WHERE c.tenant_id = m.tenant_id AND c.table_id = 'modules' AND c.field = 'supplies');
