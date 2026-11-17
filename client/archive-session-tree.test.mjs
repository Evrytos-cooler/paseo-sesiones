import assert from 'node:assert/strict';
import test from 'node:test';
import { archiveSessionTree, stopArchiveRetries } from './archive-session-tree.ts';
const row=(id,parent=null,archivedAt=null)=>({id,archivedAt,labels:parent?{'paseo.parent-agent-id':parent}:{}});
function fixture(rows,{gate,fail=[],pageSize=100}={}){
 const calls=[],finished=[],pages=[];
 const api={agents:{list:async options=>{pages.push(options);const offset=Number(options.page?.cursor??0);return{entries:rows.slice(offset,offset+pageSize).map(agent=>({agent})),pageInfo:{hasMore:offset+pageSize<rows.length,nextCursor:String(offset+pageSize)}};},ref:id=>({archive:async()=>{calls.push(id);if(gate)await gate(id);if(fail.includes(id))throw Error('simulated');rows.find(r=>r.id===id).archivedAt='done';finished.push(id);return{archivedAt:'done'};}})}};return{api,calls,finished,pages};
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));
test('archives deepest descendants first and the selected target last, across archived intermediates',async()=>{
 const f=fixture([row('root'),row('child','root'),row('already','root','old'),{...row('grand','already'),workspaceId:'other'},row('other')],{pageSize:2});await archiveSessionTree('mac','root',f.api);
 assert.deepEqual(f.finished,['grand','child','root']);assert(f.pages.every(p=>p.includeBackground&&p.filter.includeArchived));
});
test('waits for child completion before sending the target archive',async()=>{
 let release;const wait=new Promise(resolve=>release=resolve);const f=fixture([row('root'),row('child','root')],{gate:async id=>{if(id==='child')await wait;}});
 const work=archiveSessionTree('wait-host','root',f.api);await settle();assert.deepEqual(f.calls,['child']);assert.deepEqual(f.finished,[]);release();await work;assert.deepEqual(f.finished,['child','root']);
});
test('child failure retries automatically with capped backoff and skips completed descendants',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const rows=[row('root'),row('good','root'),row('bad','root')],fail=['bad'],f=fixture(rows,{fail});
 const work=archiveSessionTree('failure-host','root',f.api);await settle();
 assert.equal(rows[0].archivedAt,null);assert.deepEqual([...f.calls].sort(),['bad','good']);
 for(const delay of [1000,2000,4000,8000,16000,30000,30000]){
   const before=f.calls.length;t.mock.timers.tick(delay-1);await settle();assert.equal(f.calls.length,before);
   t.mock.timers.tick(1);await settle();assert.equal(f.calls.length,before+1);assert.equal(rows[0].archivedAt,null);
 }
 fail.length=0;t.mock.timers.tick(30000);await work;
 assert.equal(f.calls.filter(id=>id==='good').length,1);assert.equal(f.calls.at(-1),'root');
});
test('new children discovered during archiving are handled automatically before the target',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const rows=[row('root'),row('child','root')];let added=false;
 const f=fixture(rows,{gate:async id=>{if(id==='child'&&!added){added=true;rows.push(row('new','root'));}}});
 const work=archiveSessionTree('new-host','root',f.api);await settle();assert(!f.calls.includes('root'));
 t.mock.timers.tick(1000);await work;assert.deepEqual(f.calls,['child','new','root']);
});
test('reconnect reacquires the API and retries reads and the target without repeating completed children',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const rows=[row('root'),row('child','root')],f=fixture(rows);let lookups=0,failTarget=true;
 const original=f.api.agents.ref;
 f.api.agents.ref=id=>({archive:async()=>{if(id==='root'&&failTarget){failTarget=false;throw Error('lost response');}return original(id).archive();}});
 const work=archiveSessionTree('reconnect-host','root',()=>{lookups++;if(lookups===1)throw Error('offline');return f.api;});
 await settle();assert.deepEqual(f.calls,[]);t.mock.timers.tick(1000);await settle();assert.deepEqual(f.calls,['child']);
 t.mock.timers.tick(2000);await work;assert.equal(lookups,3);assert.deepEqual(f.calls,['child','root']);
});
test('lost archive acknowledgement uses the next snapshot instead of duplicating the successful operation',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const rows=[row('root'),row('child','root')],f=fixture(rows);let once=true;
 const original=f.api.agents.ref;f.api.agents.ref=id=>({archive:async()=>{await original(id).archive();if(id==='child'&&once){once=false;throw Error('ack lost');}}});
 const work=archiveSessionTree('ack-host','root',f.api);await settle();t.mock.timers.tick(1000);await work;assert.deepEqual(f.calls,['child','root']);
});
test('plugin cleanup cancels waiting retries immediately and prevents any later parent archive',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const rows=[row('root'),row('child','root')],f=fixture(rows,{fail:['child']});
 const work=archiveSessionTree('cleanup-host','root',f.api);const rejected=assert.rejects(work,/停止/);await settle();stopArchiveRetries();await rejected;
 t.mock.timers.tick(60000);await settle();assert.deepEqual(f.calls,['child']);assert.equal(rows[0].archivedAt,null);
});
test('cleanup during an in-flight child allows it to settle but never archives the parent',async()=>{
 let release;const wait=new Promise(resolve=>release=resolve);const f=fixture([row('root'),row('child','root')],{gate:async()=>wait});
 const work=archiveSessionTree('inflight-cleanup','root',f.api);const rejected=assert.rejects(work,/停止/);await settle();stopArchiveRetries();release();await rejected;assert.deepEqual(f.calls,['child']);
});
test('duplicate calls coalesce while same IDs on different hosts stay independent',async()=>{
 let release;const wait=new Promise(resolve=>release=resolve);const a=fixture([row('root'),row('child','root')],{gate:async id=>{if(id==='child')await wait;}}),b=fixture([row('root')]);const first=archiveSessionTree('host-a','root',a.api),same=archiveSessionTree('host-a','root',a.api);await archiveSessionTree('host-b','root',b.api);assert.deepEqual(b.calls,['root']);release();await Promise.all([first,same]);assert.deepEqual(a.calls,['child','root']);
});
test('cyclic parentage never archives the target',async()=>{
 const f=fixture([row('root','loop'),row('loop','root')]);await assert.rejects(archiveSessionTree('cycle','root',f.api),/父子关系/);assert.deepEqual(f.calls,[]);
});
test('an incomplete directory is retried automatically before any archive is sent',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=fixture([row('root'),row('child','root')]);let broken=true;
 const list=f.api.agents.list;f.api.agents.list=options=>broken?Promise.resolve({entries:[],pageInfo:{hasMore:true,nextCursor:null}}):list(options);
 const work=archiveSessionTree('directory-recovery','root',f.api);await settle();assert.deepEqual(f.calls,[]);broken=false;t.mock.timers.tick(1000);await work;assert.deepEqual(f.calls,['child','root']);
});
test('a genuinely missing target stops without archiving unrelated sessions',async()=>{
 const f=fixture([row('other')]);await assert.rejects(archiveSessionTree('missing-host','root',f.api),/不可用/);assert.deepEqual(f.calls,[]);
});
const waitForImmediate=async(predicate,guard=1000)=>{
 for(let i=0;i<guard;i++){if(predicate())return;await new Promise(resolve=>setImmediate(resolve));}
 throw new Error('condition not reached');
};
test('same-layer descendants run concurrently but never more than four requests per host',async()=>{
 const children=Array.from({length:5},(_,i)=>row(`c${i}`,'root'));
 const f=fixture([row('root'),...children]);let active=0,maxActive=0;const gates=[];
 const original=f.api.agents.ref;
 f.api.agents.ref=id=>({archive:async()=>{
   active++;maxActive=Math.max(maxActive,active);
   if(id!=='root')await new Promise(resolve=>gates.push(resolve));
   active--;
   return original(id).archive();
 }});
 const work=archiveSessionTree('concurrent-host','root',f.api);
 await waitForImmediate(()=>maxActive===4);
 assert.equal(maxActive,4);assert.equal(active,4);assert.equal(f.calls.includes('root'),false);
 // Keep flushing: the fifth sibling only registers its gate after a slot frees.
 let settled=false;work.finally(()=>{settled=true;});
 const drain=async()=>{while(!settled){while(gates.length)gates.shift()();await new Promise(r=>setImmediate(r));}};
 await drain();
 await work;
 assert.equal(f.calls.at(-1),'root');assert.equal(new Set(f.calls).size,6);
});
test('nested trees started together dedupe their overlapping archive requests',async()=>{
 // b is both a root and a descendant of a; both trees also want c.
 const f=fixture([row('a'),row('b','a'),row('c','b')]);
 const first=archiveSessionTree('nested-host','a',f.api);
 const second=archiveSessionTree('nested-host','b',f.api);
 await Promise.all([first,second]);
 for(const id of ['a','b','c'])assert.equal(f.calls.filter(call=>call===id).length,1,`${id} archived once`);
 assert.deepEqual([...new Set(f.calls)].sort(),['a','b','c']);
});
