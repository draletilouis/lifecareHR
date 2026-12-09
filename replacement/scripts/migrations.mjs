import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

// Append future migrations here. Deployed files are immutable.
export const versions = ['001_core.sql','002_operations.sql','003_history.sql','004_pay_terms.sql','005_duty.sql','006_roster_planning.sql','007_publish_swaps.sql','008_leave_coverage.sql','009_service_desk.sql','010_deductions.sql','011_roster_approval.sql'];

export async function applyMigrations(query, lock = true) {
  if (lock) await query('select pg_advisory_xact_lock(74301057)');
  await query('create table if not exists hr_migrations(version text primary key, checksum text not null, applied_at timestamptz default now())');
  for (const version of versions) {
    const sql = (await readFile(path.resolve('migrations', version), 'utf8')).replaceAll('\r\n','\n');
    const checksum = createHash('sha256').update(sql).digest('hex');
    const { rows } = await query('select checksum from hr_migrations where version=$1', [version]);
    if (rows.length) {
      if (rows[0].checksum !== checksum) throw Error('Changed migration: '+version);
      continue;
    }
    // Each paragraph contains one complete SQL statement.
    for (const statement of sql.trim().split(/\n\s*\n/)) await query(statement);
    await query('insert into hr_migrations(version,checksum) values($1,$2)', [version,checksum]);
  }
}




