import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Modal } from "@getpaseo/plugin/client/react-native";
import { ScrollView, Text, View } from "react-native";
import { Pressable } from "./hover-pressable";
import type { BatchProgress } from "./batch-actions";
import { T } from "./textos";
type Theme = PluginWorkspacePanelProps["theme"];
export function BatchToolbar({ theme, count, archiveCount, allSelected, hasCandidates, canDelete, running, progress, failures, onSelectAll, onClear, onArchive, onDelete, onExit }: {
  theme: Theme; count: number; archiveCount: number; allSelected: boolean; hasCandidates: boolean; canDelete: boolean; running: boolean; progress: BatchProgress | null; failures: readonly { key: string; name: string; error: string }[];
  onSelectAll(): void; onClear(): void; onArchive(): void; onDelete(): void; onExit(): void;
}) {
  const button = (label: string, onPress: () => void, disabled = false, danger = false) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={running || disabled} onPress={onPress} style={({ pressed }) => ({ minHeight: 36, paddingHorizontal: 8, justifyContent: "center", opacity: running || disabled ? 0.4 : pressed ? 0.6 : 1 })}>
      <Text style={{ fontSize: 12, color: danger ? theme.colors.statusDanger : theme.colors.foreground }}>{label}</Text>
    </Pressable>
  );
  return <View testID="batch-toolbar" style={{ padding: 6, gap: 2, borderRadius: 8, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface1 }}>
    <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap" }}>
      <Text style={{ color: theme.colors.foreground, fontSize: 12, flexGrow: 1, paddingHorizontal: 4 }}>{T.selectedCount(count)}</Text>
      {button(allSelected ? T.clearSelection : T.selectAll, allSelected ? onClear : onSelectAll, !hasCandidates)}
      {button(T.cancel, onExit)}
    </View>
    <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11, paddingHorizontal: 4 }}>{T.selectionHint}</Text>
    <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
      {button(T.batchArchive(archiveCount), onArchive, !archiveCount)}
      {button(T.batchDelete(count), onDelete, !canDelete, true)}
      {count && !canDelete ? <Text style={{ fontSize: 11, color: theme.colors.foregroundMuted, paddingHorizontal: 8, paddingBottom: 4 }}>{T.deleteOnHost}</Text> : null}
    </View>
    {progress ? <Text accessibilityLiveRegion="polite" style={{ color: progress.failed ? theme.colors.statusDanger : theme.colors.foregroundMuted, fontSize: 11, padding: 4 }}>
      {running ? T.batchProgress(progress.completed, progress.total) : T.batchResult(progress.succeeded, progress.failed)}
    </Text> : null}
    {failures.length ? <ScrollView style={{ maxHeight: 100 }}>
      {failures.map(item => <Text key={item.key} style={{ color: theme.colors.statusDanger, fontSize: 11, padding: 4 }}>{item.name}: {item.error}</Text>)}
    </ScrollView> : null}
  </View>;
}
export interface DeleteTarget { clave: string; title: string | null; id: string; }
export function BatchDeleteDialog({ theme, targets, running, onClose, onConfirm }: {
  theme: Theme; targets: readonly DeleteTarget[] | null; running: boolean; onClose(): void; onConfirm(): void;
}) {
  return <Modal title={T.confirmBatchDelete(targets?.length || 0)} open={targets !== null} onOpenChange={open => { if (!open && !running) onClose(); }}>
    <Modal.Content>
      <Text style={{ color: theme.colors.foregroundMuted }}>{T.deleteWarning}</Text>
      <ScrollView style={{ maxHeight: 200 }}>
        {targets?.map(item => <Text key={item.clave} style={{ color: theme.colors.foreground, fontSize: 13, paddingVertical: 4 }}>{item.title?.trim() || item.id}</Text>)}
      </ScrollView>
      <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 12 }}>
        <Pressable accessibilityRole="button" disabled={running} onPress={onClose} style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 12 }}><Text style={{ color: theme.colors.foregroundMuted }}>{T.cancel}</Text></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={T.batchDelete(targets?.length || 0)} disabled={running || !targets?.length} onPress={onConfirm} style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 12, opacity: running ? 0.5 : 1 }}><Text style={{ color: theme.colors.statusDanger }}>{running ? T.deleting : T.batchDelete(targets?.length || 0)}</Text></Pressable>
      </View>
    </Modal.Content>
  </Modal>;
}
