import { Animated, Text, View } from "react-native";
import { Icon } from "@getpaseo/plugin/client/react-native";
import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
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
}: {
  info: PreviewInfo;
  size: { width: number; height: number };
  position: Animated.ValueXY;
}) {
  const { theme, status, name, kind } = info;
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
          transform: position.getTranslateTransform(),
          borderRadius: 8,
          borderWidth: 1,
          borderColor: theme.colors.foreground,
          borderLeftWidth: status ? 3 : 1,
          borderLeftColor: status?.color || theme.colors.foreground,
          backgroundColor: theme.colors.surface1,
          flexDirection: "row",
          alignItems: "center",
          paddingHorizontal: 6,
          gap: 7,
          shadowColor: "#000000",
          shadowOpacity: 0.2,
          shadowRadius: 10,
          shadowOffset: { width: 0, height: 4 },
          elevation: 8,
          opacity: 0.97,
        }}
      >
        <Icon
          name="GripVertical"
          size={14}
          color={theme.colors.foregroundMuted}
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
