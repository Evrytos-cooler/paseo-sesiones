export type SessionShortcutAction = {kind:"jump";index:number}|{kind:"scope";scope:"project"|"todos"};
export interface SessionShortcutInput {key:string;code?:string;metaKey?:boolean;altKey?:boolean;shiftKey?:boolean;ctrlKey?:boolean;isComposing?:boolean;repeat?:boolean;}
export function sessionShortcutAction(event:SessionShortcutInput):SessionShortcutAction|null {
 if(!event.metaKey||event.ctrlKey||event.isComposing)return null;
 if(event.altKey){if(event.code==="Minus"||event.key==="-"||event.key==="–")return{kind:"scope",scope:"project"};if(event.code==="Equal"||event.key==="+"||event.key==="="||event.key==="±")return{kind:"scope",scope:"todos"};return null;}
 if(event.shiftKey)return null;
 const match=/^(?:Digit|Numpad)([1-9])$/.exec(event.code??"")||/^([1-9])$/.exec(event.key);
 return match?{kind:"jump",index:Number(match[1])-1}:null;
}

import { useEffect, useRef, useState, type RefObject } from "react";

export interface MenuPoint {
  x: number;
  y: number;
}
interface MenuEvent {
  clientX: number;
  clientY: number;
  key?: string;
  shiftKey?: boolean;
  preventDefault(): void;
  stopPropagation(): void;
}
interface WebElement {
  addEventListener(type: string, handler: (event: MenuEvent) => void): void;
  removeEventListener(type: string, handler: (event: MenuEvent) => void): void;
  getBoundingClientRect(): {
    left: number;
    top: number;
    width: number;
    height: number;
  };
}
// Browser events stay in this platform adapter. Native View refs never enter DOM code.
export function bindContextMenu(
  element: unknown,
  open: (point: MenuPoint) => void,
): () => void {
  const node = element as Partial<WebElement> | null;
  if (
    !node?.addEventListener ||
    !node.removeEventListener ||
    !node.getBoundingClientRect
  )
    return () => {};
  const web = node as WebElement;
  const contextmenu = (event: MenuEvent) => {
    event.preventDefault();
    event.stopPropagation();
    open({ x: event.clientX, y: event.clientY });
  };
  const keydown = (event: MenuEvent) => {
    if (event.key !== "ContextMenu" && !(event.key === "F10" && event.shiftKey))
      return;
    event.preventDefault();
    event.stopPropagation();
    const bounds = web.getBoundingClientRect();
    open({
      x: bounds.left + Math.min(80, bounds.width / 2),
      y: bounds.top + bounds.height / 2,
    });
  };
  web.addEventListener("contextmenu", contextmenu);
  web.addEventListener("keydown", keydown);
  return () => {
    web.removeEventListener("contextmenu", contextmenu);
    web.removeEventListener("keydown", keydown);
  };
}
export function useContextMenu(
  ref: RefObject<unknown>,
  enabled: boolean,
  onOpen: (point: MenuPoint) => void,
) {
  const callback = useRef(onOpen);
  callback.current = onOpen;
  useEffect(
    () =>
      enabled
        ? bindContextMenu(ref.current, (point) => callback.current(point))
        : undefined,
    [ref, enabled],
  );
}

export function useFullName(
  ref: RefObject<unknown>,
  enabled: boolean,
  name: string,
) {
  useEffect(() => {
    if (!enabled) return;
    const node = ref.current as {
      setAttribute?: (key: string, value: string) => void;
      removeAttribute?: (key: string) => void;
    } | null;
    node?.setAttribute?.("title", name);
    return () => node?.removeAttribute?.("title");
  }, [ref, enabled, name]);
}

