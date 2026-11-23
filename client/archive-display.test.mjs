import test from 'node:test';
import assert from 'node:assert/strict';
import { createArchiveDisplay, familyIds, sortArchivedSessions } from './archive-display.ts';
const row = (id, parentAgentId = null, serverId = 'host', archivedAt = null) => ({ id, parentAgentId, serverId, archivedAt });
const job = (status='running') => ({id:'job',serverId:'host',rootId:'root',memberIds:['root','child','grand'],status});
test('archive hides the whole cached tree immediately without hiding other hosts or siblings', async () => {
  const sessions=[row('root'),row('child','root'),row('grand','child'),row('other'),row('child','root','remote')], store=createArchiveDisplay();
  let resolve;const gate=new Promise(r=>resolve=r);const work=store.stage(sessions[0],sessions,()=>gate);
  assert.deepEqual([...store.getSnapshot().hidden],['host:root','host:child','host:grand']);
  resolve(job());await work;assert.equal(store.getSnapshot().hidden.has('remote:child'),false);
});
test('new descendants remain hidden while background work runs and completion waits for directory catchup', async () => {
  const sessions=[row('root'),row('child','root')],store=createArchiveDisplay();
  await store.stage(sessions[0],sessions,async()=>job());
  store.reconcile([...sessions,row('new','child')]);assert(store.getSnapshot().hidden.has('host:new'));
  store.receive([job('completed')]);assert(store.getSnapshot().hidden.has('host:root'));
  store.reconcile([row('root',null,'host','done'),row('child','root','host','done'),row('grand','child','host','done')]);
  assert.equal(store.getSnapshot().hidden.size,0);
  // Restoring an archived session must not resurrect the old job's optimistic hiding.
  store.reconcile([row('root'), row('child', 'root')]); store.receive([job('completed')]);
  assert.equal(store.getSnapshot().hidden.size,0);
});
test('completed membership history does not keep a detached active child hidden', async () => {
  const root = row('root'), child = row('child', 'root'), store = createArchiveDisplay();
  await store.stage(root, [root, child], async () => job());
  store.reconcile([row('root', null, 'host', 'done'), row('child')]);
  store.receive([job('completed')]);
  assert.equal(store.getSnapshot().hidden.size, 0);
});
test('failed enqueue restores all rows and retains a concrete recovery error', async () => {
  const sessions=[row('root'),row('child','root')],store=createArchiveDisplay();
  await assert.rejects(store.stage(sessions[0],sessions,async()=>{throw Error('offline');}),/offline/);
  assert.equal(store.getSnapshot().hidden.size,0);assert.equal(store.getSnapshot().error,'offline');
  store.receive([job('failed')]);assert.equal(store.getSnapshot().hidden.size,0);
});
test('cycles stop before enqueue and parallel unrelated roots do not block each other', async () => {
  assert.throws(()=>familyIds(row('root','child'),[row('root','child'),row('child','root')]),/cycle/);
  const sessions=[row('root'),row('other')],store=createArchiveDisplay();let resolve;
  const first=store.stage(sessions[0],sessions,()=>new Promise(r=>resolve=r));
  await store.stage(sessions[1],sessions,async()=>({...job(),rootId:'other',memberIds:['other']}));
  assert(store.getSnapshot().hidden.has('host:other'));resolve(job());await first;
});
test('cancelled jobs restore visibility and discard removes them from the active set', async () => {
  const sessions=[row('root'),row('child','root')],store=createArchiveDisplay();
  await store.stage(sessions[0],sessions,async()=>job('running'));
  assert(store.getSnapshot().hidden.has('host:root'));
  store.receive([job('cancelled')]);
  assert.equal(store.getSnapshot().hidden.size,0);
  store.discard('host','root');
  assert.deepEqual(store.getSnapshot().jobs,[]);
});
test('sortArchivedSessions orders newest first and keeps missing timestamps stable', () => {
  const rows=[{id:'a',archivedAt:'2026-11-23T10:00:00Z'},{id:'b',archivedAt:'2026-11-23T12:00:00Z'},{id:'c',archivedAt:null}];
  assert.deepEqual(sortArchivedSessions(rows).map(r=>r.id),['b','a','c']);
  assert.deepEqual(rows.map(r=>r.id),['a','b','c']);
});
