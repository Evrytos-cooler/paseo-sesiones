import test from 'node:test';
import assert from 'node:assert/strict';
import { createProviderPreferenceStore, InvalidProviderPreferences } from './provider-preference-store.ts';
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(){let revision=0,values={providers:{other:'claude'}};return{change(next){values=next;revision++;},get:()=>values,port:{read:async()=>({revision:String(revision),values}),write:async(next,expected)=>{if(expected!==String(revision))return{status:'conflict'};values=next;revision++;return{status:'saved',revision:String(revision),values};}}};}
test('provider save failures recover automatically without recreating the workspace',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=fixture(),write=f.port.write;let once=true;
 f.port.write=async(...args)=>{if(once){once=false;throw Error('offline');}return write(...args);};
 const store=createProviderPreferenceStore(f.port);await store.refresh();
 store.set('created-workspace','pi-trae');assert.equal(store.getSnapshot().values.providers['created-workspace'],'pi-trae');
 await store.refresh();assert(store.getSnapshot().error);t.mock.timers.tick(500);await settle();
 assert.equal(f.get().providers['created-workspace'],'pi-trae');assert.equal(store.getSnapshot().error,null);store.stop();
});
test('conflicts rebase only changed provider keys and preserve another client',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=fixture(),write=f.port.write;let once=true;
 f.port.write=async(...args)=>{if(once){once=false;f.change({providers:{remote:'codex',other:'opencode'}});}return write(...args);};
 const store=createProviderPreferenceStore(f.port);store.set('new','pi-trae');await store.refresh();t.mock.timers.tick(500);await settle();
 assert.deepEqual(f.get().providers,{remote:'codex',other:'opencode',new:'pi-trae'});store.stop();
});
test('latest local provider choice wins while a save is in flight',async()=>{
 const f=fixture(),write=f.port.write;let release;const gate=new Promise(resolve=>release=resolve);f.port.write=async(...args)=>{await gate;return write(...args);};
 const store=createProviderPreferenceStore(f.port);store.set('new','codex');await settle();store.set('new','pi-trae');release();await store.refresh();
 assert.equal(f.get().providers.new,'pi-trae');assert.equal(store.getSnapshot().refreshing,false);store.stop();
});
test('invalid provider documents are preserved and never reset or automatically rewritten',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});let reads=0,writes=0;
 const store=createProviderPreferenceStore({read:async()=>{reads++;throw new InvalidProviderPreferences('invalid');},write:async()=>{writes++;throw Error('must not write');}});
 store.set('new','pi-trae');await store.refresh();t.mock.timers.tick(60_000);await settle();
 assert.equal(reads,1);assert.equal(writes,0);assert.equal(store.getSnapshot().invalid,true);assert.equal(store.getSnapshot().values.providers.new,'pi-trae');store.stop();
});
