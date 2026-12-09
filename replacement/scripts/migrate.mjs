import pg from 'pg';
import { applyMigrations } from './migrations.mjs';

const url = process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL;
if (!url && process.env.DEMO_MODE === 'true') { console.log('Demo mode: the embedded database migrates itself at start-up.'); process.exit(0); }
if (!url) throw Error('A PostgreSQL migration connection is required');
const client = new pg.Client({connectionString:url});
await client.connect();
try {
  await client.query('begin');
  await applyMigrations(client.query.bind(client));
  await client.query('commit');
} catch (error) {
  await client.query('rollback');
  throw error;
} finally {
  await client.end();
}
