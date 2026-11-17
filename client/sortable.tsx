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
import { Animated, PanResponder, Text, View } from "react-native";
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
  pruneRects,
  pruneWorkspaceRects,
  shiftRects,
  upsertRect,
  upsertWorkspaceRect,
} from "./drag-controls";
import {
  DRAG_ARM_DELAY_MS,
  decideDragMove,
  isStationary,
} from "./drag-gesture";
import {
  dragArmFeedback,
  dragCancelFeedback,
  dragDropFeedback,
} from "./drag-haptics";
import { useDragCursor, useReorderKeyboard } from "./web";

export interface TransferIntent { key: string; serverId: string; sourceWorkspaceId: string; targetWorkspaceId: string; }

/**
 * Structural scroll port. A ScrollView ref satisfies it, and host lists such
 * as FlatList can pass a small adapter instead of exposing their internal
 * scroll node.
 */
export interface DragScrollPort {
  scrollTo(options: { y: number; animated?: boolean }): void;
  setNativeProps?(props: Record<string, unknown>): void;
}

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
  begin(group: string, id: string, x: number, y: number): boolean;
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
  scrollRef: RefObject<DragScrollPort | null>;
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
    rects = useRef<DragRect[]>([]),
    workspaceRects = useRef<WorkspaceDropRect[]>([]);
  const viewport = useRef<View>(null),
    bounds = useRef({ left: 0, top: 0, width: 0, height: 0 }),
    pointer = useRef({ x: 0, y: 0 });
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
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
    const d = active.current;
    if (!d) {
      if (timer.current) clearInterval(timer.current);
      timer.current = null;
      return;
    }
    version.current++;
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    active.current = null;
    rects.current = [];
    workspaceRects.current = [];
    previewFrame.current = null;
    setPreview(null);
    setDrag(null);
    setScrollLocked(false);
    if (cancel) {
      if (mobile) dragCancelFeedback();
      return;
    }
    if (d.workspaceTarget && d.source) {
      const target = items.current.get(d.workspaceTarget);
      const destination = target?.enabled ? target.getPlacement().destination : undefined;
      if (destination && destination.serverId === d.source.serverId && destination.workspaceId !== d.source.workspaceId) {
        callbacks.current.onTransfer?.({ key: d.id, serverId: d.source.serverId, sourceWorkspaceId: d.source.workspaceId, targetWorkspaceId: destination.workspaceId });
        if (mobile) dragDropFeedback();
        return;
      }
    }
    if (d.target && items.current.has(itemKey(d.group, d.target))) {
      callbacks.current.onMove(d.group, d.id, d.target, d.edge);
      if (mobile) dragDropFeedback();
    }
  }, [mobile, setScrollLocked]);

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

  // Measure one registered row during an active drag. Shared by the initial
  // begin sweep and by rows that mount later through list virtualization.
  const measureItem = useCallback((key: string, item: Item, token: number) => {
    const d = active.current;
    if (!d) return;
    item.ref.current?.measureInWindow((left, top, width, height) => {
      if (version.current !== token || !active.current || height <= 0) return;
      if (item.group === d.group && item.enabled) {
        rects.current = upsertRect(rects.current, { id: item.id, y: top, height });
      }
      const dest = item.getPlacement().destination;
      if (dest && d.source && dest.serverId === d.source.serverId && dest.workspaceId !== d.source.workspaceId) {
        workspaceRects.current = upsertWorkspaceRect(workspaceRects.current, { id: key, ...dest, x: left, y: top, width, height });
      }
      move(pointer.current.x, pointer.current.y);
    });
  }, [move]);

  const begin = useCallback(
    (group: string, id: string, x: number, y: number): boolean => {
      end(true);
      const siblings = [...items.current.values()].filter(
        (item) => item.group === group && item.enabled,
      );
      const source = siblings.find(item => item.id === id);
      if (!source) return false;
      const placement = source.getPlacement().source;
      const destinations = placement ? [...items.current.values()].filter(item => {
        const dest = item.getPlacement().destination;
        return item.enabled && dest && dest.serverId === placement.serverId && dest.workspaceId !== placement.workspaceId;
      }) : [];
      if (siblings.length < 2 && !destinations.length) return false;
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
          rects.current = upsertRect(rects.current, { id: item.id, y: top, height });
          if (item.id === id) {
            sourceFrame = { left, top, width, height };
            showPreview();
          }
          move(pointer.current.x, pointer.current.y);
        });
      for (const item of destinations)
        measureItem(itemKey(item.group, item.id), item, token);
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
        // Shift immediately for responsive hit testing, then re-measure so
        // drift and newly virtualized rows are corrected on the next frame.
        rects.current = shiftRects(rects.current, delta);
        workspaceRects.current = shiftRects(workspaceRects.current, delta);
        scrollRef.current?.scrollTo({ y: next, animated: false });
        const remeasureToken = version.current;
        setTimeout(() => {
          if (remeasureToken !== version.current || !active.current) return;
          for (const [key, item] of items.current)
            measureItem(key, item, remeasureToken);
        }, 0);
        move(pointer.current.x, pointer.current.y);
      }, 40);
      return true;
    },
    [end, move, metrics, scrollRef, position, setScrollLocked, measureItem],
  );
  const register = useCallback(
    (item: Item) => {
      const key = itemKey(item.group, item.id);
      items.current.set(key, item);
      const d = active.current;
      // A virtualized row can mount after begin(); measure it straight away so
      // scrolled-into-view rows remain valid drop targets.
      if (d && item.enabled) {
        const token = version.current;
        measureItem(key, item, token);
      }
      return () => {
        items.current.delete(key);
        const live = new Set(items.current.keys());
        rects.current = pruneRects(rects.current, new Set([...items.current.values()].filter(row => row.group === active.current?.group && row.enabled).map(row => row.id)));
        workspaceRects.current = pruneWorkspaceRects(workspaceRects.current, live);
        const current = active.current;
        if (current?.group === item.group && current.id === item.id) {
          end(true);
          return;
        }
        if (current && (current.target === item.id || current.workspaceTarget === key)) {
          active.current = { ...current, target: null, workspaceTarget: null };
          setDrag(active.current);
          move(pointer.current.x, pointer.current.y);
        }
      };
    },
    [end, measureItem, move],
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
    // Background order refreshes must not cancel a gesture the user is still
    // holding; stale drag state is already reset on every explicit end().
    if (!active.current) end(true);
  }, [orderSignature, end]);
  useEffect(
    () => () => {
      version.current++;
      if (timer.current) clearInterval(timer.current);
      timer.current = null;
      active.current = null;
      setScrollLocked(false);
    },
    [setScrollLocked],
  );
  return (
    <Context.Provider value={{ drag, register, begin, move, end, step }}>
      <View ref={viewport} collapsable={false} style={{ flex: 1, minHeight: 0, minWidth: 0 }}>
        {children}
        {drag && preview ? (
          <DragPreview info={preview.info} size={preview} position={position} highlight={Boolean(drag.workspaceTarget)} />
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
    [armActive, setArmActive] = useState(false),
    startPoint = useRef({ x: 0, y: 0 }),
    currentPoint = useRef({ x: 0, y: 0 });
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
          setArmActive(false);
          if ((event.nativeEvent.touches?.length ?? 1) > 1) return;
          const touch = event.nativeEvent.touches?.[0];
          startPoint.current = {
            x: touch?.pageX ?? event.nativeEvent.pageX,
            y: touch?.pageY ?? event.nativeEvent.pageY,
          };
          currentPoint.current = { ...startPoint.current };
          if (!latest.current.mobile) {
            handle.current?.focus();
            const p = latest.current;
            if (p.enabled && p.controller?.begin(p.group, p.id, currentPoint.current.x, currentPoint.current.y))
              armed.current = true;
            return;
          }
          // Mobile: long-press arming mirrors the sidebar gesture rules. The
          // row only claims the drag after the finger stays still; vertical
          // scrolls and horizontal swipes keep their ownership.
          delay.current = setTimeout(() => {
            delay.current = null;
            const p = latest.current;
            if (
              !p.enabled ||
              armed.current ||
              !isStationary(startPoint.current, currentPoint.current)
            )
              return;
            if (p.controller?.begin(p.group, p.id, currentPoint.current.x, currentPoint.current.y)) {
              armed.current = true;
              setArmActive(true);
              dragArmFeedback();
            }
          }, DRAG_ARM_DELAY_MS);
        },
        onPanResponderMove: (event, gesture) => {
          currentPoint.current = { x: gesture.moveX, y: gesture.moveY };
          if (!armed.current) {
            if (!latest.current.mobile) return;
            const decision = decideDragMove({
              dragArmed: false,
              didStartDrag: false,
              startPoint: startPoint.current,
              currentPoint: currentPoint.current,
            });
            // Any deliberate scroll, swipe or large drift cancels the pending
            // long press; terminationRequest stays granted to the scroller.
            if (decision !== "none") clear();
            return;
          }
          if (event.nativeEvent.touches && event.nativeEvent.touches.length > 1) {
            clear();
            latest.current.controller?.end(true);
            armed.current = false;
            setArmActive(false);
            return;
          }
          latest.current.controller?.move(gesture.moveX, gesture.moveY);
        },
        onPanResponderRelease: () => {
          clear();
          if (armed.current) latest.current.controller?.end();
          armed.current = false;
          setArmActive(false);
        },
        onPanResponderTerminationRequest: () => !armed.current,
        onPanResponderTerminate: () => {
          clear();
          if (armed.current) latest.current.controller?.end(true);
          armed.current = false;
          setArmActive(false);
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
  const handleActive = armActive || Boolean(dragging);
  return (
    <View
      ref={row}
      collapsable={false}
      style={{
        flexDirection: "row",
        alignItems: "center",
        minWidth: 0,
        opacity: dragging ? 0.4 : 1,
      }}
    >
      {shortcutHints && !mobile ? <View testID="session-shortcut-number" pointerEvents="none"
        accessibilityElementsHidden={!showShortcutHints || !shortcutNumber}
        importantForAccessibility={showShortcutHints && shortcutNumber ? "auto" : "no-hide-descendants"}
        style={{position:"absolute",left:-14,width:12,top:0,bottom:0,alignItems:"center",justifyContent:"center"}}>
        <Text accessibilityLabel={showShortcutHints && shortcutNumber ? "Command "+shortcutNumber : undefined}
          style={{fontSize:10,fontWeight:"700",color:theme.colors.foreground,opacity:showShortcutHints && shortcutNumber ? 1 : 0}}>{shortcutNumber??""}</Text>
      </View> : null}
      {dragging ? <View pointerEvents="none" testID="drag-source-placeholder" style={{ position: "absolute", top: 2, bottom: 2, left: 0, right: 0, borderWidth: 1, borderStyle: "dashed", borderColor: theme.colors.foregroundMuted, borderRadius: 8 }} /> : null}
      {destinationHighlighted ? <View pointerEvents="none" testID="workspace-drop-highlight" style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, borderWidth: 2, borderColor: theme.colors.accent, borderRadius: 8 }} /> : null}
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
            ? "Hold still, then drag up or down to reorder"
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
          width: mobile ? 44 : 18,
          alignSelf: "stretch",
          minHeight: mobile ? 44 : 28,
          alignItems: "center",
          justifyContent: "center",
          borderRadius: 6,
          opacity: enabled ? (handleActive ? 1 : 0.6) : 0.2,
          backgroundColor: handleActive && enabled ? theme.colors.surface2 : "transparent",
        }}
      >
        <Icon
          name="GripVertical"
          size={14}
          color={handleActive && enabled ? theme.colors.accent : theme.colors.foregroundMuted}
        />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>{children}</View>
      {target ? (
        <View
          pointerEvents="none"
          testID="drop-indicator"
          style={{
            position: "absolute",
            left: 6,
            right: 6,
            height: 3,
            borderRadius: 2,
            backgroundColor: theme.colors.accent,
            ...(edge === "before" ? { top: -1 } : { bottom: -1 }),
          }}
        />
      ) : null}
    </View>
  );
}
