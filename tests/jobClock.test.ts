import test from "node:test";
import assert from "node:assert/strict";
import { jobClock } from "../src/server/jobClock.ts";

test("empty work sleeps until activity, pending work keeps its minute clock", async () => {
  const c = jobClock();
  let calls = 0;
  const check = async () => ++calls === 2;
  await c.tick(check);
  for (let i = 0; i < 30; i++) await c.tick(check);
  assert.equal(calls, 1);
  c.wake();
  await c.tick(check);
  await c.tick(check);
  await c.tick(check);
  assert.equal(calls, 3);
});

test("retry after failure and retain wake during a non-overlapping pass", async () => {
  const c = jobClock();
  await assert.rejects(c.tick(async () => { throw Error("database"); }));
  let calls = 0;
  const check = async () => { calls++; return false; };
  await c.tick(async () => {
    c.wake();
    await c.tick(check);
    assert.equal(calls, 0);
    return false;
  });
  await c.tick(check);
  assert.equal(calls, 1);
});
