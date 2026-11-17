import assert from 'node:assert/strict';
import test from 'node:test';
import {sessionShortcutAction,createSessionShortcutDispatcher} from './web.ts';
const key=(code,extra={})=>({key:code,code,metaKey:true,preventDefault(){this.defaultPrevented=true;},stopPropagation(){this.stopped=true;},stopImmediatePropagation(){this.immediate=true;},...extra});
function setup(){const handlers=new Map(),docHandlers=new Map(),document={visibilityState:'visible',addEventListener:(n,h)=>docHandlers.set(n,h),removeEventListener:n=>docHandlers.delete(n)};const target={document,addEventListener:(n,h)=>handlers.set(n,h),removeEventListener:n=>handlers.delete(n)};return {handlers,docHandlers,document,dispatch:createSessionShortcutDispatcher(target)};}
const element=(name,visible=true)=>({getBoundingClientRect:()=>({width:visible?300:0,height:500}),getClientRects:()=>({length:visible?1:0}),contains:target=>target===name});
test('Command 1–9 resolves only session indices, unrelated keys and modifiers are untouched',()=>{
 for(let i=1;i<=9;i++)assert.deepEqual(sessionShortcutAction(key('Digit'+i)),{kind:'jump',index:i-1});
 for(const e of [key('Digit0'),key('Digit1',{metaKey:false}),key('Digit1',{ctrlKey:true}),key('Digit1',{shiftKey:true}),key('Digit1',{isComposing:true}),key('KeyA')])assert.equal(sessionShortcutAction(e),null);
});
test('Command Option minus/plus resolve scope even when Option changes the printed character',()=>{
 assert.deepEqual(sessionShortcutAction(key('Minus',{altKey:true,key:'–'})),{kind:'scope',scope:'project'});
 assert.deepEqual(sessionShortcutAction(key('Equal',{altKey:true,shiftKey:true,key:'±'})),{kind:'scope',scope:'todos'});
});
test('visible focused panel owns the key, one action, then modifier hints clear on release/blur',()=>{
 const h=setup(),calls=[],a=[],b=[];
 const stopA=h.dispatch.register({root:()=>element('a'),enabled:()=>true,onMeta:v=>a.push(v),onAction:action=>{calls.push(['a',action]);return true;},onConflict(){}});
 const stopB=h.dispatch.register({root:()=>element('b'),enabled:()=>true,onMeta:v=>b.push(v),onAction:action=>{calls.push(['b',action]);return true;},onConflict(){}});
 h.handlers.get('pointerdown')({target:'a'});const e=key('Digit2');h.handlers.get('keydown')(e);assert.equal(calls.length,1);assert.equal(calls[0][0],'a');assert(e.defaultPrevented&&e.immediate);assert.equal(a.at(-1),true);assert.equal(b.at(-1),false);
 h.handlers.get('keyup')(key('Meta',{metaKey:false}));assert.equal(a.at(-1),false);
 h.handlers.get('keydown')(key('Meta'));h.handlers.get('blur')();assert.equal(a.at(-1),false);
 stopA();stopB();assert.equal(h.handlers.size,0);assert.equal(h.docHandlers.size,0);
});
test('hidden/inactive panels cannot steal shortcuts and unavailable indices are not swallowed',()=>{
 const h=setup(),calls=[];h.dispatch.register({root:()=>element('hidden',false),enabled:()=>true,onMeta(){},onAction:()=>{throw Error('hidden');},onConflict(){}});
 h.dispatch.register({root:()=>element('visible'),enabled:()=>true,onMeta(){},onAction:a=>{calls.push(a);return false;},onConflict(){}});
 const e=key('Digit9');h.handlers.get('keydown')(e);assert.equal(calls.length,1);assert.equal(e.defaultPrevented,undefined);
});
test('host-owned shortcuts report conflict instead of performing a second navigation',()=>{
 const h=setup();let conflict=0,called=0;h.dispatch.register({root:()=>element('root'),enabled:()=>true,onMeta(){},onAction:()=>{called++;return true;},onConflict:()=>conflict++});
 h.handlers.get('keydown')(key('Digit1',{defaultPrevented:true}));assert.equal(conflict,1);assert.equal(called,0);
 const repeat=key('Digit1',{repeat:true});h.handlers.get('keydown')(repeat);assert(repeat.defaultPrevented);assert.equal(called,0);
});
test('hidden document does not navigate',()=>{
 const h=setup();h.document.visibilityState='hidden';let called=0;h.dispatch.register({root:()=>element('root'),enabled:()=>true,onMeta(){},onAction:()=>{called++;return true;},onConflict(){}});
 h.handlers.get('keydown')(key('Digit1'));assert.equal(called,0);
});
