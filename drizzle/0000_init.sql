CREATE TABLE "change_log_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"table_id" varchar(50) NOT NULL,
	"record_id" uuid NOT NULL,
	"record_key" varchar(100) DEFAULT '' NOT NULL,
	"type" varchar(10) NOT NULL,
	"field" varchar(50) DEFAULT '' NOT NULL,
	"old_value" text DEFAULT '' NOT NULL,
	"new_value" text DEFAULT '' NOT NULL,
	"user_name" varchar(100) DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "departments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(20) NOT NULL,
	"name" varchar(100) DEFAULT '' NOT NULL,
	"cost_center" varchar(20) DEFAULT '' NOT NULL,
	"blocked" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "departments_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "no_series" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(20) NOT NULL,
	"description" varchar(100) DEFAULT '' NOT NULL,
	"prefix" varchar(20) DEFAULT '' NOT NULL,
	"digits" integer DEFAULT 4 NOT NULL,
	"yearly" boolean DEFAULT false NOT NULL,
	"last_no_used" integer DEFAULT 0 NOT NULL,
	"last_year" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "no_series_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE INDEX "change_log_record_idx" ON "change_log_entries" USING btree ("table_id","record_id");