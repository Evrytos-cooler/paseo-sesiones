import { useSyncExternalStore } from "react";
import { AccessibilityInfo } from "react-native";
// One subscription for the whole panel module, shared by all status tags.
// Some RNW versions key callbacks by their string form, so per-tag callbacks collide.
const listeners = new Set<() => void>();
let reduced = true,
  generation = 0;
let subscription: { remove(): void } | undefined;
const snapshot = () => reduced;
const update = (value: boolean) => {
  if (reduced === value) return;
  reduced = value;
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  if (listeners.size === 1) {
    const token = ++generation;
    let changed = false;
    subscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      (value) => {
        changed = true;
        if (token === generation) update(value);
      },
    );
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (token === generation && !changed) update(value);
      })
      .catch(() => {
        if (token === generation && !changed) update(false);
      });
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      generation++;
      subscription?.remove();
      subscription = undefined;
      reduced = true;
    }
  };
};
export function useReducedMotion() {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
