import { Platform, Vibration } from "react-native";

// Android supports short durations. iOS ignores the duration and vibrates for
// roughly 400ms, so do not substitute a disruptive buzz for the sidebar's light
// haptic. Web and unsupported hosts stay quiet; decoration never blocks dragging.
function pulse(pattern: number): void {
  if (Platform.OS !== "android") return;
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
