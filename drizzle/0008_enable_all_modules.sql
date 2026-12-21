ALTER TABLE "module_settings" ALTER COLUMN "enabled" SET DEFAULT '{"people","contracts","tasks"}';--> statement-breakpoint
-- Only replace the previous default. An explicit removal or release stays off.
UPDATE module_settings AS m
SET enabled = array_append(m.enabled, 'tasks'), revision = revision + 1
WHERE NOT ('tasks' = ANY(m.enabled))
  AND NOT ('tasks' = ANY(m.restricted))
  AND NOT EXISTS (
    SELECT 1 FROM change_log_entries AS c
    WHERE c.tenant_id = m.tenant_id AND c.table_id = 'modules' AND c.field = 'tasks'
  );
