// Pure gesture arbitration for mobile long-press dragging.
// Ported from Paseo's sidebar gesture rules so vertical scrolling, horizontal
// swipes and long-press drags never fight over the same touch sequence.
// Keep this module free of React Native imports so it stays unit-testable.

export type DragGestureDecision =
  | "none"
  | "vertical_scroll"
  | "horizontal_swipe"
  | "cancel_long_press"
  | "start_drag";

export interface Point {
  x: number;
  y: number;
}

/** Hold still for this long before a touch becomes a drag candidate. */
export const DRAG_ARM_DELAY_MS = 180;
/** The finger may wander this far while the arm timer is running. */
export const DRAG_ARM_STATIONARY_SLOP_PX = 4;
const CANCEL_SLOP_PX = 10;
const SCROLL_SLOP_PX = 6;
const SWIPE_SLOP_PX = 8;
const DRAG_SLOP_PX = 8;
const DIRECTIONAL_DOMINANCE_RATIO = 1.5;

export function distanceBetween(start: Point, current: Point): number {
  const dx = current.x - start.x;
  const dy = current.y - start.y;
  return Math.sqrt(dx * dx + dy * dy);
}

export function isStationary(
  start: Point,
  current: Point,
  slop = DRAG_ARM_STATIONARY_SLOP_PX,
): boolean {
  return distanceBetween(start, current) <= slop;
}

export function decideDragMove(input: {
  dragArmed: boolean;
  didStartDrag: boolean;
  startPoint: Point;
  currentPoint: Point;
  cancelSlopPx?: number;
  scrollSlopPx?: number;
  swipeSlopPx?: number;
  directionalDominanceRatio?: number;
  dragSlopPx?: number;
}): DragGestureDecision {
  const cancelSlopPx = input.cancelSlopPx ?? CANCEL_SLOP_PX;
  const scrollSlopPx = input.scrollSlopPx ?? SCROLL_SLOP_PX;
  const swipeSlopPx = input.swipeSlopPx ?? SWIPE_SLOP_PX;
  const directionalDominanceRatio =
    input.directionalDominanceRatio ?? DIRECTIONAL_DOMINANCE_RATIO;
  const dragSlopPx = input.dragSlopPx ?? DRAG_SLOP_PX;

  if (input.didStartDrag) return "none";

  const dx = input.currentPoint.x - input.startPoint.x;
  const dy = input.currentPoint.y - input.startPoint.y;
  const absDx = Math.abs(dx);
  const absDy = Math.abs(dy);
  const distance = Math.sqrt(dx * dx + dy * dy);
  const clearlyVertical = absDy >= absDx * directionalDominanceRatio;
  const clearlyHorizontal = absDx >= absDy * directionalDominanceRatio;

  if (!input.dragArmed) {
    if (clearlyVertical && absDy > scrollSlopPx) return "vertical_scroll";
    if (clearlyHorizontal && absDx > swipeSlopPx) return "horizontal_swipe";
    return distance > cancelSlopPx ? "cancel_long_press" : "none";
  }
  return distance > dragSlopPx ? "start_drag" : "none";
}
