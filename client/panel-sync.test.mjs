import assert from "node:assert/strict";
import test from "node:test";
import { createPanelSync } from "./panel-sync.ts";

function client(ids = ["a", "b", "c"]) {
  const opened = [];
  return { opened, list: async () => ({ entries: ids.map(id => ({ id })), pageInfo: { hasMore: false, nextCursor: null } }), open: id => opened.push(id) };
}

test("adds Sessions to every workspace and restores the starting workspace last", async () => {
  const host = client();
  const sync = createPanelSync(host);
  assert.deepEqual(await sync.run("b"), { total: 3, synced: 3, failed: [] });
  assert.deepEqual(host.opened, ["a", "c", "b"]);
});

test("does not reopen already synchronized panels on remount", async () => {
  const host = client();
  const sync = createPanelSync(host);
  await sync.run("a");
  host.opened.length = 0;
  await sync.run("b");
  assert.deepEqual(host.opened, []);
});

test("reads every workspace page and deduplicates IDs", async () => {
  const host = client();
  host.list = async cursor => cursor
    ? { entries: [{ id: "b" }, { id: "c" }], pageInfo: { hasMore: false, nextCursor: null } }
    : { entries: [{ id: "a" }, { id: "b" }], pageInfo: { hasMore: true, nextCursor: "next" } };
  const result = await createPanelSync(host).run("a");
  assert.equal(result.synced, 3);
  assert.deepEqual(host.opened, ["b", "c", "a"]);
});

test("reports failures, restores origin, and retries only unfinished workspaces", async () => {
  const host = client();
  let unavailable = true;
  host.open = id => { if (id === "b" && unavailable) throw new Error("Not cached yet"); host.opened.push(id); };
  const sync = createPanelSync(host);
  assert.deepEqual(await sync.run("a"), { total: 3, synced: 2, failed: ["b"] });
  unavailable = false;
  host.opened.length = 0;
  assert.deepEqual(await sync.run("a"), { total: 3, synced: 3, failed: [] });
  assert.deepEqual(host.opened, ["b", "a"]);
});

test("shares an in-flight sync between panel mounts", async () => {
  const host = client();
  const sync = createPanelSync(host);
  await Promise.all([sync.run("a"), sync.run("b")]);
  assert.deepEqual(host.opened, ["a", "c", "b"]);
});

test("teardown prevents pending responses from changing client navigation", async () => {
  const host = client();
  let resolve;
  host.list = () => new Promise(done => { resolve = done; });
  const sync = createPanelSync(host);
  const pending = sync.run("a");
  sync.dispose();
  resolve({ entries: [{ id: "a" }], pageInfo: { hasMore: false, nextCursor: null } });
  await pending;
  assert.deepEqual(host.opened, []);
});

test("does not navigate if the user leaves Sessions while the list is loading", async () => {
  const host = client();
  let resolve;
  let mounted = true;
  host.list = () => new Promise(done => { resolve = done; });
  const sync = createPanelSync(host);
  const pending = sync.run("a", () => mounted);
  mounted = false;
  resolve({ entries: [{ id: "a" }, { id: "b" }], pageInfo: { hasMore: false, nextCursor: null } });
  assert.equal((await pending).cancelled, true);
  assert.deepEqual(host.opened, []);
});
