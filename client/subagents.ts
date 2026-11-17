export interface RelatedSession {
  clave: string; serverId: string; id: string; parentAgentId?: string | null;
}
export function parentSessionId(snapshot: { labels?: Record<string, string>; parentAgentId?: string | null }, previous?: string | null): string | null {
  if (snapshot.labels !== undefined) return snapshot.labels["paseo.parent-agent-id"]?.trim() || null;
  return snapshot.parentAgentId === undefined ? previous ?? null : snapshot.parentAgentId;
}
export function groupSubagents<T extends RelatedSession>(sessions: readonly T[]) {
  const byId = new Map(sessions.map(s => [JSON.stringify([s.serverId, s.id]), s]));
  const children = new Map<string, T[]>(), attached = new Set<string>();
  for (const child of sessions) {
    let root = child;
    const seen = new Set([child.clave]);
    let cycle = false;
    while (root.parentAgentId) {
      const parent = byId.get(JSON.stringify([root.serverId, root.parentAgentId]));
      if (!parent) break;
      if (seen.has(parent.clave)) { cycle = true; break; }
      seen.add(parent.clave); root = parent;
    }
    // Missing ancestors and malformed cycles never make a session disappear.
    if (cycle || root === child) continue;
    const list = children.get(root.clave) ?? [];
    list.push(child); children.set(root.clave, list); attached.add(child.clave);
  }
  return { children, attached };
}
// Soft, borderless rosettes inspired by the supplied blue petals / pink heart cluster.
const palettes = [
  ["#4d9bff", "#a7d0ff", "#2670ed"], ["#ff6c81", "#ffb1b8", "#f54c6b"],
  ["#9978ed", "#d6c4ff", "#7555d6"], ["#f87873", "#ffc4bc", "#e95468"],
  ["#40b7b0", "#a2e7db", "#158d9c"], ["#ec83b3", "#ffd0e1", "#d7569d"],
  ["#68afec", "#b8defa", "#407cd7"], ["#f69a68", "#ffd6b7", "#e87859"],
] as const;
const avatarCache = new Map<string, {svg:string;color:string;variant:string}>();
function artworkTransform(variant:string,angle:number) {
  const points: number[][] = [];
  const rotate=(x:number,y:number,a:number)=>{const t=a*Math.PI/180;return [16+(x-16)*Math.cos(t)-(y-16)*Math.sin(t),16+(x-16)*Math.sin(t)+(y-16)*Math.cos(t)];};
  if(variant==="petals") {
    points.push([2.5,2.5],[29.5,29.5]);
    for(let i=0;i<6;i++){const center=rotate(22.2,16,i*60+angle);points.push([center[0]-7.625,center[1]-7.625],[center[0]+7.625,center[1]+7.625]);}
  } else {
    const curves=[[[16,15.4],[14.8,13.8],[10.4,11.8],[10.4,8.8]],[[10.4,8.8],[10.4,5.7],[14,4.8],[16,7.1]],[[16,7.1],[18,4.8],[21.6,5.7],[21.6,8.8]],[[21.6,8.8],[21.6,11.8],[17.2,13.8],[16,15.4]]];
    for(let i=0;i<6;i++)for(const c of curves)for(let j=0;j<=24;j++){const t=j/24,u=1-t;points.push(rotate(u*u*u*c[0][0]+3*u*u*t*c[1][0]+3*u*t*t*c[2][0]+t*t*t*c[3][0],u*u*u*c[0][1]+3*u*u*t*c[1][1]+3*u*t*t*c[2][1]+t*t*t*c[3][1],i*60+angle));}
  }
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]),x=Math.min(...xs),y=Math.min(...ys),w=Math.max(...xs)-x,h=Math.max(...ys)-y;
  return "translate(16 16) scale("+(28/Math.max(w,h)).toFixed(5)+") translate("+(-(x+w/2)).toFixed(5)+" "+(-(y+h/2)).toFixed(5)+")";
}
export function isSubagentComplete(session: {status:string;archivedAt:string|null;permisos:number;attentionReason:string|null}): boolean {
  if(session.permisos || session.attentionReason === "permission" || session.attentionReason === "error" || session.status === "error") return false;
  return Boolean(session.archivedAt) || session.status === "idle" || session.status === "closed";
}
export const SUBAGENT_FADED_OPACITY = 0.45;
export function subagentAvatar(key: string) {
  const cached=avatarCache.get(key);if(cached)return cached;
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619) >>> 0;
  const index = hash % palettes.length, [color, light, dark] = palettes[index];
  const variant = index % 2 ? "hearts" : "petals";
  const angle = Math.floor(hash / 8) % 60;
  const id = "sg" + hash.toString(16);
  const petals = Array.from({length:6},(_,i)=>{
    const x=(16+6.2*Math.cos(i*Math.PI/3)).toFixed(2), y=(16+6.2*Math.sin(i*Math.PI/3)).toFixed(2);
    return '<circle cx="'+x+'" cy="'+y+'" r="7.35" fill="'+light+'" fill-opacity="0.22" stroke="#fff" stroke-opacity="0.68" stroke-width="0.55"/>';
  }).join("");
  const hearts = Array.from({length:6},(_,i)=>'<path transform="rotate('+(i*60)+' 16 16)" d="M16 15.4C14.8 13.8 10.4 11.8 10.4 8.8C10.4 5.7 14 4.8 16 7.1C18 4.8 21.6 5.7 21.6 8.8C21.6 11.8 17.2 13.8 16 15.4Z" fill="'+(i%2?color:light)+'" fill-opacity="'+(i%2?'0.96':'0.9')+'"/>').join("");
  const art = variant === "petals"
    ? '<circle cx="16" cy="16" r="13.5" fill="url(#'+id+')"/><g transform="rotate('+angle+' 16 16)">'+petals+'</g><circle cx="16" cy="16" r="3.1" fill="'+light+'" fill-opacity="0.16"/>'
    : '<g transform="rotate('+angle+' 16 16)">'+hearts+'</g>';
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><defs><radialGradient id="'+id+'" cx="38%" cy="28%" r="85%"><stop offset="0" stop-color="'+light+'"/><stop offset="0.58" stop-color="'+color+'"/><stop offset="1" stop-color="'+dark+'"/></radialGradient></defs><g transform="'+artworkTransform(variant,angle)+'">'+art+'</g></svg>';
  const result={svg,color,variant};
  if(avatarCache.size>512)avatarCache.clear();avatarCache.set(key,result);return result;
}
export function visibleIconCount(width: number, count: number, mobile: boolean) {
  const size = mobile ? 32 : 24;
  const capacity = Math.max(0, Math.floor(width / size));
  return count <= capacity ? count : Math.max(0, capacity - 1);
}

