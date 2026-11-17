import assert from 'node:assert/strict';
import test from 'node:test';
import { selectedInScope, archiveTargets, canDeleteSelection, executeBatch } from './batch-actions.ts';
const rows = [
  {clave:'local:a',serverId:'local',archivedAt:null},
  {clave:'remote:a',serverId:'remote',archivedAt:null},
  {clave:'local:b',serverId:'local',archivedAt:'2026-11-06'},
];
test('selection is scoped by composite identity and never absorbs new rows',()=>{
  const keys=new Set(['local:a','local:gone']);
  assert.deepEqual(selectedInScope(rows,keys),[rows[0]]);
  assert.deepEqual(selectedInScope(rows.slice(1),keys),[]);
});
test('archive skips archived selections and deletion refuses mixed owner hosts',()=>{
  assert.deepEqual(archiveTargets(rows),rows.slice(0,2));
  assert.equal(canDeleteSelection([], 'local'),false);
  assert.equal(canDeleteSelection(rows,'local'),false);
  assert.equal(canDeleteSelection([rows[0],rows[2]],'local'),true);
});
test('batch deduplicates identities, reports progress and continues after individual failures',async()=>{
  const calls=[],progress=[];
  const result=await executeBatch([...rows,rows[0]],async item=>{
    calls.push(item.clave);
    if(item.serverId==='remote') throw new Error('offline');
    return item.clave!=='local:b';
  },p=>progress.push({...p}));
  assert.deepEqual(calls,rows.map(x=>x.clave));
  assert.deepEqual(result.succeeded,['local:a']);
  assert.deepEqual(result.failed,['remote:a','local:b']);
  assert.deepEqual(progress.map(x=>x.completed),[0,1,2,3]);
  assert.deepEqual(progress.at(-1),{total:3,completed:3,succeeded:1,failed:2});
  const retry=await executeBatch(selectedInScope(rows,new Set(result.failed)),async()=>true);
  assert.deepEqual(retry.succeeded,['remote:a','local:b']);
});
test('batch awaits each result before starting the next and empty batches have no side effects',async()=>{
  let release;const calls=[];
  const running=executeBatch(rows,async item=>{calls.push(item.clave);if(calls.length===1)await new Promise(resolve=>release=resolve);return true;});
  assert.deepEqual(calls,['local:a']);release();await running;
  assert.deepEqual(calls,rows.map(x=>x.clave));
  assert.deepEqual(await executeBatch([],async()=>assert.fail('no targets')),{succeeded:[],failed:[]});
});
