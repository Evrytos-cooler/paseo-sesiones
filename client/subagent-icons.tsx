import { SubagentPulse } from "./subagent-pulse";
import { T } from "./textos";
import { TruncatedTitle } from "./truncated-title";
import { useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { ScrollView, Text, View } from "react-native";
import { Icon } from "@getpaseo/plugin/client/react-native";
import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Pressable } from "./hover-pressable";
import { subagentAvatar, subagentIconLayout, type RelatedSession } from "./subagents";
import { useSubagentOverlay } from "./subagent-overlay";
import { useFullName } from "./web";
// The 0.15.3 host supports inline SVG; the project's older SDK types only list name.
const ArtworkIcon = Icon as unknown as ComponentType<{icon:{svg:string};size:number;color?:string}>;
export interface SubagentItem extends RelatedSession { title: string | null; status: string; archivedAt: string | null; permisos: number; attentionReason: string | null; }
function Avatar({ session, mobile, theme, selected, selecting, disabled, onOpen, full = false }: {
  session: SubagentItem; mobile: boolean; theme: PluginWorkspacePanelProps["theme"];
  selected: boolean; selecting: boolean; disabled: boolean; onOpen(): void; full?:boolean;
}) {
  const ref = useRef<View>(null), avatar = subagentAvatar(session.clave);
  const name = session.title?.trim() || session.id.slice(0, 7);
  const label = name + " · " + (session.archivedAt ? "Archived" : session.permisos ? T.estado.permiso : session.status);
  useFullName(ref, !mobile, label);
  return <Pressable ref={ref} accessibilityRole={selecting ? "checkbox" : "button"}
    accessibilityLabel={(selecting ? "Select subagent " : "Open subagent ") + name}
    accessibilityHint={label} accessibilityState={selecting ? {checked:selected} : {selected}}
    disabled={disabled} onPress={event=>{event.stopPropagation();onOpen();}}
    onLongPress={event=>event.stopPropagation()}
    style={{width:full?"100%":mobile?32:24,height:full?(mobile?40:32):(mobile?32:24),flexDirection:"row",alignItems:"center",justifyContent:full?"flex-start":"center",gap:8,paddingHorizontal:full?8:0,opacity:disabled?0.45:1}}>
    <View pointerEvents="none" style={{width:18,height:18,alignItems:"center",justifyContent:"center"}}>
      <SubagentPulse session={session}><ArtworkIcon icon={{svg:avatar.svg}} size={18}/></SubagentPulse>
      {selected?<View style={{position:"absolute",bottom:-1,left:5,right:5,height:2,borderRadius:1,backgroundColor:theme.colors.foreground}}/>:null}
    </View>
    {full?<View style={{flex:1,minWidth:0}}><TruncatedTitle name={name} style={{fontSize:12,color:theme.colors.foreground}} /><Text numberOfLines={1} style={{fontSize:10,color:theme.colors.foregroundMuted}}>{session.archivedAt?"Archived":session.permisos?T.estado.permiso:session.status}</Text></View>:null}
  </Pressable>;
}
export function SubagentIcons({ sessions, mobile, theme, selectedKey, selectedKeys, selecting, disabled, onOpen, parentKey }: {
  sessions: readonly SubagentItem[]; mobile: boolean; theme: PluginWorkspacePanelProps["theme"];
  selectedKey: string | null; selectedKeys: ReadonlySet<string>; selecting:boolean; disabled:boolean;
  onOpen(session:SubagentItem):void; parentKey:string;
}) {
  const [width,setWidth]=useState(96),anchor=useRef<View>(null),layer=useSubagentOverlay();
  const expanded=layer.owner===parentKey;
  const {ordered,count,hiddenCount,compactOverflow}=useMemo(()=>subagentIconLayout(sessions,width,mobile),[sessions,width,mobile]);
  const collapse=useRef<ReturnType<typeof setTimeout>|null>(null);
  useEffect(()=>()=>{if(collapse.current)clearTimeout(collapse.current);layer.close(parentKey);},[layer.close,parentKey]);
  const avatar=(session:SubagentItem,full=false)=><Avatar key={session.clave} session={session} mobile={mobile} theme={theme}
    selected={selecting?selectedKeys.has(session.clave):selectedKey===session.clave}
    selecting={selecting} disabled={disabled} full={full} onOpen={()=>{layer.close(parentKey);onOpen(session);}}/>;
  const leave=()=>{if(!mobile)collapse.current=setTimeout(()=>layer.close(parentKey),150);};
  const content=useMemo(()=> <View style={{flexShrink:1,minHeight:0}} onPointerEnter={()=>{if(collapse.current)clearTimeout(collapse.current);}} onPointerLeave={leave}>
    <ScrollView nestedScrollEnabled style={{maxHeight:180,flexShrink:1}} keyboardShouldPersistTaps="handled">{ordered.map(session=>avatar(session,true))}</ScrollView>
  </View>,[ordered,mobile,theme,selectedKey,selectedKeys,selecting,disabled,onOpen,layer.close,parentKey]);
  useEffect(()=>{if(expanded)layer.update(parentKey,content);},[expanded,content,layer.update,parentKey]);
  const enter=()=>{if(collapse.current)clearTimeout(collapse.current);if(!mobile&&!disabled)layer.show(parentKey,anchor,content);};
  if(!sessions.length)return null;
  return <View ref={anchor} testID="subagent-icons" onPointerEnter={enter} onPointerLeave={leave}
    onLayout={event=>setWidth(event.nativeEvent.layout.width)}
    style={{position:"relative",width:96,maxWidth:"38%",flexShrink:1,minWidth:mobile?32:24,height:mobile?32:24,flexDirection:"row",alignItems:"center"}}>
    {ordered.slice(0,count).map(session=>avatar(session))}
    {sessions.length>count?<Pressable accessibilityRole="button" accessibilityLabel={expanded?"Collapse subagents":"Show all subagents"}
      accessibilityState={{expanded}} disabled={disabled} onHoverIn={enter}
      onPress={event=>{event.stopPropagation();if(expanded)layer.close(parentKey);else layer.show(parentKey,anchor,content);}}
      style={compactOverflow
        ? {position:"absolute",right:0,bottom:0,width:mobile?20:16,height:14,borderRadius:4,alignItems:"center",justifyContent:"center",backgroundColor:theme.colors.surface2}
        : {width:mobile?32:24,height:mobile?32:24,alignItems:"center",justifyContent:"center"}}>
      <Text style={{color:theme.colors.foregroundMuted,fontSize:compactOverflow?8:10}}>{expanded?"−":"+"+hiddenCount}</Text>
    </Pressable>:null}
  </View>;
}