type SubagentState = { status: string; archivedAt: string | null; permisos: number; attentionReason: string | null };
// Stable priority: running/initializing, other unfinished states, then completed.
function subagentIconPriority(session: SubagentState): number {
  if (!session.archivedAt && !session.permisos && session.attentionReason !== "permission" && session.attentionReason !== "error" &&
      (session.status === "running" || session.status === "initializing")) return 0;
  return isSubagentComplete(session) ? 2 : 1;
}
export function subagentIconLayout<T extends SubagentState>(sessions: readonly T[], width: number, mobile: boolean) {
  const ordered = [...sessions].sort((a,b) => subagentIconPriority(a) - subagentIconPriority(b));
  const capacity = Math.max(0, Math.floor(width / (mobile ? 32 : 24)));
  let count = visibleIconCount(width, sessions.length, mobile);
  // With only one slot, keep a running icon visible and badge the overflow inside it.
  if (capacity > 0 && count === 0 && ordered.length && subagentIconPriority(ordered[0]) === 0) count = 1;
  const hiddenCount = sessions.length - count;
  return { ordered, count, hiddenCount, compactOverflow: hiddenCount > 0 && count > 0 && count === capacity };
}

// A delegated task can have content without a direct user-message timestamp.
export function isEmptySession(session: { lastUserMessageAt?: string | null; parentAgentId?: string | null }): boolean {
  return session.lastUserMessageAt === null && !session.parentAgentId;
}
