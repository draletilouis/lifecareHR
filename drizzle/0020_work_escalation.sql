ALTER TABLE "work_items" ADD COLUMN "sla_started_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "escalation_level" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "escalated_at" timestamp with time zone;--> statement-breakpoint
-- Existing items keep the clock they started with.
UPDATE "work_items" SET "sla_started_at" = "created_at";
