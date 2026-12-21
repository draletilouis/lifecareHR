CREATE TABLE "stock_entries" (
	"entry_no" serial PRIMARY KEY NOT NULL,
	"tenant_id" uuid DEFAULT nullif(current_setting('app.tenant_id', true), '')::uuid NOT NULL,
	"journal_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"document" text NOT NULL,
	"kind" text NOT NULL,
	"location" text NOT NULL,
	"lot" text NOT NULL,
	"expiry" text NOT NULL,
	"quantity" bigint DEFAULT 0 NOT NULL,
	"value" bigint DEFAULT 0 NOT NULL,
	"balance" bigint DEFAULT 0 NOT NULL,
	"value_after" bigint DEFAULT 0 NOT NULL,
	"posting_date" date NOT NULL,
	"posted_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stock_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid DEFAULT nullif(current_setting('app.tenant_id', true), '')::uuid NOT NULL,
	"no" text NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"barcode" text,
	"supplier" text NOT NULL,
	"unit" text NOT NULL,
	"pack" text NOT NULL,
	"factor" integer NOT NULL,
	"tracked" boolean NOT NULL,
	"blocked" boolean DEFAULT false NOT NULL,
	"notes" text NOT NULL,
	"reorder" bigint DEFAULT 0 NOT NULL,
	"target" bigint DEFAULT 0 NOT NULL,
	"cost" bigint DEFAULT 0 NOT NULL,
	"price" bigint DEFAULT 0 NOT NULL,
	"wholesale" bigint DEFAULT 0 NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_items_tenant_id_no_unique" UNIQUE("tenant_id","no"),
	CONSTRAINT "stock_items_tenant_id_barcode_unique" UNIQUE("tenant_id","barcode")
);
--> statement-breakpoint
CREATE TABLE "stock_journals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid DEFAULT nullif(current_setting('app.tenant_id', true), '')::uuid NOT NULL,
	"no" text NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'Draft' NOT NULL,
	"location" text NOT NULL,
	"destination" text NOT NULL,
	"reference" text NOT NULL,
	"reason" text NOT NULL,
	"lines" jsonb NOT NULL,
	"creator" uuid NOT NULL,
	"created_by" text NOT NULL,
	"processed_by" text DEFAULT '' NOT NULL,
	"comment" text DEFAULT '' NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_journals_tenant_id_no_unique" UNIQUE("tenant_id","no")
);
--> statement-breakpoint
CREATE TABLE "stock_setup" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid DEFAULT nullif(current_setting('app.tenant_id', true), '')::uuid NOT NULL,
	"kind" text NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "stock_setup_tenant_id_kind_code_unique" UNIQUE("tenant_id","kind","code")
);
--> statement-breakpoint
ALTER TABLE "module_settings" ALTER COLUMN "enabled" SET DEFAULT '{"people","contracts","inventory","tasks"}';--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "inventory_role" varchar(12) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "stock_entries" ADD CONSTRAINT "stock_entries_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_entries" ADD CONSTRAINT "stock_entries_journal_id_stock_journals_id_fk" FOREIGN KEY ("journal_id") REFERENCES "public"."stock_journals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_entries" ADD CONSTRAINT "stock_entries_item_id_stock_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."stock_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_items" ADD CONSTRAINT "stock_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_journals" ADD CONSTRAINT "stock_journals_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_setup" ADD CONSTRAINT "stock_setup_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stock_history" ON "stock_entries" USING btree ("tenant_id","item_id","entry_no");--> statement-breakpoint
CREATE INDEX "stock_document" ON "stock_entries" USING btree ("tenant_id","journal_id");--> statement-breakpoint
ALTER TABLE stock_setup ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON stock_setup USING (tenant_id = nullif(current_setting('app.tenant_id',true),'')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id',true),'')::uuid);
--> statement-breakpoint
ALTER TABLE stock_items ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON stock_items USING (tenant_id = nullif(current_setting('app.tenant_id',true),'')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id',true),'')::uuid);
--> statement-breakpoint
ALTER TABLE stock_entries ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON stock_entries USING (tenant_id = nullif(current_setting('app.tenant_id',true),'')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id',true),'')::uuid);
--> statement-breakpoint
ALTER TABLE stock_journals ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON stock_journals USING (tenant_id = nullif(current_setting('app.tenant_id',true),'')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id',true),'')::uuid);
--> statement-breakpoint
GRANT USAGE ON SEQUENCE stock_entries_entry_no_seq TO lefori_app;--> statement-breakpoint
REVOKE UPDATE, DELETE ON stock_entries FROM lefori_app;--> statement-breakpoint
ALTER TABLE stock_entries ADD CONSTRAINT nonnegative_stock CHECK (balance >= 0 AND value_after >= 0);--> statement-breakpoint
UPDATE module_settings SET enabled = array_append(enabled, 'inventory'), revision = revision + 1
WHERE NOT ('inventory' = ANY(enabled)) AND NOT ('inventory' = ANY(restricted));
