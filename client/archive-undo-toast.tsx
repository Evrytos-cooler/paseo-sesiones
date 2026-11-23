import { useState } from "react";
import { Text, View } from "react-native";
import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Pressable } from "./hover-pressable";
import { TruncatedTitle } from "./truncated-title";
import type { ArchiveUndoEntry } from "./archive-undo";
export function UndoArchiveToast({ entries, theme, bottom = 12, onUndo, onDismiss }: {
  entries: readonly ArchiveUndoEntry[]; theme: PluginWorkspacePanelProps["theme"]; bottom?: number;
  onUndo(entry: ArchiveUndoEntry): void; onDismiss(entry: ArchiveUndoEntry): void;
}) {
  const [expanded, setExpanded] = useState(false);
  if (!entries.length) return null;
  const visible = expanded ? entries : [entries[0]];
  return <Pressable pointerEvents="box-none" testID="archive-undo-layer"
    style={{ position: "absolute", bottom, left: 12, right: 12, alignItems: "center" }}
    onHoverIn={() => setExpanded(true)} onHoverOut={() => setExpanded(false)}>
    <View accessibilityLiveRegion="polite" testID="archive-undo-stack"
      style={{ maxWidth: 360, width: "100%", gap: 4, alignItems: "stretch" }}>
      {visible.map((entry, index) => (
        <View key={`${entry.serverId}:${entry.rootId}`} testID="archive-undo-toast"
          style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 12, paddingRight: 4,
            borderRadius: 10, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface2,
            opacity: index === 0 && entries.length > 1 && !expanded ? 1 : 1 }}>
          <TruncatedTitle name={entry.name} style={{ flex: 1, minWidth: 0, fontSize: 12, color: theme.colors.foreground }} />
          <Pressable accessibilityRole="button" accessibilityLabel={`Undo archive ${entry.name}`}
            onPress={() => onUndo(entry)} style={{ minHeight: 44, paddingHorizontal: 10, justifyContent: "center" }}>
            <Text style={{ color: theme.colors.foreground, fontSize: 12 }}>Undo</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={`Dismiss archive notice for ${entry.name}`}
            onPress={() => onDismiss(entry)} style={{ minWidth: 32, minHeight: 44, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: 18 }}>×</Text>
          </Pressable>
        </View>
      ))}
      {!expanded && entries.length > 1 ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Show ${entries.length - 1} more archive notices`}
          onPress={() => setExpanded(true)} testID="archive-undo-more"
          style={{ alignSelf: "center", minHeight: 28, paddingHorizontal: 12, justifyContent: "center", borderRadius: 8, backgroundColor: theme.colors.surface2 }}>
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>+{entries.length - 1} more</Text>
        </Pressable>
      ) : null}
    </View>
  </Pressable>;
}
