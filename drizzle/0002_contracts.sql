CREATE TABLE "attachments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"table_id" varchar(50) NOT NULL,
	"record_id" uuid NOT NULL,
	"file_name" varchar(200) NOT NULL,
	"content_type" varchar(100) NOT NULL,
	"size" integer NOT NULL,
	"sha256" varchar(64) NOT NULL,
	"storage_key" varchar(100) NOT NULL,
	"uploaded_by" varchar(100) DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attachments_storage_key_unique" UNIQUE("storage_key")
);
--> statement-breakpoint
CREATE TABLE "contractors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"no" varchar(20) NOT NULL,
	"name" varchar(120) DEFAULT '' NOT NULL,
	"kind" varchar(20) DEFAULT 'company' NOT NULL,
	"service" varchar(120) DEFAULT '' NOT NULL,
	"department_code" varchar(20) DEFAULT '' NOT NULL,
	"contact_name" varchar(100) DEFAULT '' NOT NULL,
	"phone" varchar(30) DEFAULT '' NOT NULL,
	"email" varchar(120) DEFAULT '' NOT NULL,
	"address" varchar(200) DEFAULT '' NOT NULL,
	"tin" varchar(20) DEFAULT '' NOT NULL,
	"registration_no" varchar(40) DEFAULT '' NOT NULL,
	"bank_name" varchar(100) DEFAULT '' NOT NULL,
	"bank_account_no" varchar(30) DEFAULT '' NOT NULL,
	"blocked" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contractors_no_unique" UNIQUE("no")
);
--> statement-breakpoint
CREATE TABLE "contracts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"no" varchar(20) NOT NULL,
	"party_type" varchar(20) DEFAULT 'employee' NOT NULL,
	"party_no" varchar(20) DEFAULT '' NOT NULL,
	"party_name" varchar(160) DEFAULT '' NOT NULL,
	"contract_type" varchar(20) DEFAULT '' NOT NULL,
	"title" varchar(120) DEFAULT '' NOT NULL,
	"department_code" varchar(20) DEFAULT '' NOT NULL,
	"status" varchar(20) DEFAULT 'draft' NOT NULL,
	"start_date" date,
	"end_date" date,
	"no_expiry" boolean DEFAULT false NOT NULL,
	"notice_period_days" integer DEFAULT 30 NOT NULL,
	"amount" integer DEFAULT 0 NOT NULL,
	"pay_basis" varchar(20) DEFAULT '' NOT NULL,
	"previous_contract_no" varchar(20) DEFAULT '' NOT NULL,
	"activated_at" timestamp with time zone,
	"termination_date" date,
	"termination_reason" varchar(200) DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contracts_no_unique" UNIQUE("no")
);
--> statement-breakpoint
CREATE INDEX "attachments_record_idx" ON "attachments" USING btree ("table_id","record_id");--> statement-breakpoint
CREATE INDEX "contracts_party_idx" ON "contracts" USING btree ("party_type","party_no");--> statement-breakpoint
CREATE INDEX "contracts_department_idx" ON "contracts" USING btree ("department_code");--> statement-breakpoint
CREATE INDEX "contracts_end_idx" ON "contracts" USING btree ("status","end_date");