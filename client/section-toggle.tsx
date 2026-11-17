import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Icon } from '@getpaseo/plugin/client/react-native';
import type { PluginWorkspacePanelProps } from '@getpaseo/plugin/client';
import { hierarchyAppearance, type HierarchyKind } from './hierarchy-appearance';
/** Distinct tree-level headings, retaining the sidebar's trailing hover/touch chevron. */
export function SectionToggle({ name, kind, typeLabel, collapsed, disabled, mobile, theme, onToggle }: {
  name: string; kind: HierarchyKind; typeLabel: string; collapsed: boolean; disabled: boolean; mobile: boolean;
  theme: PluginWorkspacePanelProps['theme']; onToggle(): void;
}) {
  const [hovered, setHovered] = useState(false);
  const appearance = hierarchyAppearance(theme.colors, mobile);
  return <Pressable testID={`sessions-${kind}-toggle`} accessibilityRole="button" accessibilityLabel={`${typeLabel}: ${name}`} accessibilityState={{ expanded: !collapsed, disabled }}
    disabled={disabled} onPress={onToggle} onHoverIn={() => setHovered(true)} onHoverOut={() => setHovered(false)}
    style={({ pressed }) => ({ flex: 1, minWidth: 0, minHeight: appearance.minHeaderHeight, flexDirection: 'row', alignItems: 'center', gap: 6,
      paddingHorizontal: 4, borderRadius: 6, opacity: disabled ? 0.6 : 1, backgroundColor: pressed ? theme.colors.surface2 : 'transparent' })}>
    <View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: 18, alignItems: 'center', flexShrink: 0 }}><Icon {...appearance.icon(kind)} /></View>
    <View style={{ flexShrink: 1, minWidth: 0, gap: 2, paddingVertical: 4 }}>
      {kind === 'project' ? <Text style={{ color: theme.colors.foregroundMuted, fontSize: 9, fontWeight: '600', letterSpacing: 0.8 }}>{typeLabel.toUpperCase()}</Text> : null}
      <Text testID={`sessions-${kind}-title`} numberOfLines={mobile ? 2 : 1} style={[{ minWidth: 0, flexShrink: 1 }, appearance.title(kind)]}>{name}</Text>
    </View>
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: 14, flexShrink: 0, opacity: hovered || mobile ? 1 : 0 }}><Icon name={collapsed ? 'ChevronRight' : 'ChevronDown'} size={14} color={theme.colors.foregroundMuted} /></View>
  </Pressable>;
}
