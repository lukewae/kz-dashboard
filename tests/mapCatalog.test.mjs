import test from "node:test";
import assert from "node:assert/strict";
import { createMapCatalog } from "../src/lib/providers/mapCatalog.ts";

function catalog(size) {
  return Array.from({ length: size }, (_, id) => ({
    id, name: "map_" + id, courses: [], state: id === 2 ? "invalid" : "approved",
  }));
}

test("reads all pages before filtering and shares refreshes after a drop", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: 1 });
  let rows = catalog(100);
  const offsets = [];
  const read = createMapCatalog(async (offset, limit) => {
    offsets.push(offset);
    return { total: rows.length, values: rows.slice(offset, offset + limit) };
  });
  assert.equal((await read()).length, 99);
  rows = catalog(115);
  assert.equal((await read()).length, 99);
  t.mock.timers.tick(60_000);
  const [a, b] = await Promise.all([read(), read()]);
  assert.equal(a.length, 114);
  assert.equal(a.at(-1).id, 114);
  assert.equal(a, b);
  assert.equal(await read(), a);
  assert.deepEqual(offsets, [0, 0, 100]);
});

test("keeps the previous snapshot on a broken second page and retries", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: 1 });
  const warn = t.mock.method(console, "warn", () => {});
  let rows = catalog(101);
  let broken = false;
  const read = createMapCatalog(async (offset, limit) => ({
    total: rows.length,
    values: broken && offset ? [] : rows.slice(offset, offset + limit),
  }));
  const original = await read();
  rows = catalog(102);
  broken = true;
  t.mock.timers.tick(60_000);
  assert.equal(await read(), original);
  assert.equal(warn.mock.callCount(), 1);
  broken = false;
  t.mock.timers.tick(10_000);
  assert.equal((await read()).at(-1).id, 101);
});

test("rejects repeated pages instead of looping or caching duplicates", async () => {
  const read = createMapCatalog(async () => ({ total: 120, values: catalog(100) }));
  await assert.rejects(read, /duplicate/);
});
