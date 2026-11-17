import { useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Easing,
  Platform,
  Text,
  View,
  type StyleProp,
  type TextStyle,
} from "react-native";
import { useReducedMotion } from "./reduced-motion";
import { orbitFrames, perimeterLength } from "./tag-orbit";
export function StatusTag({
  label,
  working,
  color,
  style,
}: {
  label: string;
  working: boolean;
  color: string;
  style: StyleProp<TextStyle>;
}) {
  const progress = useRef(new Animated.Value(0)).current;
  const [size, setSize] = useState({ width: 0, height: 0 });
  const reduced = useReducedMotion();
  const frames = useMemo(() => {
    if (!size.width || !size.height) return [];
    const length = perimeterLength(size.width, size.height);
    return Array.from({ length: 7 }, (_, i) =>
      orbitFrames(size.width, size.height, (-i * 1.3) / length),
    );
  }, [size.width, size.height]);
  // Keep the attached graph stable when the session list refreshes.
  const transforms = useMemo(
    () =>
      frames.map((frame) => [
        {
          translateX: progress.interpolate({
            inputRange: frame.input,
            outputRange: frame.x,
          }),
        },
        {
          translateY: progress.interpolate({
            inputRange: frame.input,
            outputRange: frame.y,
          }),
        },
      ]),
    [frames, progress],
  );
  const active = working && !reduced && frames.length > 0;
  useEffect(() => {
    progress.setValue(0);
    if (!active) return;
    const animation = Animated.loop(
      Animated.timing(progress, {
        toValue: 1,
        duration: 1800,
        easing: Easing.linear,
        // RNW falls back to JS timing but cannot run the native-loop branch.
        useNativeDriver: Platform.OS !== "web",
        isInteraction: false,
      }),
    );
    animation.start();
    return () => {
      animation.stop();
      progress.setValue(0);
    };
  }, [progress, active, frames]);
  return (
    <View
      style={{ borderRadius: 9, overflow: "hidden", flexShrink: 0 }}
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout;
        setSize((old) =>
          old.width === width && old.height === height
            ? old
            : { width, height },
        );
      }}
    >
      <Text style={style}>{label}</Text>
      {active ? (
        <View
          pointerEvents="none"
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
        >
          {transforms.map((transform, i) => (
            <Animated.View
              key={i}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: 2,
                height: 2,
                borderRadius: 1,
                backgroundColor: color,
                opacity: 1 - i * 0.1,
                transform,
              }}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}
