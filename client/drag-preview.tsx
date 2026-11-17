import { useEffect, useRef } from "react";
import { Animated, Text, View } from "react-native";
import { Icon } from "@getpaseo/plugin/client/react-native";
import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { useReducedMotion } from "./reduced-motion";
export interface PreviewStatus {
  label: string;
  color: string;
  background: string;
}
export interface PreviewInfo {
  name: string;
  theme: PluginWorkspacePanelProps["theme"];
  status?: PreviewStatus;
  kind: "project" | "workspace" | "session";
}
export function DragPreview({
  info,
  size,
  position,
  highlight = false,
}: {
  info: PreviewInfo;
  size: { width: number; height: number };
  position: Animated.ValueXY;
  highlight?: boolean;
}) {
  const { theme, status, name, kind } = info;
  const reducedMotion = useReducedMotion();
  const enter = useRef(new Animated.Value(reducedMotion ? 1 : 0)).current;
  useEffect(() => {
    if (reducedMotion) {
      enter.setValue(1);
      return;
    }
    enter.setValue(0);
    const animation = Animated.spring(enter, {
      toValue: 1,
      useNativeDriver: true,
      stiffness: 420,
      damping: 26,
      mass: 0.8,
    });
    animation.start();
    return () => animation.stop();
  }, [enter, reducedMotion]);
  return (
    <View
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 1000,
      }}
    >
      <Animated.View
        testID="drag-preview"
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: size.width,
          height: size.height,
          transform: [
            ...position.getTranslateTransform(),
            {
              scale: enter.interpolate({
                inputRange: [0, 1],
                outputRange: reducedMotion ? [1, 1] : [0.96, 1.02],
              }),
            },
          ],
          opacity: enter.interpolate({
            inputRange: [0, 1],
            outputRange: [0.6, 0.98],
          }),
          borderRadius: 10,
          borderWidth: highlight ? 2 : 1,
          borderColor: highlight ? theme.colors.accent : theme.colors.foreground,
          borderLeftWidth: status ? 3 : highlight ? 2 : 1,
          borderLeftColor: status?.color || (highlight ? theme.colors.accent : theme.colors.foreground),
          backgroundColor: theme.colors.surface1,
          flexDirection: "row",
          alignItems: "center",
          paddingHorizontal: 8,
          gap: 7,
          shadowColor: "#000000",
          shadowOpacity: 0.28,
          shadowRadius: 16,
          shadowOffset: { width: 0, height: 6 },
          elevation: 12,
        }}
      >
        <Icon
          name="GripVertical"
          size={14}
          color={highlight ? theme.colors.accent : theme.colors.foregroundMuted}
        />
        {kind !== "session" ? (
          <Icon name="Folder" size={14} color={theme.colors.foregroundMuted} />
        ) : null}
        <Text
          numberOfLines={1}
          style={{
            flex: 1,
            minWidth: 0,
            color: theme.colors.foreground,
            fontSize: kind === "workspace" ? 12 : 13,
            fontWeight: kind === "project" ? "600" : "500",
          }}
        >
          {name}
        </Text>
        {status ? (
          <Text
            style={{
              color: status.color,
              backgroundColor: status.background,
              fontSize: 10,
              fontWeight: "700",
              paddingHorizontal: 7,
              paddingVertical: 2,
              borderRadius: 9,
              overflow: "hidden",
            }}
          >
            {status.label}
          </Text>
        ) : null}
      </Animated.View>
    </View>
  );
}
