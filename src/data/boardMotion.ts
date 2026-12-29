export interface MotionPoint {
  x: number;
  y: number;
}

export const HOP_REF_PX = 58;
export const HOP_BASE_MS = 350;
export const HOP_MIN_MS = 350;
export const HOP_MAX_MS = 900;

// Median neighbour spacing used to size the play camera
export function medianSpacing(distances: number[]): number {
  if (!distances.length) return HOP_REF_PX;
  const sorted = distances.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

// Straight or polyline length, including every via point
export function pathLength(points: MotionPoint[]): number {
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1]!;
    const next = points[i]!;
    length += Math.hypot(next.x - prev.x, next.y - prev.y);
  }
  return length;
}

// Hop time at 1× speed: about 350ms per 58px, clamped to 350-900ms
export function hopDurationMs(pathLen: number): number {
  const raw = (Math.max(0, pathLen) / HOP_REF_PX) * HOP_BASE_MS;
  return Math.min(HOP_MAX_MS, Math.max(HOP_MIN_MS, raw));
}

// Read a via point stored as {x,y} or [x,y]
export function viaPointOf(point: { x: number; y: number } | number[]): MotionPoint {
  if (Array.isArray(point)) return { x: point[0]!, y: point[1]! };
  return { x: point.x, y: point.y };
}

// Waypoints for a hop, reversed when the stored key runs the other way
export function viaWaypoints(
  via: Record<string, Array<{ x: number; y: number } | number[]>> | undefined,
  fromId: number,
  toId: number,
): MotionPoint[] {
  if (!via) return [];
  const forward = via[fromId + "->" + toId];
  if (forward) return forward.map(viaPointOf);
  const backward = via[toId + "->" + fromId];
  if (!backward) return [];
  return backward.slice().reverse().map(viaPointOf);
}

// Point a fraction of the way along a polyline, measured by arc length
export function pointAlongPath(points: MotionPoint[], t: number): MotionPoint {
  if (!points.length) return { x: 0, y: 0 };
  if (points.length === 1 || t <= 0) return { x: points[0]!.x, y: points[0]!.y };
  if (t >= 1) {
    const last = points[points.length - 1]!;
    return { x: last.x, y: last.y };
  }
  const total = pathLength(points);
  if (total <= 0) return { x: points[0]!.x, y: points[0]!.y };
  let remain = total * t;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1]!;
    const next = points[i]!;
    const seg = Math.hypot(next.x - prev.x, next.y - prev.y);
    if (remain <= seg || i === points.length - 1) {
      const u = seg <= 0 ? 1 : remain / seg;
      return { x: prev.x + (next.x - prev.x) * u, y: prev.y + (next.y - prev.y) * u };
    }
    remain -= seg;
  }
  const last = points[points.length - 1]!;
  return { x: last.x, y: last.y };
}
