CREATE TABLE "sales_customers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid DEFAULT nullif(current_setting('app.tenant_id', true), '')::uuid NOT NULL,
	"no" text NOT NULL,
	"name" text NOT NULL,
	"phone" text NOT NULL,
	"email" text NOT NULL,
	"address" text NOT NULL,
	"tin" text NOT NULL,
	"terms" integer NOT NULL,
	"credit_limit" bigint DEFAULT 0 NOT NULL,
	"wholesale" boolean NOT NULL,
	"blocked" boolean NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_customers_tenant_id_no_unique" UNIQUE("tenant_id","no")
);
--> statement-breakpoint
CREATE TABLE "sales_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid DEFAULT nullif(current_setting('app.tenant_id', true), '')::uuid NOT NULL,
	"no" text NOT NULL,
	"customer_id" uuid,
	"customer" text NOT NULL,
	"location" text NOT NULL,
	"reference" text NOT NULL,
	"notes" text NOT NULL,
	"status" text NOT NULL,
	"created_by" text NOT NULL,
	"lines" jsonb NOT NULL,
	"tax" jsonb,
	"gross" bigint DEFAULT 0 NOT NULL,
	"payable" bigint DEFAULT 0 NOT NULL,
	"cost" bigint DEFAULT 0 NOT NULL,
	"journal_id" uuid,
	"invoice" text,
	"posted" text DEFAULT '' NOT NULL,
	"due" text DEFAULT '' NOT NULL,
	"posted_by" text DEFAULT '' NOT NULL,
	"payments" jsonb NOT NULL,
	"credit" text,
	"credited" text DEFAULT '' NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_documents_journal_id_unique" UNIQUE("journal_id"),
	CONSTRAINT "sales_documents_tenant_id_no_unique" UNIQUE("tenant_id","no"),
	CONSTRAINT "sales_documents_tenant_id_invoice_unique" UNIQUE("tenant_id","invoice"),
	CONSTRAINT "sales_documents_tenant_id_credit_unique" UNIQUE("tenant_id","credit")
);
--> statement-breakpoint
ALTER TABLE "module_settings" ALTER COLUMN "enabled" SET DEFAULT '{"people","contracts","inventory","purchases","sales","tax","tasks"}';--> statement-breakpoint
ALTER TABLE "sales_customers" ADD CONSTRAINT "sales_customers_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_documents" ADD CONSTRAINT "sales_documents_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_documents" ADD CONSTRAINT "sales_documents_customer_id_sales_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."sales_customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_documents" ADD CONSTRAINT "sales_documents_journal_id_stock_journals_id_fk" FOREIGN KEY ("journal_id") REFERENCES "public"."stock_journals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE sales_customers ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON sales_customers USING (tenant_id = nullif(current_setting('app.tenant_id',true),'')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id',true),'')::uuid);
--> statement-breakpoint
ALTER TABLE sales_documents ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON sales_documents USING (tenant_id = nullif(current_setting('app.tenant_id',true),'')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id',true),'')::uuid);
--> statement-breakpoint
UPDATE module_settings SET enabled = array_append(enabled,'sales'), revision=revision+1
WHERE 'inventory'=ANY(enabled) AND NOT ('sales'=ANY(enabled)) AND NOT ('sales'=ANY(restricted));
