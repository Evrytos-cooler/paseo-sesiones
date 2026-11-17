import test from 'node:test';
import assert from 'node:assert/strict';
import { createSharedSource } from './shared-source.ts';
test('many panels share one observation and cached state survives panel switching', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const source = createSharedSource([]); let starts = 0, stops = 0;
  const start = () => { starts++; return () => { stops++; }; };
  const releases = Array.from({ length: 30 }, () => source.retain(start));
  source.update(Array.from({ length: 650 }, (_, id) => id));
  assert.equal(starts, 1); releases.forEach(release => release());
  t.mock.timers.tick(1000); const release = source.retain(start); assert.equal(starts, 1);
  assert.equal(source.getSnapshot().length, 650); release(); t.mock.timers.tick(30_000);
  assert.equal(stops, 1); assert.equal(source.getSnapshot().length, 650); source.dispose();
});
test('release is idempotent and plugin cleanup cancels retained observations', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const source = createSharedSource(0); let stops = 0;
  const release = source.retain(() => () => stops++); release(); release(); source.dispose();
  t.mock.timers.tick(60_000); assert.equal(stops, 1);
});
