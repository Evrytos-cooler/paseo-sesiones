import test from 'node:test';
import assert from 'node:assert/strict';
import { createDialogInitialFocus } from './dialog-initial-focus.ts';
function fixture(node) {
  const pending = new Set();
  const controller = createDialogInitialFocus({ schedule(work) { pending.add(work); return () => pending.delete(work); } });
  return { controller, pending, run() { const work = [...pending]; pending.clear(); work.forEach(fn => fn()); } };
}
test('waits for a visible input layout, then focuses once per frame until the element reports focused', () => {
  const calls=[],doc={activeElement:null},node={focus:()=>{calls.push('focus');doc.activeElement=node;},ownerDocument:doc,setSelectionRange:(a,b)=>calls.push([a,b])},f=fixture();
  f.controller.layout(300,44);assert.equal(f.pending.size,0);
  f.controller.attach(node,12);f.controller.layout(0,0);assert.equal(f.pending.size,0);
  f.controller.layout(300,44);f.controller.layout(300,44);assert.equal(f.pending.size,1);
  f.run();assert.deepEqual(calls,['focus',[0,12]]);
  f.run();assert.equal(f.pending.size,0,'stops when document.activeElement matches on next retry');
  f.controller.layout(300,80);f.run();assert.equal(calls.length,2);
});
test('native selection uses selection props and stops when isFocused reports true', () => {
  const calls=[],node={focus:()=>calls.push('focus'),isFocused:()=>false,setNativeProps:p=>calls.push(p)},f=fixture();
  f.controller.attach(node,4);f.controller.layout(300,44);f.run();
  assert.deepEqual(calls,['focus',{selection:{start:0,end:4}}]);
  assert.equal(f.pending.size,1);node.isFocused=()=>true;f.run();assert.equal(f.pending.size,0);
});
test('new empty names focus without selection mutation, retrying each frame', () => {
  const calls=[],doc={activeElement:null},node={focus:()=>{calls.push('focus');doc.activeElement=node;},ownerDocument:doc,setNativeProps:()=>assert.fail('no selection')},f=fixture();
  f.controller.attach(node);f.controller.layout(300,44);f.run();assert.deepEqual(calls,['focus']);
  f.run();assert.equal(f.pending.size,0);
});
test('successful autoFocus does not reset a caret or focus again', () => {
  for(const native of [false,true]){
    const node={focus:()=>assert.fail('already focused'),setSelectionRange:()=>assert.fail('selection'),isFocused:()=>native};node.ownerDocument={activeElement:node};
    const f=fixture();f.controller.attach(node,20);f.controller.layout(300,44);f.run();
  }
});
test('user typing or moving focus permanently cancels deferred autofocus', () => {
  const f=fixture();f.controller.attach({focus:()=>assert.fail('must not steal focus')},10);f.controller.layout(300,44);f.controller.interaction();f.run();f.controller.layout(400,44);f.controller.resume();assert.equal(f.pending.size,0);
});
test('detaching, hiding and closing remove pending work', () => {
  for(const stop of [f=>f.controller.attach(null),f=>f.controller.layout(0,0),f=>f.controller.dispose()]){
    const f=fixture();f.controller.attach({focus:()=>assert.fail('closed/hidden')});f.controller.layout(300,44);stop(f);assert.equal(f.pending.size,0);f.run();
  }
});
test('StrictMode-style effect replay resumes pending focus but not completed focus', () => {
  let calls=0,doc={activeElement:null};const node={focus:()=>{calls++;doc.activeElement=node;},ownerDocument:doc},f=fixture();
  f.controller.attach(node);f.controller.layout(300,44);f.controller.pause();assert.equal(f.pending.size,0);f.controller.resume();assert.equal(f.pending.size,1);
  f.run();assert.equal(calls,1);f.run();assert.equal(f.pending.size,0);
  f.controller.pause();f.controller.resume();f.run();assert.equal(calls,1,'completed focus is never replayed');
});
