import { Vibration } from "react-native";

// Haptic feedback for drag lifecycle events. Vibration is a no-op on hosts
// without a vibrator (including most browsers), and every call is guarded so
// a missing native module can never break the gesture itself.
function pulse(pattern: number): void {
  try {
    Vibration.vibrate(pattern);
  } catch {
    // Host does not expose vibration; haptics are purely decorative.
  }
}

/** Fired when a stationary long press arms into an active drag. */
export function dragArmFeedback(): void {
  pulse(10);
}

/** Fired when a drag ends with an actual reorder or transfer. */
export function dragDropFeedback(): void {
  pulse(15);
}

/** Fired when a drag is cancelled without applying any change. */
export function dragCancelFeedback(): void {
  pulse(8);
}
