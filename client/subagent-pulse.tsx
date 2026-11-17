import { isSubagentComplete, SUBAGENT_FADED_OPACITY } from "./subagents";
import { useEffect, useRef, type ReactNode } from "react";
import { Animated, Easing, Platform } from "react-native";
import { useReducedMotion } from "./reduced-motion";

export function SubagentPulse({ session, children }: {
  session: { status: string; archivedAt: string | null; permisos: number; attentionReason: string | null };
  children: ReactNode;
}) {
  const restingOpacity = isSubagentComplete(session) ? SUBAGENT_FADED_OPACITY : 1;
  const opacity = useRef(new Animated.Value(restingOpacity)).current;
  const reduced = useReducedMotion();
  const running = (session.status === "running" || session.status === "initializing") &&
    !session.archivedAt && !session.permisos && session.attentionReason !== "permission" && session.attentionReason !== "error";
  const active = running && !reduced;
  useEffect(() => {
    opacity.setValue(restingOpacity);
    if (!active) return;
    const config = {
      duration: 1600,
      easing: Easing.inOut(Easing.quad),
      // RNW's native-loop fallback only runs once; use its JS animation driver.
      useNativeDriver: Platform.OS !== "web",
      isInteraction: false,
    };
    const pulse = Animated.loop(Animated.sequence([
      Animated.timing(opacity, { ...config, toValue: SUBAGENT_FADED_OPACITY }),
      Animated.timing(opacity, { ...config, toValue: 1 }),
    ]));
    pulse.start();
    return () => { pulse.stop(); opacity.setValue(restingOpacity); };
  }, [active, restingOpacity, opacity]);
  return <Animated.View testID="subagent-pulse" pointerEvents="none" style={{ opacity }}>{children}</Animated.View>;
}
