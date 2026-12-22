ALTER TABLE "pay_runs" ADD COLUMN "cycle" text DEFAULT 'Monthly' NOT NULL;--> statement-breakpoint
ALTER TABLE "pay_runs" ADD COLUMN "start" text DEFAULT '' NOT NULL;--> statement-breakpoint
DROP INDEX pay_regular_run;
--> statement-breakpoint
CREATE UNIQUE INDEX pay_regular_run ON pay_runs(tenant_id,cycle,month,start) WHERE status NOT IN ('Cancelled','Reversed');
--> statement-breakpoint
CREATE UNIQUE INDEX pay_week_run ON pay_runs(tenant_id,start) WHERE cycle='Weekly' AND status NOT IN ('Cancelled','Reversed');
--> statement-breakpoint
DROP INDEX pay_time_unique;
--> statement-breakpoint
CREATE UNIQUE INDEX pay_time_unique ON pay_sources(tenant_id,employee,month,reference) WHERE kind='Attendance' AND status!='Rejected';
