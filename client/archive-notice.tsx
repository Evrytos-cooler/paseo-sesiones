import { Text, View } from 'react-native';
import type { PluginWorkspacePanelProps } from '@getpaseo/plugin/client';
import type { ArchiveDisplayJob } from './archive-display';
import { Pressable } from './hover-pressable';
export function ArchiveNotice({ jobs, error, theme, onRetry, onDismiss }: {
  jobs: readonly ArchiveDisplayJob[]; error: string | null; theme: PluginWorkspacePanelProps['theme'];
  onRetry(job: ArchiveDisplayJob): void; onDismiss(job: ArchiveDisplayJob): void;
}) {
  const active = jobs.filter(job => job.status === 'queued' || job.status === 'running');
  const failed = jobs.filter(job => job.status === 'failed');
  if (!active.length && !failed.length && !error) return null;
  return <View style={{ paddingHorizontal: 8, paddingVertical: 4, gap: 4 }} accessibilityLiveRegion="polite">
    {active.length ? <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>{active.length} session {active.length === 1 ? 'tree is' : 'trees are'} archiving in the background. You can keep working.</Text> : null}
    {error ? <Text numberOfLines={2} style={{ color: theme.colors.statusWarning, fontSize: 12 }}>Archive status unavailable. Pending work is kept: {error}</Text> : null}
    {failed.slice(0, 3).map(job => <View key={job.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <Text numberOfLines={2} style={{ flex: 1, color: theme.colors.statusDanger, fontSize: 12 }}>Archive failed; remaining sessions are visible again. {job.error}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Retry background archive" onPress={() => onRetry(job)} style={{ minWidth: 44, minHeight: 44, justifyContent: 'center', padding: 4 }}><Text style={{ color: theme.colors.foreground }}>Retry</Text></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Dismiss archive error" onPress={() => onDismiss(job)} style={{ minWidth: 44, minHeight: 44, justifyContent: 'center', padding: 4 }}><Text style={{ color: theme.colors.foregroundMuted }}>×</Text></Pressable>
    </View>)}
  </View>;
}
