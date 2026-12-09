import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import { applyMigrations, versions } from '../scripts/migrations.mjs';

test('adopts an existing employee table and safely repeats migrations', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create table hr_users (
      id text primary key,email text unique not null,password_hash text not null,
      role text not null,active boolean default true,first_name text,last_name text,
      department text,job_title text,created_at timestamptz default now());
      insert into hr_users(id,email,password_hash,role) values ('existing','fixture@example.test','disabled','STAFF');`);
    for (let i=0;i<2;i++) {
      await db.transaction(tx => applyMigrations(tx.query.bind(tx),false));
    }
    assert.deepEqual((await db.query('select id,details from hr_users')).rows,[{id:'existing',details:{}}]);
    assert.equal((await db.query('select version from hr_migrations')).rows.length,versions.length);
  } finally { await db.close(); }
});

test('existing approved pay and recurring terms retain their deduction totals and receive an honest historical label', async()=>{
  const db=new PGlite();
  try {
    const payrollMigration=versions.indexOf('010_deductions.sql');
    for(const version of versions.slice(0,payrollMigration))await db.exec(await readFile('migrations/'+version,'utf8'));
    await db.exec(`insert into hr_users(id,email,password_hash,role,first_name,last_name,department,job_title) select n,n||'@example.test','disabled',case when n='c' then 'STAFF' else 'HR' end,n,'Demo','HR','Officer' from unnest(array['a','b','c']) n;
    insert into hr_pay(id,employee,period,base,allowance,deduction,prepared_by,approved_by) values ('old','c','2025-01-01',1000,50,75,'a','b');
    insert into hr_pay_terms values('c',1000,50,75);`);
    await db.exec(await readFile('migrations/010_deductions.sql','utf8'));
    for(const table of ['hr_pay','hr_pay_terms']){
      const row=(await db.query('select items,(base+allowance-deduction)::int as net from '+table)).rows[0];
      assert.equal(row.net,975);
      assert.deepEqual(row.items,[{label:'Prior deduction (type unavailable)',amount:75}]);
      await assert.rejects(db.query('update '+table+' set deduction=80'));
    }
  } finally {await db.close();}
});
