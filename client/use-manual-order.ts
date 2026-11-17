import { useRpc } from "@getpaseo/plugin/client";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { listOrder, listOrderRpc } from "../shared/list-order";
import { createOrderStore, type Inventory } from "./manual-order";
const stores = new Map<string, { store: ReturnType<typeof createOrderStore>; users: number; poll?: ReturnType<typeof setInterval>; retry?: ReturnType<typeof setTimeout>; release?: () => void }>();
export function stopOrderStores() {
  for (const entry of stores.values()) {
    if (entry.poll) clearInterval(entry.poll);
    if (entry.retry) clearTimeout(entry.retry);
    entry.release?.(); entry.store.dispose();
  }
  stores.clear();
}
export function useManualOrder(hostId: string, inventory: Inventory[]) {
  const read = useRpc(listOrderRpc.read), write = useRpc(listOrderRpc.write);
  const entry = useMemo(() => {
    let entry = stores.get(hostId);
    if (!entry) {
      const store = createOrderStore({
        read: async () => {
          const result = await read({});
          if (result.status !== "ready") throw new Error(result.error);
          return { revision: result.revision, values: listOrder.schema.parse(result.values) };
        },
        write: async (values, revision) => {
          const result = await write({ values: { groups: values.groups }, revision });
          return result.status === "saved" ? { ...result, values: listOrder.schema.parse(result.values) } : result;
        },
      });
      entry = { store, users: 0 };
      stores.set(hostId, entry);
    }
    return entry;
  }, [hostId]);
  const { store } = entry;
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const inventoryRef = useRef(inventory); inventoryRef.current = inventory;
  const signature = JSON.stringify(inventory);
  useEffect(() => {
    entry.users++;
    if (entry.users === 1) {
      store.resume(); void store.refresh();
      // One poll and retry loop per host, not per workspace panel.
      entry.poll = setInterval(() => void store.refresh(), 30_000);
      let failures = 0;
      const recover = () => {
        if (!store.getSnapshot().error) { failures = 0; return; }
        if (entry.retry) return;
        entry.retry = setTimeout(() => { entry.retry = undefined; void store.retry(); }, Math.min(30_000, 1000 * 2 ** Math.min(failures++, 5)));
      };
      entry.release = store.subscribe(recover); recover();
    }
    return () => {
      if (--entry.users === 0) {
        if (entry.poll) clearInterval(entry.poll); entry.poll = undefined;
        if (entry.retry) clearTimeout(entry.retry); entry.retry = undefined;
        entry.release?.(); entry.release = undefined;
        // Keep pending moves and cached order for the next panel; never discard a failed save.
      }
    };
  }, [entry, store]);
  useEffect(() => { if (state.ready) store.ensure(inventoryRef.current); }, [store, signature, state.ready]);
  return { ...state, move: store.move, prepend: store.prepend, retry: store.retry };
}
