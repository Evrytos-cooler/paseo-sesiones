import assert from 'node:assert/strict';
import test from 'node:test';
import {groupSubagents,parentSessionId,isEmptySession,subagentAvatar,visibleIconCount,isSubagentComplete,subagentIconLayout} from './subagents.ts';
const row=(id,parentAgentId=null,serverId='mac')=>({id,serverId,clave:serverId+':'+id,parentAgentId});
test('Paseo parent label is authoritative; omitted partial fields preserve prior association',()=>{
 assert.equal(parentSessionId({labels:{'paseo.parent-agent-id':' p '}}),'p');
 assert.equal(parentSessionId({},'p'),'p');assert.equal(parentSessionId({labels:{}},'p'),null);
 assert.equal(parentSessionId({parentAgentId:'other'}),'other');
});
test('children and grandchildren become icons under the visible root without mutating sessions',()=>{
 const p=row('p'),c=row('c','p'),g=row('g','c');const items=[g,p,c];const result=groupSubagents(items);
 assert.deepEqual([...result.attached],['mac:g','mac:c']);assert.deepEqual(result.children.get('mac:p'),[g,c]);assert.deepEqual(items,[g,p,c]);
});
test('orphans, self-parent and cycles remain accessible as rows',()=>{
 const result=groupSubagents([row('orphan','missing'),row('self','self'),row('a','b'),row('b','a'),row('d','a')]);
 assert.equal(result.attached.size,0);
});
test('same IDs across hosts never create false parent relationships',()=>{
 const result=groupSubagents([row('p'),row('child','p','win')]);assert.equal(result.attached.size,0);
});
test('search/scope or different archive view omitting the parent keeps the child accessible',()=>{
 assert.equal(groupSubagents([row('child','filtered')]).attached.size,0);
});
test('avatars are stable across rerenders and vary by host-qualified identity',()=>{
 assert.deepEqual(subagentAvatar('mac:p'),subagentAvatar('mac:p'));
 const avatars=new Set(Array.from({length:100},(_,i)=>JSON.stringify(subagentAvatar('mac:'+i))));assert(avatars.size>25);
});
test('overflow reserves a +N slot and adapts to desktop and mobile widths',()=>{
 assert.equal(visibleIconCount(104,4,false),4);assert.equal(visibleIconCount(104,5,false),3);
 assert.equal(visibleIconCount(108,4,true),2);assert.equal(visibleIconCount(30,3,false),0);assert.equal(visibleIconCount(0,5,true),0);
});

test('delegated sessions are never labelled empty merely because no direct user message was sent',()=>{
 assert.equal(isEmptySession({lastUserMessageAt:null,parentAgentId:'parent'}),false);
 assert.equal(isEmptySession({lastUserMessageAt:null,parentAgentId:'missing-or-filtered-parent'}),false);
 assert.equal(isEmptySession({lastUserMessageAt:null,parentAgentId:null}),true);
 assert.equal(isEmptySession({lastUserMessageAt:'2026-11-09',parentAgentId:null}),false);
 assert.equal(isEmptySession({}),false);
});

test('subagent artwork retains original hues while its wrapper controls completed-state fading',()=>{
 for(let i=0;i<24;i++){
  const key='mac:child-'+i,avatar=subagentAvatar(key),fills=avatar.svg.match(/#[0-9a-f]{6}/gi)??[];
  assert(fills.some(hex=>hex.slice(1,3)!==hex.slice(3,5)||hex.slice(3,5)!==hex.slice(5,7)));
  assert.equal(subagentAvatar(key),avatar);
 }
});

test('only finished or inactive children are faded; waiting for action and errors keep their colors',()=>{
 const state={status:'idle',archivedAt:null,permisos:0,attentionReason:null};
 for(const extra of [{},{status:'closed'},{attentionReason:'finished'},{archivedAt:'now'}])assert.equal(isSubagentComplete({...state,...extra}),true);
 for(const extra of [{status:'running',attentionReason:'finished'},{status:'initializing'},{permisos:1},{attentionReason:'permission'},{attentionReason:'error'},{status:'error'},{status:'unknown'}])assert.equal(isSubagentComplete({...state,...extra}),false);
});

const iconSession=(id,status='idle',extra={})=>({id,status,archivedAt:null,permisos:0,attentionReason:null,...extra});
test('overflow exposes running children first and collapses completed children first without mutating input',()=>{
 const items=[iconSession('done'),iconSession('error','error'),iconSession('run','running'),iconSession('wait','running',{permisos:1}),iconSession('run2','running'),iconSession('closed','closed')];
 const layout=subagentIconLayout(items,96,false);
 assert.deepEqual(layout.ordered.map(s=>s.id),['run','run2','error','wait','done','closed']);
 assert.deepEqual(layout.ordered.slice(0,layout.count).map(s=>s.id),['run','run2','error']);assert.equal(layout.hiddenCount,3);assert.equal(layout.compactOverflow,false);assert.equal(items[0].id,'done');
});
test('one-slot strips still expose a running icon and overlay the overflow control inside that slot',()=>{
 for(const mobile of [false,true]){
 const layout=subagentIconLayout([iconSession('done'),iconSession('run','running')],mobile?32:24,mobile);
 assert.equal(layout.count,1);assert.equal(layout.ordered[0].id,'run');assert.equal(layout.hiddenCount,1);assert.equal(layout.compactOverflow,true);
 const zero=subagentIconLayout(layout.ordered,0,mobile);assert.equal(zero.count,0);
 }
});
test('running state changes reorder the visible slot and keep stable order within the same priority',()=>{
 const items=[iconSession('a'),iconSession('b','running'),iconSession('c','running')];
 assert.deepEqual(subagentIconLayout(items,48,false).ordered.map(s=>s.id),['b','c','a']);
 assert.deepEqual(subagentIconLayout(items.map(s=>({...s,status:s.id==='a'?'running':'idle'})),48,false).ordered.map(s=>s.id),['a','b','c']);
});
