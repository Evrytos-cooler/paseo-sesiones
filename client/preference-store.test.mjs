import test from 'node:test';
import assert from 'node:assert/strict';
import { createPreferenceStore } from './preference-store.ts';
const settle = () => new Promise(resolve => setImmediate(resolve));
function fixture() {
  let revision = 0, values = { pinned: ['favorite'], collapsed: { archived: true } };
  const writes = [], port = {
    read: async () => ({ revision: String(revision), values }),
    write: async (next, expected) => {
      writes.push(next);
      if (expected !== String(revision)) return { status: 'conflict' };
      values = next; revision++; return { status: 'saved', revision: String(revision), values };
    },
  };
  return { port, writes, remote: () => values, change: next => { values = next; revision++; } };
}
test('rapid toggles are optimistic and serialize without losing the last intent', async () => {
  const f = fixture(), store = createPreferenceStore(f.port);
  let release; const gate = new Promise(resolve => release = resolve), write = f.port.write;
  f.port.write = async (...args) => { await gate; return write(...args); };
  store.toggle('workspace'); assert.equal(store.getSnapshot().values.collapsed.workspace, true);
  await settle(); store.toggle('workspace'); store.toggle('project');
  release(); await store.refresh();
  assert.equal(f.remote().collapsed.workspace, false); assert.equal(f.remote().collapsed.project, true);
  assert.deepEqual(f.remote().pinned, ['favorite']); store.stop();
});
test('conflicting writes automatically rebase without erasing remote group changes', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture(), original = f.port.write; let once = true;
  f.port.write = async (...args) => {
    if (once) { once = false; f.change({ pinned: ['other'], collapsed: { remote: true } }); }
    return original(...args);
  };
  const store = createPreferenceStore(f.port); store.toggle('local'); await store.refresh();
  assert(store.getSnapshot().error); assert.equal(store.getSnapshot().values.collapsed.local, true);
  t.mock.timers.tick(500); await settle();
  assert.equal(f.remote().collapsed.remote, true); assert.equal(f.remote().collapsed.local, true);
  assert.deepEqual(f.remote().pinned, ['other']); assert.equal(store.getSnapshot().error, null); store.stop();
});
test('a failed initial read retains pending toggles and recovers without manual retry', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture(), read = f.port.read; let once = true;
  f.port.read = async () => { if (once) { once = false; throw Error('offline'); } return read(); };
  const store = createPreferenceStore(f.port); store.toggle('local'); await store.refresh();
  assert.equal(store.getSnapshot().values.collapsed.local, true);
  t.mock.timers.tick(500); await settle(); assert.equal(f.remote().collapsed.local, true); store.stop();
});
test('invalid writes stop automatic retries and preserve intents for explicit recovery', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture(), write = f.port.write; let invalid = true;
  f.port.write = (...args) => invalid ? Promise.resolve({ status: 'invalid', error: 'invalid document' }) : write(...args);
  const store = createPreferenceStore(f.port); store.toggle('local'); await store.refresh();
  assert.equal(store.getSnapshot().invalid, true); t.mock.timers.tick(60_000); await settle();
  assert.equal(f.writes.length, 0); invalid = false; await store.retry(); assert.equal(f.remote().collapsed.local, true); store.stop();
});
