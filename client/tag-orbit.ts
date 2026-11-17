function geometry(width: number, height: number) {
  const w = Math.max(4, width),
    h = Math.max(4, height);
  const r = Math.min(8, (w - 2) / 2, (h - 2) / 2);
  const horizontal = w - 2 - 2 * r,
    vertical = h - 2 - 2 * r;
  return {
    w,
    h,
    r,
    horizontal,
    vertical,
    length: 2 * (horizontal + vertical) + 2 * Math.PI * r,
  };
}
export function perimeterLength(width: number, height: number): number {
  return geometry(width, height).length;
}
export function perimeterPoint(
  width: number,
  height: number,
  phase: number,
): { x: number; y: number } {
  const {
    w,
    h,
    r,
    horizontal: a,
    vertical: b,
    length,
  } = geometry(width, height);
  let d = (((phase % 1) + 1) % 1) * length;
  if (d <= a) return { x: 1 + r + d, y: 1 };
  d -= a;
  const arc = (Math.PI * r) / 2;
  if (d <= arc) {
    const theta = -Math.PI / 2 + d / r;
    return {
      x: w - 1 - r + r * Math.cos(theta),
      y: 1 + r + r * Math.sin(theta),
    };
  }
  d -= arc;
  if (d <= b) return { x: w - 1, y: 1 + r + d };
  d -= b;
  if (d <= arc) {
    const theta = d / r;
    return {
      x: w - 1 - r + r * Math.cos(theta),
      y: h - 1 - r + r * Math.sin(theta),
    };
  }
  d -= arc;
  if (d <= a) return { x: w - 1 - r - d, y: h - 1 };
  d -= a;
  if (d <= arc) {
    const theta = Math.PI / 2 + d / r;
    return {
      x: 1 + r + r * Math.cos(theta),
      y: h - 1 - r + r * Math.sin(theta),
    };
  }
  d -= arc;
  if (d <= b) return { x: 1, y: h - 1 - r - d };
  d -= b;
  const theta = Math.PI + d / r;
  return { x: 1 + r + r * Math.cos(theta), y: 1 + r + r * Math.sin(theta) };
}
export function orbitFrames(width: number, height: number, offset = 0) {
  const input = Array.from({ length: 65 }, (_, i) => i / 64);
  const points = input.map((t) => perimeterPoint(width, height, t + offset));
  return {
    input,
    x: points.map((p) => p.x - 1),
    y: points.map((p) => p.y - 1),
  };
}
