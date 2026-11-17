import assert from 'node:assert/strict';
import test from 'node:test';
import { createDeferredDelete, UNDO_DELETE_MS } from './deferred-delete.ts';
function setup() {
  let callback, delay, cancelled = false;
  const queue = createDeferredDelete({now:()=>100, schedule:(fn,ms)=>{callback=fn;delay=ms;return 1;},cancel:()=>{cancelled=true;}});
  return {queue, expire:async()=>{callback();await new Promise(resolve=>setImmediate(resolve));}, delay:()=>delay, cancelled:()=>cancelled};
}
const a={clave:'mac:a'}, b={clave:'mac:b'};
test('delete hides immediately but sends no destructive request before expiry', async()=>{
  const h=setup(), calls=[];
  h.queue.stage([a], async item=>{calls.push(item.clave);});
  assert.deepEqual(calls,[]);assert(h.queue.getSnapshot().hidden.has(a.clave));
  assert.equal(h.delay(),UNDO_DELETE_MS);assert.equal(h.queue.getSnapshot().expiresAt,5100);
  await h.expire();assert.deepEqual(calls,[a.clave]);assert.equal(h.queue.getSnapshot().pending.length,0);
  assert(h.queue.getSnapshot().hidden.has(a.clave));
});
test('undo cancels timer, restores exact batch and stale callback cannot delete',async()=>{
  const h=setup(), calls=[];h.queue.stage([a,b],async item=>{calls.push(item);});
  h.queue.undo();assert(h.cancelled());assert.equal(h.queue.getSnapshot().hidden.size,0);
  await h.expire();assert.deepEqual(calls,[]);
});
test('batch partial failure restores only failed IDs and reports error without retry',async()=>{
  const h=setup(), calls=[];h.queue.stage([a,b],async item=>{calls.push(item.clave);if(item===a)throw Error('offline');});
  await h.expire();assert.deepEqual(calls,[a.clave,b.clave]);
  assert(!h.queue.getSnapshot().hidden.has(a.clave));assert(h.queue.getSnapshot().hidden.has(b.clave));
  assert.deepEqual(h.queue.getSnapshot().errors,['offline']);h.queue.clearErrors();assert.deepEqual(h.queue.getSnapshot().errors,[]);
});
test('duplicate rows and repeated clicks cannot submit the same delete twice',async()=>{
  const h=setup(), calls=[];h.queue.stage([a,a],async item=>{calls.push(item.clave);});
  assert.equal(h.queue.stage([a],async()=>{}),false);
  await h.expire();assert.deepEqual(calls,[a.clave]);assert.equal(h.queue.stage([a],async()=>{}),false);
});
test('undo after expiry cannot restore a deletion already submitted',async()=>{
  const h=setup();let finish;h.queue.stage([a],()=>new Promise(resolve=>{finish=resolve;}));
  await h.expire();h.queue.undo();assert(h.queue.getSnapshot().hidden.has(a.clave));finish();
});
test('host-qualified keys prevent a same-ID session on another host from disappearing',()=>{
  const h=setup();h.queue.stage([{clave:'mac:a'}],async()=>{});
  assert(!h.queue.getSnapshot().hidden.has('windows:a'));h.queue.undo();
});

test('consecutive deletes merge, renew five seconds and ignore the cancelled timer',async()=>{
  let now=0;const timers=[],calls=[];
  const queue=createDeferredDelete({now:()=>now,schedule:(fn,delay)=>{timers.push({fn,delay});return timers.length;},cancel:()=>{}});
  queue.stage([a],async item=>{calls.push('first:'+item.clave);});
  now=3000;queue.stage([b],async item=>{calls.push('second:'+item.clave);});
  assert.equal(queue.getSnapshot().expiresAt,8000);assert.equal(queue.getSnapshot().pending.length,2);
  assert(timers.every(timer=>timer.delay===5000));
  timers[0].fn();await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(calls,[]);
  timers[1].fn();await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(calls,['first:mac:a','second:mac:b']);
});
test('one Undo restores every merged deletion without invoking any callback',async()=>{
  const timers=[],calls=[];const queue=createDeferredDelete({now:()=>0,schedule:fn=>{timers.push(fn);return timers.length;},cancel:()=>{}});
  queue.stage([a],async()=>{calls.push('a');});queue.stage([b],async()=>{calls.push('b');});queue.undo();
  for(const fn of timers)fn();await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,[]);assert.equal(queue.getSnapshot().hidden.size,0);
});
test('a failed expired batch does not discard a new pending undo toast',async()=>{
  const timers=[];let fail;
  const queue=createDeferredDelete({now:()=>0,schedule:fn=>{timers.push(fn);return timers.length;},cancel:()=>{}});
  queue.stage([a],()=>new Promise((resolve,reject)=>{fail=reject;}));timers[0]();
  queue.stage([b],async()=>{});fail(Error('offline'));await new Promise(resolve=>setImmediate(resolve));
  assert.equal(queue.getSnapshot().pending[0].clave,b.clave);assert(!queue.getSnapshot().hidden.has(a.clave));queue.undo();
});
