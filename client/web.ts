import { useEffect, useRef, type RefObject } from "react";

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
