import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { Animated, PanResponder, ScrollView, Text, View } from "react-native";
import { Icon } from "@getpaseo/plugin/client/react-native";
import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import type { Edge, OrderGroups } from "./manual-order";
import {
  DragPreview,
  type PreviewInfo,
  type PreviewStatus,
} from "./drag-preview";
import {
  dropTarget,
  workspaceDropTarget,
  type WorkspaceAddress,
  type WorkspaceDropRect,
  scrollStep,
  previewPosition,
  type DragRect,
} from "./drag-controls";
import { useDragCursor, useReorderKeyboard } from "./web";
export interface TransferIntent { key: string; serverId: string; sourceWorkspaceId: string; targetWorkspaceId: string; }
interface Item {
  group: string;
  id: string;
  ref: RefObject<View | null>;
  enabled: boolean;
  getPreview(): PreviewInfo;
  getPlacement(): { source?: WorkspaceAddress; destination?: WorkspaceAddress };
}
interface Drag {
  group: string;
  id: string;
  target: string | null;
  source?: WorkspaceAddress;
  workspaceTarget: string | null;
  edge: Edge;
}
export interface ScrollMetrics {
  offset: number;
  contentHeight: number;
  viewportHeight: number;
}
interface Controller {
  drag: Drag | null;
  register(item: Item): () => void;
  begin(group: string, id: string, x: number, y: number): void;
  move(x: number, y: number): void;
  end(cancel?: boolean): void;
  step(group: string, id: string, direction: -1 | 1): void;
}
const Context = createContext<Controller | null>(null);
export function DragProvider({
  children,
  onMove,
  onTransfer,
  onStart,
  scrollRef,
  metrics,
  orders,
  mobile = false,
  onScrollLockChange,
}: {
  children: ReactNode;
  mobile?: boolean;
  onScrollLockChange?(locked:boolean):void;
  orders: OrderGroups;
  onMove(group: string, id: string, target: string, edge: Edge): void;
  onTransfer?(intent: TransferIntent): void;
  onStart(): void;
  scrollRef: RefObject<ScrollView | null>;
  metrics: RefObject<ScrollMetrics>;
}) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const [preview, setPreview] = useState<{
    info: PreviewInfo;
    width: number;
    height: number;
  } | null>(null);
  const position = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const previewFrame = useRef<{
    width: number;
    height: number;
    grab: { x: number; y: number };
  } | null>(null);
  const active = useRef<Drag | null>(null),
    items = useRef(new Map<string, Item>()),
    rects = useRef<DragRect[]>([]);
  const viewport = useRef<View>(null),
    bounds = useRef({ left: 0, top: 0, width: 0, height: 0 }),
    pointer = useRef({ x: 0, y: 0 });
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const workspaceRects = useRef<WorkspaceDropRect[]>([]);
  const version = useRef(0),
    callbacks = useRef({ onMove, onTransfer, onStart, orders, onScrollLockChange });
  callbacks.current = { onMove, onTransfer, onStart, orders, onScrollLockChange };
  const itemKey = (group: string, id: string) => JSON.stringify([group, id]);
  const scrollLocked = useRef(false);
  const setScrollLocked = useCallback((locked:boolean) => {
    if(!mobile || scrollLocked.current===locked)return;
    scrollLocked.current=locked;
    // Imperative update closes the native gesture race before React commits scrollEnabled.
    scrollRef.current?.setNativeProps?.({scrollEnabled:!locked});
    callbacks.current.onScrollLockChange?.(locked);
  },[mobile,scrollRef]);
  const end = useCallback((cancel = false) => {
    version.current++;
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    const d = active.current;
    active.current = null;
    rects.current = [];
    workspaceRects.current = [];
    previewFrame.current = null;
    setPreview(null);
    setDrag(null);
    setScrollLocked(false);
    if (cancel || !d) return;
    if (d.workspaceTarget && d.source) {
      const target = items.current.get(d.workspaceTarget);
      const destination = target?.enabled ? target.getPlacement().destination : undefined;
      if (destination && destination.serverId === d.source.serverId && destination.workspaceId !== d.source.workspaceId)
        callbacks.current.onTransfer?.({ key: d.id, serverId: d.source.serverId, sourceWorkspaceId: d.source.workspaceId, targetWorkspaceId: destination.workspaceId });
    } else if (d.target && items.current.has(itemKey(d.group, d.target)))
      callbacks.current.onMove(d.group, d.id, d.target, d.edge);
  }, [setScrollLocked]);
  const move = useCallback(
    (x: number, y: number) => {
      pointer.current = { x, y };
      const d = active.current;
      if (!d) return;
      const frame = previewFrame.current;
      if (frame)
        position.setValue(
          previewPosition(pointer.current, bounds.current, frame, frame.grab),
        );
      const workspaceTarget = d.source ? workspaceDropTarget(workspaceRects.current, d.source, x, y) : null;
      const target = workspaceTarget ? null : dropTarget(rects.current, d.id, y);
      if (
        d.workspaceTarget !== (workspaceTarget?.id ?? null) ||
        d.target !== (target?.id ?? null) ||
        d.edge !== (target?.edge ?? "before")
      ) {
        active.current = {
          ...d,
          workspaceTarget: workspaceTarget?.id ?? null,
          target: target?.id ?? null,
          edge: target?.edge ?? "before",
        };
        setDrag(active.current);
      }
    },
    [position],
  );
  const begin = useCallback(
    (group: string, id: string, x: number, y: number) => {
      end(true);
      const siblings = [...items.current.values()].filter(
        (item) => item.group === group && item.enabled,
      );
      const source = siblings.find(item => item.id === id);
      if (!source) return;
      const placement = source.getPlacement().source;
      const destinations = placement ? [...items.current.values()].filter(item => {
        const dest = item.getPlacement().destination;
        return item.enabled && dest && dest.serverId === placement.serverId && dest.workspaceId !== placement.workspaceId;
      }) : [];
      if (siblings.length < 2 && !destinations.length) return;
      const token = ++version.current;
      active.current = { group, id, source: placement, workspaceTarget: null, target: null, edge: "before" };
      pointer.current = { x, y };
      setDrag(active.current);
      setScrollLocked(true);
      callbacks.current.onStart();
      bounds.current = { left: 0, top: 0, width: 0, height: 0 };
      let sourceFrame:
        | { left: number; top: number; width: number; height: number }
        | undefined;
      const showPreview = () => {
        if (version.current !== token || !sourceFrame || !bounds.current.width)
          return;
        const width = Math.min(sourceFrame.width, bounds.current.width),
          height = sourceFrame.height;
        const grab = { x: x - sourceFrame.left, y: y - sourceFrame.top };
        previewFrame.current = { width, height, grab };
        position.setValue(
          previewPosition(
            pointer.current,
            bounds.current,
            { width, height },
            grab,
          ),
        );
        setPreview({ info: source.getPreview(), width, height });
      };
      viewport.current?.measureInWindow((left, top, width, height) => {
        if (version.current !== token) return;
        bounds.current = { left, top, width, height };
        showPreview();
      });
      for (const item of siblings)
        item.ref.current?.measureInWindow((left, top, width, height) => {
          if (version.current !== token || height <= 0) return;
          rects.current.push({ id: item.id, y: top, height });
          if (item.id === id) {
            sourceFrame = { left, top, width, height };
            showPreview();
          }
          move(pointer.current.x, pointer.current.y);
        });
      for (const item of destinations) item.ref.current?.measureInWindow((left, top, width, height) => {
        if (version.current !== token || height <= 0) return;
        const dest = item.getPlacement().destination;
        if (dest) workspaceRects.current.push({ id: itemKey(item.group, item.id), ...dest, x: left, y: top, width, height });
        move(pointer.current.x, pointer.current.y);
      });
      timer.current = setInterval(() => {
        if (!active.current || !bounds.current.height) return;
        const m = metrics.current;
        const next = scrollStep(
          pointer.current.y,
          bounds.current.top,
          bounds.current.height,
          m.offset,
          m.contentHeight,
        );
        if (next === m.offset) return;
        const delta = next - m.offset;
        m.offset = next;
        rects.current = rects.current.map((row) => ({
          ...row,
          y: row.y - delta,
        }));
        workspaceRects.current = workspaceRects.current.map(row => ({ ...row, y: row.y - delta }));
        scrollRef.current?.scrollTo({ y: next, animated: false });
        move(pointer.current.x, pointer.current.y);
      }, 40);
    },
    [end, move, metrics, scrollRef, position, setScrollLocked],
  );
  const register = useCallback(
    (item: Item) => {
      const key = itemKey(item.group, item.id);
      items.current.set(key, item);
      return () => {
        items.current.delete(key);
        if (
          active.current?.group === item.group &&
          active.current.id === item.id
        )
          end(true);
      };
    },
    [end],
  );
  const step = useCallback((group: string, id: string, direction: -1 | 1) => {
    const visible = new Set(
      [...items.current.values()]
        .filter((item) => item.group === group && item.enabled)
        .map((item) => item.id),
    );
    const siblings = (callbacks.current.orders[group] || []).filter((key) =>
      visible.has(key),
    );
    const index = siblings.indexOf(id),
      target = siblings[index + direction];
    if (index >= 0 && target)
      callbacks.current.onMove(
        group,
        id,
        target,
        direction < 0 ? "before" : "after",
      );
  }, []);
  const orderSignature = JSON.stringify(orders);
  useEffect(() => {
    end(true);
  }, [orderSignature, end]);
  useEffect(
    () => () => {
      version.current++;
      if (timer.current) clearInterval(timer.current);
      active.current = null;
      setScrollLocked(false);
    },
    [setScrollLocked],
  );
  return (
    <Context.Provider value={{ drag, register, begin, move, end, step }}>
      <View ref={viewport} collapsable={false} style={{ flex: 1 }}>
        {children}
        {drag && preview ? (
          <DragPreview info={preview.info} size={preview} position={position} />
        ) : null}
      </View>
    </Context.Provider>
  );
}
export function SortableRow({
  shortcutNumber,
  showShortcutHints = false,
  shortcutHints = false,
  group,
  id,
  name,
  mobile,
  enabled,
  theme,
  status,
  sourceWorkspace,
  destinationWorkspace,
  children,
}: {
  shortcutNumber?: number;
  showShortcutHints?: boolean;
  shortcutHints?: boolean;
  group: string;
  id: string;
  name: string;
  mobile: boolean;
  enabled: boolean;
  theme: PluginWorkspacePanelProps["theme"];
  status?: PreviewStatus;
  sourceWorkspace?: WorkspaceAddress;
  destinationWorkspace?: WorkspaceAddress;
  children: ReactNode;
}) {
  const controller = useContext(Context);
  const row = useRef<View>(null),
    handle = useRef<View>(null);
  const latest = useRef({
    controller,
    group,
    id,
    mobile,
    enabled,
    name,
    theme,
    status,
    sourceWorkspace,
    destinationWorkspace,
  });
  latest.current = {
    controller,
    group,
    id,
    mobile,
    enabled,
    name,
    theme,
    status,
    sourceWorkspace,
    destinationWorkspace,
  };
  const delay = useRef<ReturnType<typeof setTimeout> | null>(null),
    armed = useRef(false),
    startY = useRef(0),
    startX = useRef(0);
  const clear = () => {
    if (delay.current) clearTimeout(delay.current);
    delay.current = null;
  };
  useEffect(
    () =>
      controller?.register({
        group,
        id,
        ref: row,
        enabled,
        getPlacement: () => ({ source: latest.current.sourceWorkspace, destination: latest.current.destinationWorkspace }),
        getPreview: () => {
          const p = latest.current;
          return {
            name: p.name,
            theme: p.theme,
            status: p.status,
            kind: p.status
              ? "session"
              : p.group.startsWith('["projects"')
                ? "project"
                : "workspace",
          };
        },
      }),
    [controller?.register, group, id, enabled],
  );
  useEffect(() => () => clear(), []);
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => latest.current.enabled,
        onMoveShouldSetPanResponder: () => armed.current,
        onPanResponderGrant: (event) => {
          clear();
          armed.current = false;
          startY.current = event.nativeEvent.pageY;
          startX.current = event.nativeEvent.pageX;
          if (!latest.current.mobile) handle.current?.focus();
          const begin = () => {
            const p = latest.current;
            if (!p.enabled) return;
            armed.current = true;
            p.controller?.begin(p.group, p.id, startX.current, startY.current);
          };
          if (latest.current.mobile) delay.current = setTimeout(begin, 350);
          else begin();
        },
        onPanResponderMove: (_, gesture) => {
          if (!armed.current) {
            if (Math.abs(gesture.dx) > 8 || Math.abs(gesture.dy) > 8) clear();
            return;
          }
          latest.current.controller?.move(gesture.moveX, gesture.moveY);
        },
        onPanResponderRelease: () => {
          clear();
          if (armed.current) latest.current.controller?.end();
          armed.current = false;
        },
        onPanResponderTerminationRequest: () => !armed.current,
        onPanResponderTerminate: () => {
          clear();
          latest.current.controller?.end(true);
          armed.current = false;
        },
      }),
    [],
  );
  useReorderKeyboard(
    handle,
    enabled && !mobile,
    (direction) => controller?.step(group, id, direction),
    () => controller?.end(true),
  );
  const dragging =
    controller?.drag?.group === group && controller.drag.id === id;
  useDragCursor(handle, enabled && !mobile, Boolean(dragging && !mobile));
  const target =
    controller?.drag?.group === group && controller.drag.target === id;
  const edge = controller?.drag?.edge;
  const destinationHighlighted = controller?.drag?.workspaceTarget === JSON.stringify([group, id]);
  return (
    <View
      ref={row}
      collapsable={false}
      style={{
        flexDirection: "row",
        alignItems: "center",
        minWidth: 0,
        opacity: dragging ? 0.45 : 1,
      }}
    >
      {shortcutHints && !mobile ? <View testID="session-shortcut-number" pointerEvents="none"
        accessibilityElementsHidden={!showShortcutHints || !shortcutNumber}
        importantForAccessibility={showShortcutHints && shortcutNumber ? "auto" : "no-hide-descendants"}
        style={{position:"absolute",left:-14,width:12,top:0,bottom:0,alignItems:"center",justifyContent:"center"}}>
        <Text accessibilityLabel={showShortcutHints && shortcutNumber ? "Command "+shortcutNumber : undefined}
          style={{fontSize:10,fontWeight:"700",color:theme.colors.foreground,opacity:showShortcutHints && shortcutNumber ? 1 : 0}}>{shortcutNumber??""}</Text>
      </View> : null}
      {destinationHighlighted ? <View pointerEvents="none" testID="workspace-drop-highlight" style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, borderWidth: 2, borderColor: theme.colors.foreground, borderRadius: 6 }} /> : null}
      <View
        ref={handle}
        {...pan.panHandlers}
        accessible
        focusable={enabled}
        pointerEvents={enabled ? "auto" : "none"}
        accessibilityState={{ disabled: !enabled }}
        accessibilityRole="button"
        accessibilityLabel={`Reorder ${name}`}
        accessibilityHint={
          mobile
            ? "Hold then drag up or down to reorder"
            : "Drag to reorder, or press Alt+Arrow Up/Down"
        }
        accessibilityActions={[
          { name: "decrement", label: "Move up" },
          { name: "increment", label: "Move down" },
        ]}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === "decrement")
            controller?.step(group, id, -1);
          if (event.nativeEvent.actionName === "increment")
            controller?.step(group, id, 1);
        }}
        style={{
          width: mobile ? 24 : 18,
          alignSelf: "stretch",
          minHeight: mobile ? 44 : 28,
          alignItems: "center",
          justifyContent: "center",
          opacity: enabled ? 0.6 : 0.2,
        }}
      >
        <Icon
          name="GripVertical"
          size={14}
          color={theme.colors.foregroundMuted}
        />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>{children}</View>
      {target ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            height: 2,
            backgroundColor: theme.colors.foreground,
            ...(edge === "before" ? { top: 0 } : { bottom: 0 }),
          }}
        />
      ) : null}
    </View>
  );
}
