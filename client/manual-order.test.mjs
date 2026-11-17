import test from "node:test";
import assert from "node:assert/strict";
import {
  mergeOrder,
  moveItem,
  orderItems,
  createOrderStore,
  groupKey,
} from "./manual-order.ts";
test("snapshots and activity changes preserve custom order, new sessions go first", () => {
  assert.deepEqual(mergeOrder(["b", "a"], ["a", "b"], "start"), ["b", "a"]);
  assert.deepEqual(mergeOrder(["b", "a"], ["a", "new", "b"], "start"), [
    "new",
    "b",
    "a",
  ]);
  assert.deepEqual(mergeOrder(undefined, ["b", "a"], "start"), ["b", "a"]);
  assert.deepEqual(mergeOrder(["b", "a"], ["a", "new", "b"], "end"), [
    "b",
    "a",
    "new",
  ]);
  assert.deepEqual(
    orderItems(
      [{ id: "a" }, { id: "b" }, { id: "new" }],
      ["b", "a"],
      (v) => v.id,
      "start",
    ).map((v) => v.id),
    ["new", "b", "a"],
  );
});
test("moving one item preserves all other positions, unknown IDs and duplicate IDs are safe", () => {
  assert.deepEqual(moveItem(["a", "hidden", "b", "c"], "c", "a", "before"), [
    "c",
    "a",
    "hidden",
    "b",
  ]);
  assert.deepEqual(moveItem(["a", "b", "c"], "a", "c", "after"), [
    "b",
    "c",
    "a",
  ]);
  assert.deepEqual(moveItem(["a", "b"], "missing", "a", "before"), ["a", "b"]);
  assert.deepEqual(mergeOrder(["a", "a", "old"], ["b", "a", "b"], "start"), [
    "b",
    "a",
    "old",
  ]);
  assert.notEqual(
    groupKey("sessions", "h", "w"),
    groupKey("sessions", "other", "w"),
  );
});
const makePort = () => {
  let doc = { groups: { g: ["a", "b"] } };
  let revision = 1;
  return {
    read: async () => ({
      values: structuredClone(doc),
      revision: String(revision),
    }),
    write: async (values, rev) => {
      if (rev !== String(revision)) return { status: "conflict" };
      doc = structuredClone(values);
      return { status: "saved", values: doc, revision: String(++revision) };
    },
    external(groups) {
      doc = { groups };
      revision++;
    },
    get: () => doc,
  };
};
test("order store persists a baseline, serializes moves and rejects cross-group drops", async () => {
  const port = makePort();
  const store = createOrderStore(port);
  await store.refresh();
  store.ensure([{ key: "g", ids: ["b", "a", "new"], placement: "start" }]);
  assert.deepEqual(store.getSnapshot().groups.g, ["new", "a", "b"]);
  store.move("g", "b", "a", "before");
  store.move("g", "new", "a", "after");
  await store.flush();
  assert.deepEqual(port.get().groups.g, ["b", "a", "new"]);
  store.move("different", "b", "a", "before");
  await store.flush();
  assert.equal(port.get().groups.different, undefined);
  store.dispose();
});
test("conflicts rebase operations onto another clients order without losing unrelated parents", async () => {
  const port = makePort();
  const store = createOrderStore(port);
  await store.refresh();
  port.external({ g: ["b", "a", "remote"], other: ["keep"] });
  store.ensure([{ key: "g", ids: ["a", "b", "local"], placement: "start" }]);
  await store.flush();
  assert.deepEqual(port.get().groups.g, ["local", "b", "a", "remote"]);
  assert.deepEqual(port.get().groups.other, ["keep"]);
  store.dispose();
});
test("save failure remains visible and retry saves pending changes instead of dropping them", async () => {
  const port = makePort();
  let fail = true;
  const store = createOrderStore({
    ...port,
    write: async (...args) => {
      if (fail) throw new Error("offline");
      return port.write(...args);
    },
  });
  await store.refresh();
  store.move("g", "b", "a", "before");
  await store.flush();
  assert.match(store.getSnapshot().error, /offline/);
  assert.deepEqual(store.getSnapshot().groups.g, ["b", "a"]);
  fail = false;
  await store.retry();
  assert.equal(store.getSnapshot().error, null);
  assert.deepEqual(port.get().groups.g, ["b", "a"]);
  store.dispose();
});
test("partial inventories and removed parents never erase saved sibling positions", async () => {
  const port = makePort();
  const store = createOrderStore(port);
  await store.refresh();
  store.ensure([{ key: "g", ids: ["b"], placement: "start" }]);
  await store.flush();
  assert.deepEqual(port.get().groups.g, ["a", "b"]);
  store.dispose();
});
test("unmount/remount lifecycle resumes without permanently disabling ordering", async () => {
  const port = makePort();
  const store = createOrderStore(port);
  await store.refresh();
  store.dispose();
  store.resume();
  await store.refresh();
  store.move("g", "b", "a", "before");
  await store.flush();
  assert.deepEqual(port.get().groups.g, ["b", "a"]);
  store.dispose();
});
test("a refresh already in flight cannot overwrite a move with an old revision", async () => {
  const port = makePort();
  let release;
  let hold = false;
  const store = createOrderStore({
    ...port,
    read: async () => {
      const snapshot = await port.read();
      if (hold)
        await new Promise((resolve) => {
          release = resolve;
        });
      return snapshot;
    },
  });
  await store.refresh();
  hold = true;
  const refresh = store.refresh();
  await new Promise((resolve) => setImmediate(resolve));
  store.move("g", "b", "a", "before");
  release();
  await refresh;
  await store.flush();
  assert.deepEqual(store.getSnapshot().groups.g, ["b", "a"]);
  assert.deepEqual(port.get().groups.g, ["b", "a"]);
  store.dispose();
});
test("navigation while saving still drains every accepted move", async () => {
  const port = makePort();
  port.external({ g: ["a", "b", "c"] });
  let release;
  let hold = true;
  const store = createOrderStore({
    ...port,
    write: async (...args) => {
      if (hold) {
        hold = false;
        await new Promise((resolve) => {
          release = resolve;
        });
      }
      return port.write(...args);
    },
  });
  await store.refresh();
  store.move("g", "b", "a", "before");
  store.move("g", "c", "a", "before");
  store.dispose();
  release();
  await store.flush();
  assert.deepEqual(port.get().groups.g, ["b", "c", "a"]);
});

