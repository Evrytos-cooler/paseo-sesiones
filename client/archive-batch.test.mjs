import test from 'node:test';
import assert from 'node:assert/strict';
import { archiveBatchRoots } from './archive-batch.ts';
const row=(id,parentAgentId=null,serverId='host')=>({id,parentAgentId,serverId,clave:serverId+':'+id});
test('hundreds of selected children enqueue only their selected ancestor',()=>{
  const root=row('root'),children=Array.from({length:500},(_,i)=>row('child'+i,'root'));
  const groups=archiveBatchRoots([root,...children],[root,...children]);
  assert.equal(groups.length,1);assert.equal(groups[0].root.id,'root');assert.equal(groups[0].covered.length,501);
});
test('parents through an unselected intermediate cover descendants and never cross hosts',()=>{
  const root=row('root'),middle=row('middle','root'),leaf=row('leaf','middle'),remote=row('leaf','root','other');
  const groups=archiveBatchRoots([leaf,remote,root],[root,middle,leaf,remote]);
  assert.equal(groups.length,2);assert.deepEqual(groups[0].covered,['host:leaf','host:root']);assert.equal(groups[1].root.serverId,'other');
});
test('cycles keep explicit targets for safe engine validation rather than silently dropping them',()=>{
  const rows=[row('a','b'),row('b','a')];const groups=archiveBatchRoots(rows,rows);
  assert.equal(groups.length,2);assert.deepEqual(groups.map(group=>group.root.id),['a','b']);
});
