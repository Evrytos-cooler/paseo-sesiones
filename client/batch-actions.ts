// Selection uses the same host-qualified identity as the session tree.
export interface BatchItem {
  clave: string;
  serverId: string;
  archivedAt: string | null;
}
export interface BatchProgress {
  total: number;
  completed: number;
  succeeded: number;
  failed: number;
}
export function selectedInScope<T extends BatchItem>(items: readonly T[], keys: ReadonlySet<string>): T[] {
  return items.filter(item => keys.has(item.clave));
}
export function archiveTargets<T extends BatchItem>(items: readonly T[]): T[] {
  return items.filter(item => !item.archivedAt);
}
export function canDeleteSelection(items: readonly BatchItem[], owner: string): boolean {
  return items.length > 0 && items.every(item => item.serverId === owner);
}
// Keep load bounded and account for every target even when an individual action fails.
export async function executeBatch<T extends BatchItem>(
  items: readonly T[],
  perform: (item: T) => Promise<boolean>,
  onProgress: (progress: BatchProgress) => void = () => {},
): Promise<{ succeeded: string[]; failed: string[] }> {
  const unique = [...new Map(items.map(item => [item.clave, item])).values()];
  const result = { succeeded: [] as string[], failed: [] as string[] };
  const report = () => onProgress({ total: unique.length, completed: result.succeeded.length + result.failed.length, succeeded: result.succeeded.length, failed: result.failed.length });
  report();
  for (const item of unique) {
    let ok = false;
    try { ok = await perform(item); } catch { /* Each failure is accounted for; continue the batch. */ }
    (ok ? result.succeeded : result.failed).push(item.clave);
    report();
  }
  return result;
}
