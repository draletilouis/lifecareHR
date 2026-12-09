import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { visibleDocuments } from '../src/server/documents.ts';

test('employees see their own documents and shared policies, while HR can recover unassigned contracts', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create table hr_documents(id int, type text, staff_id text);
      insert into hr_documents values (1,'CONTRACT','alice'),(2,'CONTRACT','bob'),
      (3,'POLICY',null),(4,'CONTRACT',null),(5,'OTHER',null);`);
    for (const [role, expected] of [['STAFF',[1,3]], ['MANAGER',[1,3]], ['HR',[1,2,3,4,5]], ['SUPER_ADMIN',[1,2,3,4,5]]]) {
      const {rows} = await db.query('select id from hr_documents where '+visibleDocuments+' order by id',['alice', role]);
      assert.deepEqual(rows.map(row=>row.id), expected);
    }
  } finally { await db.close(); }
});