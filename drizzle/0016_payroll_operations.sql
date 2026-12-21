CREATE TABLE "pay_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid DEFAULT nullif(current_setting('app.tenant_id', true), '')::uuid NOT NULL,
	"employee" uuid NOT NULL,
	"month" text NOT NULL,
	"reference" text NOT NULL,
	"actor" text NOT NULL,
	"kind" text NOT NULL,
	"status" text NOT NULL,
	"reviewer" text DEFAULT '' NOT NULL,
	"details" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pay_profiles" ADD COLUMN "policy" jsonb;--> statement-breakpoint
ALTER TABLE "pay_runs" ADD COLUMN "settlements" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "pay_runs" ADD COLUMN "bank" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "pay_sources" ADD CONSTRAINT "pay_sources_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pay_sources" ADD CONSTRAINT "pay_sources_employee_employees_id_fk" FOREIGN KEY ("employee") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE pay_sources ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON pay_sources USING (tenant_id = nullif(current_setting('app.tenant_id',true),'')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id',true),'')::uuid);
--> statement-breakpoint
CREATE UNIQUE INDEX pay_time_unique ON pay_sources(tenant_id,employee,month) WHERE kind='Attendance' AND status!='Rejected';
--> statement-breakpoint
CREATE UNIQUE INDEX pay_loan_unique ON pay_sources(tenant_id,reference) WHERE kind='Loan' AND status!='Rejected';