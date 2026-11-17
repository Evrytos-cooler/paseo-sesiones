import { useEffect, useState, useSyncExternalStore, type RefObject } from 'react';
import { Text, View } from 'react-native';
import { getPaseoClient, type PluginWorkspacePanelProps } from '@getpaseo/plugin/client';
import { approvalChoices, approvalNotices, confirmPermissionResponse, type ApprovalNotice } from './approval-notices';
import { Pressable } from './hover-pressable';
import { sessionSelection } from './session-selection';
import { isSessionSurfaceVisible } from './web';

export function ApprovalToast({theme,navigation,onlineHosts,root,bottom=12}: {
  theme:PluginWorkspacePanelProps['theme'];navigation:PluginWorkspacePanelProps['navigation'];
  onlineHosts:readonly string[];root:RefObject<unknown>;bottom?:number;
}) {
  const notices=useSyncExternalStore(approvalNotices.subscribe,approvalNotices.getSnapshot,approvalNotices.getSnapshot);
  const pending=notices.filter(n=>onlineHosts.includes(n.serverId));
  const notice=pending[0];
  const [paused,setPaused]=useState(false);
  useEffect(()=>{
    if(!notice||notice.busy||notice.error||paused)return;
    let remaining=8000,last=Date.now();
    const timer=setInterval(()=>{
      const now=Date.now();
      if(isSessionSurfaceVisible(root.current))remaining-=now-last;
      last=now;
      if(remaining<=0)approvalNotices.dismiss(notice.key);
    },250);
    return()=>clearInterval(timer);
  },[notice?.key,notice?.busy,notice?.error,paused,root]);
  if(!notice)return null;
  const open=()=>{
    if(!navigation)return;
    navigation.openAgent({serverId:notice.serverId,agentId:notice.agentId});
    sessionSelection.select(notice.serverId,notice.agentId);
    approvalNotices.dismiss(notice.key);
  };
  const respond=(choice:ReturnType<typeof approvalChoices>[number])=>{
    // Resolve the target inside async callbacks so disconnects become retryable toast errors.
    const target=()=>getPaseoClient(notice.serverId).agents.ref(notice.agentId);
    void approvalNotices.respond(notice.key,choice.response,{
      refresh:async()=>{const result=await target().refresh();if(!result)throw Error('Session unavailable');return result;},
      respondToPermission:input=>confirmPermissionResponse(target(),input),
    });
  };
  const label=(n:ApprovalNotice)=>n.request.description||n.request.title||n.request.name||'需要操作';
  const command=typeof notice.request.input?.command === 'string' ? notice.request.input.command : null;
  return <View testID="approval-toast-layer" pointerEvents="box-none"
    style={{position:'absolute',bottom,left:12,right:12,alignItems:'flex-end',zIndex:20}}>
    <View testID="approval-toast" accessibilityLiveRegion="polite"
      style={{width:'100%',maxWidth:340,padding:12,gap:6,borderRadius:12,borderWidth:1,borderColor:theme.colors.border,backgroundColor:theme.colors.surface2}}>
      <View style={{flexDirection:'row',alignItems:'center',gap:8}}>
        <Pressable accessibilityRole="button" accessibilityLabel={'打开待操作会话 '+notice.title} disabled={!navigation}
          onPress={open} onHoverIn={()=>setPaused(true)} onHoverOut={()=>setPaused(false)}
          onFocus={()=>setPaused(true)} onBlur={()=>setPaused(false)} style={{flex:1,minWidth:0,paddingVertical:2}}>
          <Text numberOfLines={1} style={{fontSize:12,fontWeight:'600',color:theme.colors.statusWarning}}>需要操作 · {notice.title}</Text>
          <Text numberOfLines={1} style={{fontSize:10,color:theme.colors.foregroundMuted}}>{notice.host}{pending.length>1?' · 还有 '+(pending.length-1)+' 项待操作':''}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="关闭操作提醒" disabled={notice.busy}
          onPress={()=>approvalNotices.dismiss(notice.key)} style={{padding:8}}>
          <Text style={{color:theme.colors.foregroundMuted,fontSize:14}}>×</Text>
        </Pressable>
      </View>
      <Pressable disabled={!navigation} onPress={open} accessibilityRole="button" accessibilityLabel="查看操作详情"
        onHoverIn={()=>setPaused(true)} onHoverOut={()=>setPaused(false)} onFocus={()=>setPaused(true)} onBlur={()=>setPaused(false)}>
        <Text numberOfLines={3} style={{fontSize:12,color:theme.colors.foreground}}>{label(notice)}</Text>
      </Pressable>
      {command?<Text numberOfLines={2} style={{fontSize:11,color:theme.colors.foregroundMuted}}>{command}</Text>:null}
      {notice.error?<Text accessibilityRole="alert" style={{fontSize:11,color:theme.colors.statusDanger}}>{notice.error}</Text>:null}
      <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>
        <Pressable accessibilityRole="button" accessibilityLabel="打开待操作会话" disabled={!navigation} onPress={open}
          style={{minHeight:32,justifyContent:'center',paddingHorizontal:6}}>
          <Text style={{fontSize:12,color:theme.colors.foreground}}>打开会话</Text>
        </Pressable>
        {approvalChoices(notice.request).map((choice,index)=><Pressable key={index} accessibilityRole="button"
          accessibilityLabel={choice.label} disabled={notice.busy} onPress={()=>respond(choice)}
          onHoverIn={()=>setPaused(true)} onHoverOut={()=>setPaused(false)} onFocus={()=>setPaused(true)} onBlur={()=>setPaused(false)}
          style={{minHeight:32,justifyContent:'center',maxWidth:'100%',paddingHorizontal:8,borderRadius:6,borderWidth:1,borderColor:theme.colors.border,opacity:notice.busy?0.5:1}}>
          <Text numberOfLines={2} style={{fontSize:12,color:choice.response.behavior==='deny'?theme.colors.foregroundMuted:theme.colors.foreground}}>{notice.busy?'处理中…':choice.label}</Text>
        </Pressable>)}
      </View>
    </View>
  </View>;
}
