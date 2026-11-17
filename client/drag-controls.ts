import type { Edge } from "./manual-order";
export interface DragRect {
  id: string;
  y: number;
  height: number;
}
export function dropTarget(
  rects: readonly DragRect[],
  source: string,
  y: number,
): { id: string; edge: Edge } | null {
  if (!rects.length) return null;
  const sorted = [...rects].sort((a, b) => a.y - b.y),
    first = sorted[0],
    last = sorted[sorted.length - 1];
  if (y < first.y - 12 || y > last.y + last.height + 12) return null;
  const hit = sorted.reduce((best, row) =>
    Math.abs(y - (row.y + row.height / 2)) <
    Math.abs(y - (best.y + best.height / 2))
      ? row
      : best,
  );
  return hit.id === source
    ? null
    : { id: hit.id, edge: y < hit.y + hit.height / 2 ? "before" : "after" };
}
export function scrollStep(
  y: number,
  top: number,
  height: number,
  offset: number,
  contentHeight: number,
): number {
  const delta = y < top + 40 ? -12 : y > top + height - 40 ? 12 : 0;
  return Math.max(
    0,
    Math.min(Math.max(0, contentHeight - height), offset + delta),
  );
}

export function previewPosition(
  pointer: { x: number; y: number },
  viewport: { left: number; top: number; width: number; height: number },
  preview: { width: number; height: number },
  grab: { x: number; y: number },
): { x: number; y: number } {
  return {
    x: Math.max(
      0,
      Math.min(
        Math.max(0, viewport.width - preview.width),
        pointer.x - viewport.left - grab.x,
      ),
    ),
    y: Math.max(
      0,
      Math.min(
        Math.max(0, viewport.height - preview.height),
        pointer.y - viewport.top - grab.y - 6,
      ),
    ),
  };
}

export interface WorkspaceAddress { serverId: string; workspaceId: string; cwd?: string; }
export interface WorkspaceDropRect extends WorkspaceAddress { id: string; x: number; y: number; width: number; height: number; }
export function workspaceDropTarget(rects: readonly WorkspaceDropRect[], source: WorkspaceAddress, x: number, y: number): WorkspaceDropRect | null {
  return rects.find(row => row.serverId === source.serverId && row.workspaceId !== source.workspaceId && (!row.cwd || !source.cwd || row.cwd.replace(/[\\/]+$/, "") === source.cwd.replace(/[\\/]+$/, "")) && x >= row.x && x <= row.x + row.width && y >= row.y && y <= row.y + row.height) ?? null;
}
