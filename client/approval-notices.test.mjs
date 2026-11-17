import test from 'node:test';
import assert from 'node:assert/strict';
import { createApprovalNotices, approvalChoices } from './approval-notices.ts';
const request=(id='r',kind='tool',extra={})=>({id,kind,name:'shell',provider:'codex',description:'Run command',...extra});
const agent=(pendingPermissions=[request()],extra={})=>({id:'a',title:'Task A',pendingPermissions,...extra});
const ref=(pendingPermissions=[request()],extra={})=>({refresh:async()=>({agent:agent(pendingPermissions)}),respondToPermission:async()=>{},...extra});
test('new requests notify once across repeated snapshots, panel remounts and dismissals',()=>{
 const s=createApprovalNotices();s.upsert('mac','Mac',agent());assert.equal(s.getSnapshot().length,1);
 const key=s.getSnapshot()[0].key;s.upsert('mac','Mac',agent());assert.equal(s.getSnapshot().length,1);
 s.dismiss(key);s.upsert('mac','Mac',agent());assert.equal(s.getSnapshot().length,0);
 s.upsert('mac','Mac',agent([request('next')]));assert.equal(s.getSnapshot()[0].request.id,'next');
});
test('partial snapshots preserve pending; resolution, removal, internal and archive clear notices',()=>{
 for(const finish of [s=>s.upsert('mac','Mac',agent([])),s=>s.remove('mac','a'),s=>s.upsert('mac','Mac',agent(undefined,{internal:true})),s=>s.upsert('mac','Mac',agent(undefined,{archivedAt:'now'}))]){
 const s=createApprovalNotices();s.upsert('mac','Mac',agent());s.upsert('mac','Mac',{id:'a',title:'Rename'});assert.equal(s.getSnapshot()[0].title,'Rename');finish(s);assert.equal(s.getSnapshot().length,0);
 }
});
test('host identity isolates identical agent and request IDs; full snapshot reconciles missing agents',()=>{
 const s=createApprovalNotices();s.upsert('mac','Mac',agent());s.upsert('win','Windows',agent());assert.equal(s.getSnapshot().length,2);
 s.replaceHost('mac','Mac',[]);assert.equal(s.getSnapshot()[0].serverId,'win');
});
test('question/custom actions are not reduced to a generic allow and labels retain their meaning',()=>{
 assert.deepEqual(approvalChoices(request('q','question')),[]);
 assert.deepEqual(approvalChoices(request()).map(x=>x.response),[{behavior:'allow'},{behavior:'deny'}]);
 assert.deepEqual(approvalChoices(request('p','plan',{actions:[{id:'implement',label:'Implement plan',behavior:'allow'},{id:'no',label:'Stay in plan',behavior:'deny'}]})).map(x=>x.response),[{behavior:'allow',selectedActionId:'implement'},{behavior:'deny',selectedActionId:'no'}]);
});
test('approval rechecks latest request, sends exact action to correct session and prevents double submit',async()=>{
 const s=createApprovalNotices();const r=request('p','plan',{actions:[{id:'go',label:'Implement',behavior:'allow'}]});s.upsert('win','Windows',agent([r]));const n=s.getSnapshot()[0];let release,calls=[];
 const api=ref([r],{respondToPermission:async value=>{calls.push(value);await new Promise(resolve=>{release=resolve;});}});
 const first=s.respond(n.key,{behavior:'allow',selectedActionId:'go'},api);await new Promise(resolve=>setImmediate(resolve));await s.respond(n.key,{behavior:'allow',selectedActionId:'go'},api);assert.equal(calls.length,1);release();await first;
 assert.deepEqual(calls,[{requestId:'p',response:{behavior:'allow',selectedActionId:'go'}}]);assert.equal(s.getSnapshot().length,0);
});
test('resolved or changed requests are not approved; failure remains retryable with an error',async()=>{
 const s=createApprovalNotices();s.upsert('mac','Mac',agent());let calls=0;let n=s.getSnapshot()[0];await s.respond(n.key,{behavior:'allow'},ref([],{respondToPermission:async()=>{calls++;}}));assert.equal(calls,0);assert.equal(s.getSnapshot().length,0);
 s.upsert('mac','Mac',agent([request('new')]));n=s.getSnapshot()[0];await s.respond(n.key,{behavior:'allow'},ref([request('new')],{respondToPermission:async()=>{throw Error('offline');}}));assert.equal(s.getSnapshot()[0].busy,false);assert.ok(s.getSnapshot()[0].error);
 const r=request('custom','plan',{actions:[{id:'different',label:'Other choice',behavior:'allow'}]});s.upsert('mac','Mac',agent([r]));await s.respond(s.getSnapshot()[0].key,{behavior:'allow',selectedActionId:'old'},ref([r],{respondToPermission:async()=>{calls++;}}));assert.equal(calls,0);
});
test('changed request content with the same ID must be reviewed before approval',async()=>{
 const s=createApprovalNotices();s.upsert('mac','Mac',agent([request('same','tool',{input:{command:'pwd'}})]));let calls=0;
 await s.respond(s.getSnapshot()[0].key,{behavior:'allow'},ref([request('same','tool',{input:{command:'rm file'}})],{respondToPermission:async()=>{calls++;}}));
 assert.equal(calls,0);assert.equal(s.getSnapshot()[0].request.input.command,'rm file');assert.ok(s.getSnapshot()[0].error);
});
test('equivalent request objects with a different property order do not block approval',async()=>{
 const s=createApprovalNotices(),r=request('order','tool',{input:{command:'pwd',cwd:'/repo'},metadata:{a:1,b:2}});s.upsert('mac','Mac',agent([r]));let calls=0;
 const reordered={metadata:{b:2,a:1},input:{cwd:'/repo',command:'pwd'},description:r.description,provider:r.provider,name:r.name,kind:r.kind,id:r.id};
 await s.respond(s.getSnapshot()[0].key,{behavior:'allow'},ref([reordered],{respondToPermission:async()=>{calls++;}}));assert.equal(calls,1);
});
test('permission transport is not success until a fresh snapshot confirms removal',async()=>{
 const {confirmPermissionResponse}=await import('./approval-notices.ts');let sends=0,reads=0;
 await confirmPermissionResponse({respondToPermission:async()=>{sends++;},refresh:async()=>({agent:agent(++reads<3?[request()]:[])})},{requestId:'r',response:{behavior:'allow'}},{timeoutMs:100,intervalMs:1});
 assert.equal(sends,1);assert.equal(reads,3);
});
test('unconfirmed delivery and unavailable sessions fail clearly without resending',async()=>{
 const {confirmPermissionResponse}=await import('./approval-notices.ts');let sends=0;
 await assert.rejects(confirmPermissionResponse({respondToPermission:async()=>{sends++;},refresh:async()=>({agent:agent()})},{requestId:'r',response:{behavior:'allow'}},{timeoutMs:6,intervalMs:1}),/尚未确认/);assert.equal(sends,1);
 await assert.rejects(confirmPermissionResponse({respondToPermission:async()=>{},refresh:async()=>null},{requestId:'r',response:{behavior:'allow'}},{timeoutMs:10,intervalMs:1}),/无法确认/);
});
