-- Local demos which already ran the module migrations predate the vendor branch merge.
DO $$ BEGIN
IF to_regclass('public.contractors') IS NOT NULL AND to_regclass('public.vendors') IS NULL THEN
-- Contractors become Vendors: the table, its constraints, and every place that names it by id or value.
ALTER TABLE "contractors" RENAME TO "vendors";
ALTER TABLE "vendors" RENAME CONSTRAINT "contractors_pkey" TO "vendors_pkey";
ALTER TABLE "vendors" RENAME CONSTRAINT "contractors_tenant_no_unique" TO "vendors_tenant_no_unique";
ALTER TABLE "vendors" RENAME CONSTRAINT "contractors_tenant_id_tenants_id_fk" TO "vendors_tenant_id_tenants_id_fk";
-- These rows belong to every tenant, so the update runs as the owner (outside row-level security).
UPDATE "contracts" SET "party_type" = 'vendor' WHERE "party_type" = 'contractor';
UPDATE "attachments" SET "table_id" = 'vendors' WHERE "table_id" = 'contractors';
UPDATE "change_log_entries" SET "table_id" = 'vendors' WHERE "table_id" = 'contractors';
-- The number series follows; a series that has not numbered anything yet also gets the new prefix.
UPDATE "no_series" SET "prefix" = 'VEN-' WHERE "code" = 'CON' AND "prefix" = 'CON-' AND "last_no_used" = 0;
UPDATE "no_series" SET "code" = 'VEN', "description" = 'Vendors' WHERE "code" = 'CON';

END IF;
END $$;
