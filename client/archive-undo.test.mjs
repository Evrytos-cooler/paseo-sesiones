import test from 'node:test';
import assert from 'node:assert/strict';
import { createArchiveUndoStore, ARCHIVE_UNDO_MS } from './archive-undo.ts';
function fixture() {
  const timers = [];
  const controller = createArchiveUndoStore({
    schedule: (callback, ms) => { const timer = { callback, ms, cleared: false }; timers.push(timer); return timer; },
    cancel: timer => { timer.cleared = true; },
  });
  const last = () => timers[timers.length - 1];
  return { controller, last, timers };
}
test('stage hides intent until the five-second window expires', () => {
  const { controller, last } = fixture();
  controller.stage({ serverId: 'host', rootId: 'root', memberIds: ['root', 'child'] });
  assert.equal(controller.getPending().length, 1);
  assert.equal(last().ms, ARCHIVE_UNDO_MS);
  last().callback();
  assert.deepEqual(controller.getPending(), []);
});
test('undo returns pending entries and clears the timer', () => {
  const { controller, last } = fixture();
  controller.stage({ serverId: 'host', rootId: 'a', memberIds: ['a'] });
  controller.stage({ serverId: 'host', rootId: 'b', memberIds: ['b'] });
  const entries = controller.undo();
  assert.deepEqual(entries.map(entry => entry.rootId), ['a', 'b']);
  assert.deepEqual(controller.getPending(), []);
  assert(last().cleared);
});
test('re-archiving the same root merges into one pending entry and restarts the window', () => {
  const { controller, timers } = fixture();
  controller.stage({ serverId: 'host', rootId: 'root', memberIds: ['root', 'a'] });
  controller.stage({ serverId: 'host', rootId: 'root', memberIds: ['root', 'b'] });
  assert.deepEqual(controller.getPending(), [{ serverId: 'host', rootId: 'root', memberIds: ['root', 'b'] }]);
  assert.equal(timers[0].cleared, true);
});
test('clear removes pending entries and cancels the timer', () => {
  const { controller, last } = fixture();
  controller.stage({ serverId: 'host', rootId: 'root', memberIds: ['root'] });
  controller.clear();
  assert.deepEqual(controller.getPending(), []);
  assert(last().cleared);
});
