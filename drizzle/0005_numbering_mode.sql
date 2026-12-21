-- Each number series is either automatic (numbers assigned) or manual (numbers typed), chosen per series.
ALTER TABLE "no_series" ADD COLUMN IF NOT EXISTS "numbering" varchar(10) DEFAULT 'automatic' NOT NULL;--> statement-breakpoint
ALTER TABLE "no_series" DROP COLUMN IF EXISTS "manual_nos";