test('a migrated session can be placed first even when its old saved position is retained', async () => {
  const { prependItem } = await import('./manual-order.ts');
  assert.deepEqual(prependItem(['a','old','b'],'old'),['old','a','b']);
  assert.deepEqual(prependItem(['a','b'],'new'),['new','a','b']);
});

test('retry is single-flight and rebases pending moves onto the latest remote document',async()=>{
 const port=makePort();let fail=true,hold=false,release,reads=0;
 const store=createOrderStore({...port,read:async()=>{reads++;const result=await port.read();if(hold)await new Promise(resolve=>release=resolve);return result;},write:async(...args)=>{if(fail)throw Error('offline');return port.write(...args);}});
 await store.refresh();store.move('g','b','a','before');await store.flush();assert(store.getSnapshot().error);
 port.external({g:['a','remote','b'],other:['keep']});fail=false;hold=true;const before=reads;const first=store.retry();await new Promise(resolve=>setImmediate(resolve));assert.equal(store.getSnapshot().retrying,true);const second=store.retry();
 assert.equal(reads,before+1);release();await Promise.all([first,second]);await store.flush();assert.equal(reads,before+1);assert.deepEqual(port.get().groups,{g:['b','a','remote'],other:['keep']});assert.equal(store.getSnapshot().retrying,false);assert.equal(store.getSnapshot().error,null);store.dispose();
});
test('retry read blocks queued writes until the refreshed revision is available',async()=>{
 const port=makePort();let fail=true,hold=false,release;const writes=[];
 const store=createOrderStore({...port,read:async()=>{const result=await port.read();if(hold)await new Promise(resolve=>release=resolve);return result;},write:async(...args)=>{writes.push(args[1]);if(fail)throw Error('offline');return port.write(...args);}});
 await store.refresh();store.move('g','b','a','before');await store.flush();fail=false;port.external({g:['a','b','remote'],other:['keep']});hold=true;const retry=store.retry();await new Promise(resolve=>setImmediate(resolve));const before=writes.length;
 store.prepend('g','local');assert.equal(writes.length,before);release();await retry;await store.flush();assert.deepEqual(port.get().groups.g,['local','b','a','remote']);assert.deepEqual(port.get().groups.other,['keep']);store.dispose();
});

test('exhausted conflicts keep pending changes and explicit retry succeeds with the current revision',async()=>{
 const port=makePort();let conflicts=true;
 const store=createOrderStore({...port,write:async(...args)=>conflicts?{status:'conflict'}:port.write(...args)});
 await store.refresh();store.move('g','b','a','before');await store.flush();assert.match(store.getSnapshot().error,/Order changed on another client/);
 conflicts=false;port.external({g:['a','b','remote'],other:['keep']});await store.retry();assert.equal(store.getSnapshot().error,null);assert.deepEqual(port.get().groups,{g:['b','a','remote'],other:['keep']});store.dispose();
});
test('failed retry reads retain the pending operation and allow another manual retry',async()=>{
 const port=makePort();let offline=true,readFail=false;
 const store=createOrderStore({...port,read:async()=>{if(readFail)throw Error('read unavailable');return port.read();},write:async(...args)=>{if(offline)throw Error('offline');return port.write(...args);}});
 await store.refresh();store.move('g','b','a','before');await store.flush();offline=false;readFail=true;await store.retry();assert.match(store.getSnapshot().error,/read unavailable/);assert.equal(store.getSnapshot().retrying,false);assert.deepEqual(store.getSnapshot().groups.g,['b','a']);readFail=false;await store.retry();assert.deepEqual(port.get().groups.g,['b','a']);assert.equal(store.getSnapshot().error,null);store.dispose();
});
