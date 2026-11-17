import assert from 'node:assert/strict';
import test from 'node:test';
import { createSessionSelection } from './session-selection.ts';

test('all panel subscribers and a newly mounted panel see the last opened session', () => {
  const selection = createSessionSelection();
  const a = [], b = [];
  const unsubscribe = selection.subscribe(() => a.push(selection.getSnapshot()));
  selection.subscribe(() => b.push(selection.getSnapshot()));
  selection.select('host', 'first');
  selection.select('host', 'second');
  assert.deepEqual(a, ['host:first', 'host:second']);
  assert.deepEqual(b, a);
  assert.equal(selection.getSnapshot(), 'host:second');
  unsubscribe();
  selection.select('host', 'third');
  assert.equal(a.length, 2);
  assert.equal(b.at(-1), 'host:third');
});

test('identity includes host and opening the same agent does not notify twice', () => {
  const selection = createSessionSelection();
  let changes = 0;
  selection.subscribe(() => changes++);
  selection.select('one', 'agent');
  selection.select('one', 'agent');
  selection.select('two', 'agent');
  assert.equal(changes, 2);
  assert.equal(selection.getSnapshot(), 'two:agent');
});

test('separately evaluated host bundles share one client selection', async () => {
  const first = await import('./session-selection.ts?installation=one');
  const second = await import('./session-selection.ts?installation=two');
  assert.equal(first.sessionSelection, second.sessionSelection);
  let observed;
  const unsubscribe = second.sessionSelection.subscribe(() => {
    observed = second.sessionSelection.getSnapshot();
  });
  first.sessionSelection.select('remote-host', 'session');
  assert.equal(observed, 'remote-host:session');
  unsubscribe();
});
