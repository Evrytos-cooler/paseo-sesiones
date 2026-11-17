import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { View, useWindowDimensions } from "react-native";
import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
type Bounds={x:number;y:number;width:number;height:number};
type OverlayApi={owner:string|null;show(owner:string,anchor:RefObject<View|null>,content:ReactNode):void;update(owner:string,content:ReactNode):void;close(owner?:string):void};
const Context=createContext<OverlayApi|null>(null);
export function useSubagentOverlay(){const value=useContext(Context);if(!value)throw new Error("Subagent overlay is unavailable");return value;}
export function SubagentOverlay({theme,inSheet=false,children}:{theme:PluginWorkspacePanelProps["theme"];inSheet?:boolean;children:ReactNode}){
 const root=useRef<View>(null),alive=useRef(true),request=useRef(0),active=useRef<string|null>(null),frame=useRef<Bounds>({x:0,y:0,width:300,height:500});
 const viewport=useWindowDimensions();
 const [popup,setPopup]=useState<{owner:string;content:ReactNode;bounds:Bounds;anchor:Bounds}|null>(null);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;request.current++;};},[]);
 const close=useCallback((owner?:string)=>{if(owner&&active.current!==owner)return;active.current=null;request.current++;setPopup(null);},[]);
 const show=useCallback((owner:string,anchor:RefObject<View|null>,content:ReactNode)=>{
  active.current=owner;const version=++request.current;
  const place=(container:Bounds,location:Bounds)=>{
   if(!alive.current||version!==request.current)return;
   frame.current=container;
   const width=Math.max(24,Math.min(260,container.width-12));
   const minTop=Math.max(6,-container.y+48),bottom=Math.min(container.height-6,viewport.height-container.y-16);
   const height=Math.max(24,Math.min(196,bottom-minTop));
   const below=location.y-container.y+location.height+4;
   const preferred=below+height<=bottom?below:location.y-container.y-height-4;
   const x=Math.max(6,Math.min(location.x-container.x+location.width-width,container.width-width-6));
   const y=Math.max(minTop,Math.min(preferred,bottom-height));
   setPopup({owner,content,bounds:{x,y,width,height},anchor:{x:location.x-container.x,y:location.y-container.y,width:location.width,height:location.height}});
  };
  if(root.current?.measureInWindow&&anchor.current?.measureInWindow){root.current.measureInWindow((x,y,width,height)=>{anchor.current?.measureInWindow((ax,ay,aw,ah)=>place({x,y,width,height},{x:ax,y:ay,width:aw,height:ah}));});}
  else place({x:0,y:0,width:300,height:500},{x:160,y:40,width:96,height:24});
 },[viewport.height]);
 const update=useCallback((owner:string,content:ReactNode)=>setPopup(current=>current?.owner===owner?{...current,content}:current),[]);
 const api=useMemo(()=>({owner:popup?.owner??null,show,update,close}),[popup?.owner,show,update,close]);
 const outside=(event:{nativeEvent:{pageX?:number;pageY?:number}})=>{if(!popup)return;const x=(event.nativeEvent.pageX??NaN)-frame.current.x,y=(event.nativeEvent.pageY??NaN)-frame.current.y,b=popup.bounds,a=popup.anchor;const within=(r:Bounds)=>x>=r.x&&x<=r.x+r.width&&y>=r.y&&y<=r.y+r.height;if(Number.isFinite(x)&&Number.isFinite(y)&&!within(b)&&!within(a))close();};
 return <Context.Provider value={api}><View ref={root} collapsable={false} testID="subagent-overlay-root" onPointerDown={outside} onTouchStart={outside}
  style={inSheet?{position:"relative",flex:1,minHeight:0}:{position:"relative",flex:1,minHeight:0}}>
  {children}
  {popup?<View testID="subagent-popover" style={{position:"absolute",left:popup.bounds.x,top:popup.bounds.y,width:popup.bounds.width,maxHeight:popup.bounds.height,zIndex:100,overflow:"hidden",paddingVertical:4,borderRadius:10,borderWidth:1,borderColor:theme.colors.border,backgroundColor:theme.colors.surface2}}>{popup.content}</View>:null}
 </View></Context.Provider>;
}
