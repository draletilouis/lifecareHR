CREATE TABLE "employees" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"no" varchar(20) NOT NULL,
	"first_name" varchar(50) DEFAULT '' NOT NULL,
	"middle_name" varchar(50) DEFAULT '' NOT NULL,
	"last_name" varchar(50) DEFAULT '' NOT NULL,
	"full_name" varchar(160) DEFAULT '' NOT NULL,
	"job_title" varchar(100) DEFAULT '' NOT NULL,
	"status" varchar(20) DEFAULT 'active' NOT NULL,
	"department_code" varchar(20) DEFAULT '' NOT NULL,
	"manager_no" varchar(20) DEFAULT '' NOT NULL,
	"employment_date" date,
	"termination_date" date,
	"work_email" varchar(120) DEFAULT '' NOT NULL,
	"work_phone" varchar(30) DEFAULT '' NOT NULL,
	"personal_phone" varchar(30) DEFAULT '' NOT NULL,
	"home_address" varchar(200) DEFAULT '' NOT NULL,
	"emergency_contact_name" varchar(100) DEFAULT '' NOT NULL,
	"emergency_contact_phone" varchar(30) DEFAULT '' NOT NULL,
	"birth_date" date,
	"gender" varchar(10) DEFAULT '' NOT NULL,
	"national_id" varchar(20) DEFAULT '' NOT NULL,
	"bank_name" varchar(100) DEFAULT '' NOT NULL,
	"bank_account_no" varchar(30) DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "employees_no_unique" UNIQUE("no")
);
--> statement-breakpoint
CREATE TABLE "employment_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"employee_no" varchar(20) NOT NULL,
	"employee_name" varchar(160) DEFAULT '' NOT NULL,
	"effective_date" date NOT NULL,
	"type" varchar(30) NOT NULL,
	"old_value" text DEFAULT '' NOT NULL,
	"new_value" text DEFAULT '' NOT NULL,
	"user_name" varchar(100) DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "sessions_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" varchar(120) NOT NULL,
	"full_name" varchar(100) DEFAULT '' NOT NULL,
	"role" varchar(10) DEFAULT 'staff' NOT NULL,
	"employee_no" varchar(20) DEFAULT '' NOT NULL,
	"blocked" boolean DEFAULT false NOT NULL,
	"password_hash" text DEFAULT '' NOT NULL,
	"failed_attempts" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	"last_sign_in_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "employees_department_idx" ON "employees" USING btree ("department_code");--> statement-breakpoint
CREATE INDEX "employees_full_name_idx" ON "employees" USING btree ("full_name");--> statement-breakpoint
CREATE INDEX "employment_history_employee_idx" ON "employment_history" USING btree ("employee_no");--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "sessions" USING btree ("user_id");