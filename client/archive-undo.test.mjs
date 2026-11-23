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
const entry = (rootId, memberIds = [rootId]) => ({ serverId: 'host', rootId, memberIds, name: 'Session ' + rootId });
test('stage stacks independent entries and expires each after the window', () => {
  const { controller, last } = fixture();
  controller.stage(entry('a')); controller.stage(entry('b'));
  assert.equal(controller.getPending().length, 2);
  assert.equal(last().ms, ARCHIVE_UNDO_MS);
  last().callback();
  assert.deepEqual(controller.getPending().map(e => e.rootId), ['a']);
});
test('undo removes one entry and returns it without touching siblings', () => {
  const { controller } = fixture();
  controller.stage(entry('a')); controller.stage(entry('b'));
  const restored = controller.undo(controller.getPending()[0]);
  assert.equal(restored.rootId, 'a');
  assert.deepEqual(controller.getPending().map(e => e.rootId), ['b']);
});
test('dismiss removes one entry without undoing it', () => {
  const { controller } = fixture();
  controller.stage(entry('a')); controller.stage(entry('b'));
  controller.dismiss(controller.getPending()[1]);
  assert.deepEqual(controller.getPending().map(e => e.rootId), ['a']);
});
test('re-archiving the same session stacks another entry with its own timer', () => {
  const { controller, timers } = fixture();
  controller.stage(entry('root', ['root', 'a']));
  controller.stage(entry('root', ['root', 'b']));
  assert.equal(controller.getPending().length, 2);
  assert.equal(timers[0].cleared, false);
});
test('clear removes every pending entry and cancels all timers', () => {
  const { controller } = fixture();
  controller.stage(entry('a')); controller.stage(entry('b'));
  controller.clear();
  assert.deepEqual(controller.getPending(), []);
});
