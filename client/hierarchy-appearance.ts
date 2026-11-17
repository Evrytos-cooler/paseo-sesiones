export type HierarchyKind = 'project' | 'workspace';
type HierarchyColors = { foreground: string; foregroundMuted: string; surface1: string; border: string };

/** Active-tree headings and virtual rows share one scale; name length never changes indentation. */
export function hierarchyAppearance(colors: HierarchyColors, mobile: boolean) {
  const branch = mobile ? 12 : 16;
  return {
    project: {
      marginTop: 12, marginBottom: 4, paddingHorizontal: 4, paddingVertical: 2,
      borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface1,
      minWidth: 0,
    },
    workspace: {
      marginLeft: branch, paddingLeft: 7, paddingTop: 4,
      borderLeftWidth: 1, borderLeftColor: colors.border, minWidth: 0,
    },
    session: {
      marginLeft: branch, paddingLeft: mobile ? 31 : 35,
      borderLeftWidth: 1, borderLeftColor: colors.border, minWidth: 0,
    },
    title: (kind: HierarchyKind) => ({
      color: colors.foreground, fontSize: kind === 'project' ? 14 : 13,
      fontWeight: kind === 'project' ? '700' as const : '500' as const,
    }),
    icon: (kind: HierarchyKind) => ({
      name: kind === 'project' ? 'Folder' : 'PanelsTopLeft',
      size: kind === 'project' ? 16 : 14,
      color: kind === 'project' ? colors.foreground : colors.foregroundMuted,
    }),
    minHeaderHeight: mobile ? 44 : 36,
  };
}
