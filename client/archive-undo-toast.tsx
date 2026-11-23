import { Text, View } from "react-native";
import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Pressable } from "./hover-pressable";
export function UndoArchiveToast({ count, theme, bottom = 12, onUndo }: {
  count: number; theme: PluginWorkspacePanelProps["theme"]; bottom?: number; onUndo(): void;
}) {
  if (!count) return null;
  return <View pointerEvents="box-none" testID="archive-undo-layer"
    style={{ position: "absolute", bottom, left: 12, right: 12, alignItems: "center" }}>
    <View accessibilityLiveRegion="polite" testID="archive-undo-toast"
      style={{ maxWidth: 360, width: "100%", minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8,
        paddingLeft: 12, paddingRight: 4, borderRadius: 10, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface2 }}>
      <Text numberOfLines={2} style={{ flex: 1, fontSize: 12, color: theme.colors.foreground }}>
        {count === 1 ? "Session archived" : `${count} sessions archived`}
      </Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Undo archive"
        onPress={onUndo} style={{ minHeight: 44, paddingHorizontal: 10, justifyContent: "center" }}>
        <Text style={{ color: theme.colors.foreground, fontSize: 12 }}>Undo</Text>
      </Pressable>
    </View>
  </View>;
}
