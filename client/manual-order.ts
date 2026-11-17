export type OrderGroups = Record<string, string[]>;
export interface OrderDocument {
  groups: OrderGroups;
}
export interface Inventory {
  key: string;
  ids: string[];
  placement: "start" | "end";
}
export type Edge = "before" | "after";
type Operation =
  | { kind: "ensure"; inventory: Inventory }
  | { kind: "prepend"; group: string; id: string }
  | { kind: "move"; group: string; id: string; target: string; edge: Edge };
export const groupKey = (...parts: string[]) => JSON.stringify(parts);
const unique = (ids: readonly string[]) => [...new Set(ids)];
export function mergeOrder(
  saved: readonly string[] | undefined,
  current: readonly string[],
  placement: "start" | "end",
): string[] {
  if (!saved) return unique(current);
  const known = unique(saved),
    set = new Set(known),
    fresh = unique(current).filter((id) => !set.has(id));
  return placement === "start" ? [...fresh, ...known] : [...known, ...fresh];
}
export function prependItem(order: readonly string[], id: string): string[] { return [id, ...order.filter(value => value !== id)]; }
export function moveItem(
  order: readonly string[],
  id: string,
  target: string,
  edge: Edge,
): string[] {
  if (id === target || !order.includes(id) || !order.includes(target))
    return [...order];
  const next = order.filter((value) => value !== id);
  next.splice(next.indexOf(target) + (edge === "after" ? 1 : 0), 0, id);
  return next;
}
export function orderItems<T>(
  items: readonly T[],
  saved: readonly string[] | undefined,
  key: (item: T) => string,
  placement: "start" | "end" = "end",
): T[] {
  const map = new Map(items.map((item) => [key(item), item]));
  return mergeOrder(saved, [...map.keys()], placement).flatMap((id) => {
    const item = map.get(id);
    return item === undefined ? [] : [item];
  });
}
function apply(groups: OrderGroups, ops: readonly Operation[]): OrderGroups {
  let next = groups;
  for (const op of ops) {
    const key = op.kind === "ensure" ? op.inventory.key : op.group;
    const ids =
      op.kind === "ensure"
        ? mergeOrder(next[key], op.inventory.ids, op.inventory.placement)
        : op.kind === "prepend" ? prependItem(next[key] || [], op.id)
        : moveItem(next[key] || [], op.id, op.target, op.edge);
    if (JSON.stringify(ids) !== JSON.stringify(next[key]))
      next = { ...next, [key]: ids };
  }
  return next;
}
export interface OrderSnapshot {
  groups: OrderGroups;
  ready: boolean;
  saving: boolean;
  retrying: boolean;
  error: string | null;
}
interface Port {
  read(): Promise<{ revision: string; values: OrderDocument }>;
  write(
    values: OrderDocument,
    revision: string,
  ): Promise<
    | { status: "saved"; revision: string; values: OrderDocument }
    | { status: "conflict" }
    | { status: "invalid"; error: string }
  >;
}
export function createOrderStore(port: Port) {
  let server: OrderGroups = {},
    revision = "",
    pending: Operation[] = [],
    disposed = false;
  let state: OrderSnapshot = {
    groups: {},
    ready: false,
    saving: false,
    retrying: false,
    error: null,
  };
  let run: Promise<void> | null = null;
  let reading: Promise<void> | null = null;
  let retrying: Promise<void> | null = null;
  const listeners = new Set<() => void>();
  const publish = (patch: Partial<OrderSnapshot> = {}) => {
    state = { ...state, ...patch, groups: apply(server, pending) };
    if (!disposed) for (const listener of listeners) listener();
  };
  const read = async () => {
    const result = await port.read();
    server = result.values.groups;
    revision = result.revision;
    publish({ ready: true });
  };
  const drain = () => {
    if (run || reading || !state.ready || state.error)
      return run || reading || Promise.resolve();
    run = (async () => {
      publish({ saving: true });
      try {
        let conflicts = 0;
        while (pending.length) {
          const batch = pending.slice(),
            groups = apply(server, batch);
          if (groups === server) {
            pending.splice(0, batch.length);
            publish();
            continue;
          }
          const result = await port.write({ groups }, revision);
          if (result.status === "conflict") {
            if (++conflicts > 3)
              throw new Error(
                "Order changed on another client. Retry to save.",
              );
            await read();
            continue;
          }
          if (result.status === "invalid") throw new Error(result.error);
          server = result.values.groups;
          revision = result.revision;
          pending.splice(0, batch.length);
          conflicts = 0;
          publish();
        }
      } catch (e) {
        publish({ error: e instanceof Error ? e.message : String(e) });
      } finally {
        publish({ saving: false });
      }
    })().finally(() => {
      run = null;
      if (pending.length && !state.error) void drain();
    });
    return run;
  };
  const enqueue = (op: Operation) => {
    if (disposed) return;
    pending.push(op);
    publish();
    void drain();
  };
  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    refresh() {
      if (disposed || run || pending.length || retrying) return Promise.resolve();
      if (reading) return reading;
      reading = (async () => {
        try {
          await read();
          publish({ error: null });
        } catch (e) {
          publish({ error: String(e) });
        }
      })().finally(() => {
        reading = null;
        if (pending.length && !state.error) void drain();
      });
      return reading;
    },
    ensure(inventories: readonly Inventory[]) {
      if (!state.ready || disposed) return;
      for (const inventory of inventories) {
        if (
          JSON.stringify(
            mergeOrder(
              state.groups[inventory.key],
              inventory.ids,
              inventory.placement,
            ),
          ) !== JSON.stringify(state.groups[inventory.key])
        )
          enqueue({ kind: "ensure", inventory });
      }
    },
    prepend(group: string, id: string) {
      enqueue({ kind: "prepend", group, id });
    },
    move(group: string, id: string, target: string, edge: Edge) {
      const current = state.groups[group] || [];
      if (
        !state.ready ||
        !current.includes(id) ||
        !current.includes(target) ||
        id === target
      )
        return;
      enqueue({ kind: "move", group, id, target, edge });
    },
    retry() {
      if (disposed) return Promise.resolve();
      if (retrying) return retrying;
      retrying = Promise.resolve().then(async () => {
        publish({ retrying: true, saving: true });
        // Finish any existing work before acquiring a fresh revision.
        while (run || reading) await (run || reading);
        if (disposed) return;
        reading = (async () => {
          try {
            await read();
            publish({ error: null });
          } catch (e) {
            publish({ error: e instanceof Error ? e.message : String(e) });
          }
        })().finally(() => { reading = null; });
        await reading;
        // Pending operations are rebased by drain; never replace the remote document wholesale.
        if (!disposed && !state.error) await drain();
      }).finally(() => {
        retrying = null;
        publish({ retrying: false, saving: Boolean(run) });
      });
      return retrying;
    },
    async flush() {
      while (retrying || run || reading) await (retrying || run || reading);
    },
    resume() {
      disposed = false;
    },
    dispose() {
      disposed = true;
      listeners.clear();
    },
  };
}
