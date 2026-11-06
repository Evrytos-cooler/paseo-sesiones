// Keep vertical scrolling with the parent; capture deliberate horizontal drags only.
export function capturesSwipe(dx: number, dy: number): boolean {
  return Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.4;
}
export function swipeOffset(start: number, dx: number, width: number): number {
  return Math.max(-width, Math.min(0, start + dx));
}
export function settlesOpen(offset: number, velocity: number, width: number): boolean {
  if (velocity < -0.55) return true;
  if (velocity > 0.55) return false;
  return offset < -width / 2;
}
