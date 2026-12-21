import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../src/db/schema.ts";
import type { Db } from "../src/db/client.ts";
import { ensureTenant, inTenant } from "../src/db/tenancy.ts";
import { changeModule, guard, settings } from "../src/server/modules.ts";
import { readWork, updateWork } from "../src/server/work.ts";
import { seedTenant } from "../src/db/seed.ts";
import { defaultModules, moduleRole } from "../src/shared/modules.ts";
import type { SessionUser } from "../src/shared/meta.ts";

test("module administration, isolation, notifications and two-person review", async () => {
  const pg = new PGlite();
  const database = drizzle(pg, {schema});
  await migrate(database, {migrationsFolder: "drizzle"});
  const db = database as unknown as Db;
  async function account(slug: string, fullName: string, role: SessionUser["role"]): Promise<SessionUser> {
    const tenant = await ensureTenant(db, {slug, name: slug});
    return inTenant(db,tenant.id, async tx => {
      await seedTenant(tx,{});
      const [u] = await tx.insert(schema.users).values({fullName, role, email:fullName+"@example.test"}).returning();
      const config = await settings(tx);
      return {id:u.id, email:u.email, fullName, role, tenantId:tenant.id, tenantName:slug, employeeNo:null,
        departmentCode:null, modules:config.enabled, moduleRevision:config.revision};
    });
  }
  const a = await account("first","Admin","admin");
  const b = await account("second","Other","admin");
  const requester = await account("first","Requester","staff");
  const responder = await account("first","Responder","staff");
  const outsider = await account("first","Colleague","hr");
  const change = (user: SessionUser, id:string, enabled:boolean, revision=user.moduleRevision) =>
    inTenant(db,user.tenantId,tx => changeModule(tx,user,{id,enabled,revision}));
  const read = (user: SessionUser, id:string|null) => inTenant(db,user.tenantId,tx => readWork(tx,user,id));
  const act = (user: SessionUser, action:string, fields:object) =>
    inTenant(db,user.tenantId,tx => updateWork(tx,user,{action,...fields}));
  await assert.rejects(change(requester,"tasks",true),/administrator/);
  await assert.rejects(change(a,"people",false),/requires/);
  await assert.rejects(change(a,"core",false),/Invalid/);
  assert.deepEqual(a.modules,defaultModules);
  const config = await change(a,"contracts",false);
  await assert.rejects(change(a,"tasks",true),/Refresh/);
  await assert.rejects(inTenant(db,a.tenantId,tx => guard(tx,a,"contracts")),/Refresh/);

  for (const u of [a, requester, responder, outsider]) {
    u.modules = config.enabled;
    u.moduleRevision = config.revision;
  }
  assert.ok(moduleRole(a).areas.some(area => area.items.some(i => i.page === "tasks")));
  assert.ok(!moduleRole(a).areas.some(area => area.items.some(i => i.page === "contracts")));
  assert.ok(!moduleRole(requester).actions.some(i => i.page === "modules"));
  await assert.rejects(inTenant(db,a.tenantId,tx => guard(tx,a,"contractors")),/disabled/);
  await inTenant(db,b.tenantId,tx => guard(tx,b,"contracts"));
  await change(b,"tasks",false);
  b.moduleRevision++;
  await assert.rejects(read(b,null),/disabled/);
  const fields = {subject:"Missing supplies", kind:"Inquiry", priority:"High", assignee:responder.id};
  await assert.rejects(act(requester,"Create",{...fields,assignee:b.id}),/active user/);
  const {id} = await act(requester,"Create",fields);
  await assert.rejects(change(a,"tasks",false),/outstanding/);
  await assert.rejects(read(outsider,id),/unavailable/);
  await change(b,"tasks",true);
  b.moduleRevision++;
  await assert.rejects(read(b,id),/unavailable/);
  assert.deepEqual(await read(responder,"alerts"),{unread:1});
  await act(responder,"Seen",{id});
  assert.deepEqual(await read(responder,"alerts"),{unread:0});
  await act(responder,"Start",{id,revision:0});
  await assert.rejects(act(responder,"Submit",{id,revision:0,note:"Answer"}),/changed/);
  await act(responder,"Submit",{id,revision:1,note:"Answer"});
  await assert.rejects(act(responder,"Approve",{id,revision:2}),/cannot/);
  await assert.rejects(act(a,"Approve",{id,revision:2}),/cannot/);
  await act(requester,"Return",{id,revision:2,note:"Please clarify"});
  await act(responder,"Submit",{id,revision:3,note:"Updated answer"});
  await act(requester,"Approve",{id,revision:4});
  await change(a,"tasks",false);
  a.moduleRevision++;
  await assert.rejects(read(a,id),/disabled/);
  await change(a,"tasks",true);
  a.moduleRevision++;
  const result = await read(a,id);
  assert.ok("item" in result && result.item && result.history);
  assert.equal(result.item.status,"Closed");
  assert.equal(result.history.length,6);
  assert.match(result.item.no,/^WK-\d{4}-0001$/);
  await pg.close();
});