export function useReorderKeyboard(
  ref: RefObject<unknown>,
  enabled: boolean,
  onStep: (direction: -1 | 1) => void,
  onCancel: () => void,
) {
  const callbacks = useRef({ onStep, onCancel });
  callbacks.current = { onStep, onCancel };
  useEffect(() => {
    if (!enabled) return;
    const node = ref.current as {
      addEventListener?: (
        type: string,
        fn: (event: MenuEvent & { altKey?: boolean }) => void,
      ) => void;
      removeEventListener?: (
        type: string,
        fn: (event: MenuEvent & { altKey?: boolean }) => void,
      ) => void;
    } | null;
    const keydown = (event: MenuEvent & { altKey?: boolean }) => {
      if (event.key === "Escape") {
        callbacks.current.onCancel();
        return;
      }
      if (
        !event.altKey ||
        (event.key !== "ArrowUp" && event.key !== "ArrowDown")
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      callbacks.current.onStep(event.key === "ArrowUp" ? -1 : 1);
    };
    node?.addEventListener?.("keydown", keydown);
    return () => node?.removeEventListener?.("keydown", keydown);
  }, [ref, enabled]);
}

// Cursor styling stays in the web adapter; native View refs take the no-op path.
declare const document: {
  createElement(name: string): { textContent: string | null; remove(): void };
  head: { appendChild(node: unknown): void };
};
export function useDragCursor(
  ref: RefObject<unknown>,
  enabled: boolean,
  dragging: boolean,
) {
  useEffect(() => {
    const node = ref.current as {
      style?: {
        getPropertyValue(name: string): string;
        setProperty(name: string, value: string): void;
        removeProperty(name: string): void;
      };
    } | null;
    if (!node?.style) return;
    const style = node.style,
      previous = style.getPropertyValue("cursor");
    style.setProperty(
      "cursor",
      dragging ? "grabbing" : enabled ? "grab" : "default",
    );
    let sheet: ReturnType<typeof document.createElement> | undefined;
    if (dragging && typeof document !== "undefined") {
      sheet = document.createElement("style");
      sheet.textContent = "* { cursor: grabbing !important; }";
      document.head.appendChild(sheet);
    }
    return () => {
      sheet?.remove();
      if (previous) style.setProperty("cursor", previous);
      else style.removeProperty("cursor");
    };
  }, [ref, enabled, dragging]);
}

interface ShortcutElement {
 getBoundingClientRect():{width:number;height:number};
 getClientRects?():{length:number}; contains?(target:unknown):boolean;
}
interface ShortcutEvent extends SessionShortcutInput {
 target?:unknown; defaultPrevented?:boolean; preventDefault():void;stopPropagation():void;stopImmediatePropagation?():void;
}
export interface SessionShortcutTarget {
 addEventListener(type:string,handler:(event:ShortcutEvent)=>void,capture?:boolean):void;
 removeEventListener(type:string,handler:(event:ShortcutEvent)=>void,capture?:boolean):void;
 document?:{visibilityState?:string;activeElement?:unknown;addEventListener(type:string,handler:()=>void):void;removeEventListener(type:string,handler:()=>void):void};
}
interface ShortcutRegistration {root:()=>unknown;enabled:()=>boolean;onMeta(value:boolean):void;onAction(action:SessionShortcutAction):boolean;onConflict():void;}
// One dispatcher for all retained panels and separately evaluated host bundles.
export function createSessionShortcutDispatcher(target:SessionShortcutTarget){
 let sequence=0,active=0;const panels=new Map<number,ShortcutRegistration>();
 const visible=(panel:ShortcutRegistration)=>{if(!panel.enabled())return false;const node=panel.root() as Partial<ShortcutElement>|null;if(!node?.getBoundingClientRect)return false;const rect=node.getBoundingClientRect();return rect.width>0&&rect.height>0&&(!node.getClientRects||node.getClientRects().length>0);};
 const selected=(event?:ShortcutEvent)=>{const entries=[...panels].filter(([,p])=>visible(p));return entries.find(([,p])=>(p.root() as ShortcutElement).contains?.(event?.target??target.document?.activeElement))??entries.find(([id])=>id===active)??entries.at(-1);};
 const modifiers=(down:boolean)=>{const chosen=down?selected()?.[0]:null;for(const [id,panel] of panels)panel.onMeta(down&&chosen===id);};
 const down=(event:ShortcutEvent)=>{
  if(target.document?.visibilityState&&target.document.visibilityState!=="visible")return;
  if(!event.metaKey&&event.key!=="Meta"){modifiers(false);return;}
  const candidate=selected(event);if(candidate)active=candidate[0];modifiers(Boolean(event.metaKey||event.key==="Meta"));
  const action=sessionShortcutAction(event);if(!action||!candidate)return;
  // The host's earlier capture listener must be unbound in its public settings.
  if(event.defaultPrevented){candidate[1].onConflict();return;}
  if(event.repeat||candidate[1].onAction(action)){event.preventDefault();event.stopPropagation();event.stopImmediatePropagation?.();}
 };
 const up=(event:ShortcutEvent)=>modifiers(Boolean(event.metaKey&&event.key!=="Meta"));
 const reset=()=>modifiers(false);
 const activate=(event:ShortcutEvent)=>{const match=[...panels].find(([,p])=>visible(p)&&(p.root() as ShortcutElement).contains?.(event.target));if(match)active=match[0];};
 const install=()=>{target.addEventListener("keydown",down,true);target.addEventListener("keyup",up,true);target.addEventListener("blur",reset);target.addEventListener("pointerdown",activate,true);target.addEventListener("focusin",activate,true);target.document?.addEventListener("visibilitychange",reset);};
 const uninstall=()=>{target.removeEventListener("keydown",down,true);target.removeEventListener("keyup",up,true);target.removeEventListener("blur",reset);target.removeEventListener("pointerdown",activate,true);target.removeEventListener("focusin",activate,true);target.document?.removeEventListener("visibilitychange",reset);};
 return {get size(){return panels.size;},register(panel:ShortcutRegistration){if(!panels.size)install();const id=++sequence;panels.set(id,panel);active=id;return()=>{panel.onMeta(false);panels.delete(id);if(!panels.size)uninstall();};}};
}
declare const window:SessionShortcutTarget;
const shortcutsKey=Symbol.for("paseo.sesiones.shortcuts.v1");
export function useSessionShortcuts(root:RefObject<unknown>,enabled:boolean,onAction:(action:SessionShortcutAction)=>boolean){
 const [metaDown,setMetaDown]=useState(false),[conflict,setConflict]=useState(false);
 const callbacks=useRef({enabled,onAction});callbacks.current={enabled,onAction};
 useEffect(()=>{
  if(!enabled||typeof window==="undefined"||!window.addEventListener||!window.document)return;
  const global=globalThis as typeof globalThis&{[shortcutsKey]?:ReturnType<typeof createSessionShortcutDispatcher>};
  const dispatcher=global[shortcutsKey]??(global[shortcutsKey]=createSessionShortcutDispatcher(window));
  const unregister=dispatcher.register({root:()=>root.current,enabled:()=>callbacks.current.enabled,onMeta:setMetaDown,
   onAction:action=>{const result=callbacks.current.onAction(action);if(result)setConflict(false);return result;},onConflict:()=>setConflict(true)});
  return()=>{unregister();if(!dispatcher.size&&global[shortcutsKey]===dispatcher)delete global[shortcutsKey];};
 },[root,enabled]);
 return {metaDown,conflict};
}

// DOM measurement belongs in this adapter; native surfaces use their own mounting lifecycle.
export function isSessionSurfaceVisible(root: unknown): boolean {
  if(typeof window === "undefined") return true;
  if(window.document?.visibilityState === "hidden") return false;
  const node=root as Partial<ShortcutElement>|null;
  if(!node?.getBoundingClientRect)return false;
  const bounds=node.getBoundingClientRect();
  return bounds.width>0&&bounds.height>0&&(!node.getClientRects||node.getClientRects().length>0);
}
