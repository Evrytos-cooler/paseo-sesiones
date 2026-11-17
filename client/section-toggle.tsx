import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Icon } from '@getpaseo/plugin/client/react-native';
import type { PluginWorkspacePanelProps } from '@getpaseo/plugin/client';
/** Matches the native sidebar section title: label first, trailing chevron on hover/touch. */
export function SectionToggle({ name, collapsed, disabled, mobile, theme, onToggle }: {
  name: string; collapsed: boolean; disabled: boolean; mobile: boolean;
  theme: PluginWorkspacePanelProps['theme']; onToggle(): void;
}) {
  const [hovered, setHovered] = useState(false);
  return <Pressable accessibilityRole="button" accessibilityLabel={name} accessibilityState={{ expanded: !collapsed, disabled }}
    disabled={disabled} onPress={onToggle} onHoverIn={() => setHovered(true)} onHoverOut={() => setHovered(false)}
    style={({ pressed }) => ({ flex: 1, minWidth: 0, minHeight: mobile ? 44 : 32, flexDirection: 'row', alignItems: 'center', gap: 4,
      paddingHorizontal: 4, borderRadius: 6, opacity: disabled ? 0.6 : 1, backgroundColor: pressed ? theme.colors.surface2 : 'transparent' })}>
    <Text numberOfLines={mobile ? 2 : 1} style={{ flexShrink: 1, minWidth: 0, color: theme.colors.foregroundMuted, fontSize: 13, fontWeight: '400' }}>{name}</Text>
    <View style={{ width: 14, opacity: hovered || mobile ? 1 : 0 }}><Icon name={collapsed ? 'ChevronRight' : 'ChevronDown'} size={14} color={theme.colors.foregroundMuted} /></View>
  </Pressable>;
}
