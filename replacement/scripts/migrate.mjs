import pg from 'pg';
import { applyMigrations } from './migrations.mjs';

const url = process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL;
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
