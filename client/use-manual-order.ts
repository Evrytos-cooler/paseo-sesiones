import { useRpc } from "@getpaseo/plugin/client";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { listOrder, listOrderRpc } from "../shared/list-order";
import { createOrderStore, type Inventory } from "./manual-order";
export function useManualOrder(hostId: string, inventory: Inventory[]) {
  const read = useRpc(listOrderRpc.read),
    write = useRpc(listOrderRpc.write);
  const store = useMemo(
    () =>
      createOrderStore({
        read: async () => {
          const result = await read({});
          if (result.status !== "ready") throw new Error(result.error);
          return {
            revision: result.revision,
            values: listOrder.schema.parse(result.values),
          };
        },
        write: async (values, revision) => {
          const result = await write({
            values: { groups: values.groups },
            revision,
          });
          return result.status === "saved"
            ? { ...result, values: listOrder.schema.parse(result.values) }
            : result;
        },
      }),
    [hostId],
  );
  const state = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  const inventoryRef = useRef(inventory);
  inventoryRef.current = inventory;
  const signature = JSON.stringify(inventory);
  useEffect(() => {
    store.resume();
    void store.refresh();
    const timer = setInterval(() => void store.refresh(), 5000);
    return () => {
      clearInterval(timer);
      store.dispose();
    };
  }, [store]);
  useEffect(() => {
    if (state.ready) store.ensure(inventoryRef.current);
  }, [store, signature, state.ready]);
  return { ...state, move: store.move, prepend: store.prepend, retry: store.retry };
}
