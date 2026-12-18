-- Contractors become Vendors: the table, its constraints, and every place that names it by id or value.
ALTER TABLE "contractors" RENAME TO "vendors";--> statement-breakpoint
ALTER TABLE "vendors" RENAME CONSTRAINT "contractors_pkey" TO "vendors_pkey";--> statement-breakpoint
ALTER TABLE "vendors" RENAME CONSTRAINT "contractors_tenant_no_unique" TO "vendors_tenant_no_unique";--> statement-breakpoint
ALTER TABLE "vendors" RENAME CONSTRAINT "contractors_tenant_id_tenants_id_fk" TO "vendors_tenant_id_tenants_id_fk";--> statement-breakpoint
-- These rows belong to every tenant, so the update runs as the owner (outside row-level security).
UPDATE "contracts" SET "party_type" = 'vendor' WHERE "party_type" = 'contractor';--> statement-breakpoint
UPDATE "attachments" SET "table_id" = 'vendors' WHERE "table_id" = 'contractors';--> statement-breakpoint
UPDATE "change_log_entries" SET "table_id" = 'vendors' WHERE "table_id" = 'contractors';--> statement-breakpoint
-- The number series follows; a series that has not numbered anything yet also gets the new prefix.
UPDATE "no_series" SET "prefix" = 'VEN-' WHERE "code" = 'CON' AND "prefix" = 'CON-' AND "last_no_used" = 0;--> statement-breakpoint
UPDATE "no_series" SET "code" = 'VEN', "description" = 'Vendors' WHERE "code" = 'CON';
