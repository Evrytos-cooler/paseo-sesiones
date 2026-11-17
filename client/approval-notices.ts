import type { AgentPermissionRequest, AgentPermissionResponse } from '@getpaseo/protocol/agent-types';

export interface ApprovalAgent {
  id: string; title?: string | null; internal?: boolean; archivedAt?: string | null;
  pendingPermissions?: readonly AgentPermissionRequest[];
}
export interface ApprovalNotice {
  key: string; serverId: string; host: string; agentId: string; title: string;
  request: AgentPermissionRequest; busy: boolean; error?: string;
}
export interface ApprovalChoice { label: string; response: AgentPermissionResponse; }
// Questions need structured input. Never turn them into an empty allow response.
export function approvalChoices(request: AgentPermissionRequest): ApprovalChoice[] {
  if (request.kind === 'question') return [];
  if (request.actions?.length) return request.actions.filter(a=>a.behavior==='allow'||a.behavior==='deny').map(action=>({
    label: action.label, response: {behavior:action.behavior,selectedActionId:action.id},
  }));
  return request.kind === 'tool' || request.kind === 'plan' || request.kind === 'mode'
    ? [{label:'允许一次',response:{behavior:'allow'}},{label:'拒绝',response:{behavior:'deny'}}] : [];
}
// Compare JSON values semantically; RPC encoders can change object property order.
function canonicalRequest(value: unknown): string {
  if(Array.isArray(value))return "["+value.map(canonicalRequest).join(",")+"]";
  if(value && typeof value === "object")return "{"+Object.keys(value).sort().filter(key=>(value as Record<string,unknown>)[key]!==undefined).map(key=>JSON.stringify(key)+":"+canonicalRequest((value as Record<string,unknown>)[key])).join(",")+"}";
  return JSON.stringify(value) ?? "null";
}
class ApprovalFeedbackError extends Error { readonly code = "SESSIONS_APPROVAL_FEEDBACK"; }
// Separate host bundles share the controller; do not rely on bundle-local instanceof checks.
function approvalErrorMessage(error: unknown): string {
  const feedback=error as {code?:string;message?:string}|null;
  return feedback?.code === "SESSIONS_APPROVAL_FEEDBACK" && typeof feedback.message === "string"
    ? feedback.message : "操作未成功，请打开会话检查或重试。";
}
export async function confirmPermissionResponse(agent: {
  respondToPermission(input:{requestId:string;response:AgentPermissionResponse}):Promise<void>;
  refresh():Promise<{agent:ApprovalAgent}|null>;
}, input:{requestId:string;response:AgentPermissionResponse}, options:{timeoutMs?:number;intervalMs?:number} = {}) {
  const deadline=Date.now()+(options.timeoutMs??15000);
  const timeoutMessage="操作已发送，但尚未确认生效。请打开会话检查后再重试。";
  const withinDeadline=async<T>(work:()=>Promise<T>):Promise<T>=>{
    let timer:ReturnType<typeof setTimeout>|undefined;
    try{return await Promise.race([work(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new ApprovalFeedbackError(timeoutMessage)),Math.max(1,deadline-Date.now()));})]);}
    finally{if(timer)clearTimeout(timer);}
  };
  // This SDK call only enqueues/sends. It does not wait for daemon/provider acceptance.
  await withinDeadline(()=>agent.respondToPermission(input));
  while(Date.now()<deadline){
    const result=await withinDeadline(()=>agent.refresh());
    if(!result || result.agent.pendingPermissions===undefined)throw new ApprovalFeedbackError("会话状态不可用，无法确认操作结果。请打开会话检查。");
    if(!result.agent.pendingPermissions.some(request=>request.id===input.requestId))return;
    if(Date.now()>=deadline)break;
    await new Promise(resolve=>setTimeout(resolve,Math.min(options.intervalMs??400,Math.max(1,deadline-Date.now()))));
  }
  throw new ApprovalFeedbackError(timeoutMessage);
}
const agentKey = (serverId:string,agentId:string) => JSON.stringify([serverId,agentId]);
const requestKey = (serverId:string,agentId:string,id:string) => JSON.stringify([serverId,agentId,id]);
export function createApprovalNotices() {
  // Track dismissed requests while pending, so remounts and reconnects do not re-alert.
  const pending = new Map<string,Set<string>>();
  const notices = new Map<string,ApprovalNotice>();
  const locks = new Set<string>();
  const listeners = new Set<()=>void>();
  let snapshot: readonly ApprovalNotice[] = [];
  const publish = () => {snapshot=Array.from(notices.values());for(const fn of listeners)fn();};
  const remove = (serverId:string,agentId:string) => {
    pending.delete(agentKey(serverId,agentId));
    let changed=false;
    for(const [key,n] of notices) if(n.serverId===serverId&&n.agentId===agentId){notices.delete(key);changed=true;}
    if(changed)publish();
  };
  const upsert = (serverId:string,host:string,agent:ApprovalAgent) => {
    if(agent.internal||agent.archivedAt){remove(serverId,agent.id);return;}
    const akey=agentKey(serverId,agent.id), previous=pending.get(akey)??new Set<string>();
    let changed=false;
    // Omitted fields are partial updates, not proof a pending request was resolved.
    const next=agent.pendingPermissions===undefined ? previous : new Set(agent.pendingPermissions.map(r=>r.id));
    for(const [key,n] of notices) if(n.serverId===serverId&&n.agentId===agent.id){
      if(!next.has(n.request.id)){notices.delete(key);changed=true;}
      else if(agent.title&&agent.title!==n.title){notices.set(key,{...n,title:agent.title});changed=true;}
    }
    for(const request of agent.pendingPermissions??[]){
      const key=requestKey(serverId,agent.id,request.id),n=notices.get(key);
      if(!previous.has(request.id)){
        notices.set(key,{key,serverId,host,agentId:agent.id,title:agent.title||'Untitled session',request,busy:false});changed=true;
      }else if(n&&canonicalRequest(n.request)!==canonicalRequest(request)){
        notices.set(key,{...n,request});changed=true;
      }
    }
    if(next.size)pending.set(akey,next);else pending.delete(akey);
    if(changed)publish();
  };
  const dismiss=(key:string)=>{if(locks.has(key))return;if(notices.delete(key))publish();};
  return {
    getSnapshot:()=>snapshot,
    subscribe:(fn:()=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn);};},
    upsert,remove,dismiss,
    replaceHost(serverId:string,host:string,agents:readonly ApprovalAgent[]){
      const ids=new Set(agents.map(a=>a.id));
      for(const key of Array.from(pending.keys())){const [server,id]=JSON.parse(key) as string[];if(server===serverId&&!ids.has(id))remove(serverId,id);}
      for(const agent of agents)upsert(serverId,host,agent);
    },
    async respond(key:string,response:AgentPermissionResponse,agent:{
      refresh():Promise<{agent:ApprovalAgent}>;
      respondToPermission(input:{requestId:string;response:AgentPermissionResponse}):Promise<void>;
    }){
      const notice=notices.get(key);if(!notice||locks.has(key))return;
      locks.add(key);notices.set(key,{...notice,busy:true,error:undefined});publish();
      try{
        const current=await agent.refresh();
        if(current.agent.pendingPermissions===undefined)throw Error('Approval state unavailable');
        upsert(notice.serverId,notice.host,current.agent);
        const request=current.agent.pendingPermissions.find(r=>r.id===notice.request.id);
        if(!request||current.agent.archivedAt||current.agent.internal){notices.delete(key);publish();return;}
        if(canonicalRequest(request)!==canonicalRequest(notice.request))throw new ApprovalFeedbackError('操作内容已更新，请重新查看后选择。');
        const choice=approvalChoices(request).find(c=>c.response.behavior===response.behavior&&c.response.selectedActionId===response.selectedActionId);
        if(!choice)throw new ApprovalFeedbackError('操作选项已更新，请重新查看后选择。');
        // Only forward the exact advertised response. Never add persistent permissions.
        await agent.respondToPermission({requestId:request.id,response:choice.response});
        notices.delete(key);publish();
      }catch(error){
        const latest=notices.get(key);
        if(latest){notices.set(key,{...latest,busy:false,error:approvalErrorMessage(error)});publish();}
      }finally{locks.delete(key);}
    },
  };
}
const key=Symbol.for('paseo.sesiones.approval-notices.v2');
const runtime=globalThis as typeof globalThis & {[key]?:ReturnType<typeof createApprovalNotices>};
export const approvalNotices=runtime[key]??(runtime[key]=createApprovalNotices());
