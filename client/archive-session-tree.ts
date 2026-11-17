interface ArchiveTreeAgent {
  id:string;title?:string|null;archivedAt?:string|null;labels?:Readonly<Record<string,string>>;parentAgentId?:string|null;
}
interface ArchiveTreeApi {
  agents:{
    list(options:{includeBackground:boolean;filter:{includeArchived:boolean;includeBackground:boolean};page:{limit:number;cursor?:string}}):Promise<{
      entries:readonly {agent:ArchiveTreeAgent}[];pageInfo:{hasMore:boolean;nextCursor?:string|null};
    }>;
    ref(id:string):{archive():Promise<unknown>};
  };
}
interface ArchiveJob { promise:Promise<void>; cancel():void }
const slot=Symbol.for('paseo.sesiones.archive-tree-jobs.v2');
const runtime=globalThis as typeof globalThis & {[slot]?:{families:Map<string,ArchiveJob>;agents:Map<string,Promise<void>>}};
const jobs=runtime[slot]??(runtime[slot]={families:new Map(),agents:new Map()});
// Ownership is local to this installation's bundle; shared maps only deduplicate targets.
const ownedJobs=new Set<ArchiveJob>();
class UnsafeArchiveTree extends Error {}
export function stopArchiveRetries():void { for(const job of ownedJobs)job.cancel(); }
const identity=(host:string,id:string)=>JSON.stringify([host,id]);
async function directory(api:ArchiveTreeApi):Promise<ArchiveTreeAgent[]> {
  const all=new Map<string,ArchiveTreeAgent>(),seen=new Set<string>();let cursor:string|undefined;
  do {
    const page=await api.agents.list({includeBackground:true,filter:{includeArchived:true,includeBackground:true},page:{limit:200,...(cursor?{cursor}:{})}});
    for(const {agent} of page.entries)all.set(agent.id,agent);
    if(!page.pageInfo.hasMore)return [...all.values()];
    const next=page.pageInfo.nextCursor;if(!next||seen.has(next))throw Error('无法完整读取子 Agent 列表，目标会话尚未归档。');
    seen.add(next);cursor=next;
  }while(true);
}
function descendants(rootId:string,agents:readonly ArchiveTreeAgent[]):ArchiveTreeAgent[] {
  const children=new Map<string,ArchiveTreeAgent[]>();
  for(const agent of agents){
    const parent=agent.labels!==undefined?agent.labels['paseo.parent-agent-id']?.trim():agent.parentAgentId;
    if(parent){const list=children.get(parent)||[];list.push(agent);children.set(parent,list);}
  }
  const visited=new Set([rootId]),queue=[{id:rootId,depth:0}],result:{agent:ArchiveTreeAgent;depth:number}[]=[];
  for(let i=0;i<queue.length;i++)for(const child of children.get(queue[i].id)||[]){
    if(visited.has(child.id))throw new UnsafeArchiveTree('子 Agent 父子关系异常，目标会话尚未归档。');
    visited.add(child.id);const depth=queue[i].depth+1;queue.push({id:child.id,depth});result.push({agent:child,depth});
  }
  return result.sort((a,b)=>b.depth-a.depth).map(item=>item.agent);
}
function archiveOne(host:string,id:string,api:ArchiveTreeApi,check:()=>void):Promise<void> {
  const key=identity(host,id),existing=jobs.agents.get(key);if(existing)return existing;
  const work=Promise.resolve().then(async()=>{check();await api.agents.ref(id).archive();}).finally(()=>{if(jobs.agents.get(key)===work)jobs.agents.delete(key);});
  jobs.agents.set(key,work);return work;
}
/** Continues across panel unmounts. Retry SDK handles are borrowed afresh after reconnect. */
export function archiveSessionTree(host:string,rootId:string,source:ArchiveTreeApi|(()=>ArchiveTreeApi)):Promise<void> {
  const key=identity(host,rootId),existing=jobs.families.get(key);if(existing)return existing.promise;
  let stopped=false,wake:(()=>void)|undefined;
  const check=()=>{if(stopped)throw new UnsafeArchiveTree('插件已停止，归档重试已停止。');};
  const wait=(ms:number)=>new Promise<void>(resolve=>{
    const timer=setTimeout(()=>{wake=undefined;resolve();},ms);
    wake=()=>{clearTimeout(timer);wake=undefined;resolve();};
  });
  const job:ArchiveJob={promise:Promise.resolve(),cancel(){stopped=true;wake?.();}};
  const work=Promise.resolve().then(async()=>{
    let failures=0;
    while(true){
      check();
      try{
        const api=typeof source==='function'?source():source;
        const initial=await directory(api);check();
        if(!initial.some(agent=>agent.id===rootId))throw new UnsafeArchiveTree('目标会话已不可用，未执行归档。');
        for(const child of descendants(rootId,initial)){
          check();if(child.archivedAt)continue;
          await archiveOne(host,child.id,api,check);check();
        }
        // Re-read persisted state, including children created while earlier archives ran.
        const latest=await directory(api);check();
        if(descendants(rootId,latest).some(agent=>!agent.archivedAt))throw Error('子 Agent 列表发生变化。');
        const target=latest.find(agent=>agent.id===rootId);
        if(!target)throw new UnsafeArchiveTree('目标会话已不可用，未执行归档。');
        if(!target.archivedAt)await archiveOne(host,rootId,api,check);
        return;
      }catch(error){
        check();
        // Cycles/missing targets cannot be safely fixed by sending more archive requests.
        if(error instanceof UnsafeArchiveTree)throw error;
        // No attempt limit: recover automatically after transient failures, capped at 30s.
        await wait(Math.min(30000,1000*2**Math.min(failures++,5)));
      }
    }
  }).finally(()=>{
    ownedJobs.delete(job);
    if(jobs.families.get(key)===job)jobs.families.delete(key);
  });
  job.promise=work;ownedJobs.add(job);jobs.families.set(key,job);return work;
}
