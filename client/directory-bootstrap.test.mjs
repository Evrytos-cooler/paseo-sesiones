import test from 'node:test';
import assert from 'node:assert/strict';
import { createBootstrapDelivery } from './directory-bootstrap.ts';
test('synchronous owned snapshot replay never triggers a second bootstrap page load', () => {
  const calls=[], initial={entries:[1]}; const delivery=createBootstrapDelivery(initial,(snapshot,bootstrap)=>calls.push({snapshot,bootstrap}));
  delivery.snapshot(initial); delivery.finish();
  assert.equal(calls.length,1); assert.equal(calls[0].bootstrap,true);
  delivery.snapshot({entries:[2]}); assert.equal(calls.length,2); assert.equal(calls[1].bootstrap,false);
});
test('a non-replaying adapter still bootstraps once, and reconnect snapshots refresh normally', () => {
  const calls=[], delivery=createBootstrapDelivery(1,(snapshot,bootstrap)=>calls.push([snapshot,bootstrap]));
  delivery.finish(); delivery.finish(); delivery.snapshot(2);
  assert.deepEqual(calls,[[1,true],[2,false]]);
});
