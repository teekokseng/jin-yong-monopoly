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

// Curve a walk through its waypoints so corners bend instead of snapping.
// The neighbouring route points only steer the entry and exit angle; the curve still starts and ends on the tiles.
export function smoothRoute(points: MotionPoint[], prev?: MotionPoint, next?: MotionPoint, samples = 10): MotionPoint[] {
  const knots = points.filter((point, i) => i === 0 || Math.hypot(point.x - points[i - 1]!.x, point.y - points[i - 1]!.y) > 0.5);
  if (knots.length < 2) return points.map((point) => ({ x: point.x, y: point.y }));
  // Mean of the unit directions into and out of a knot
  const tangentAt = (i: number): MotionPoint => {
    const here = knots[i]!;
    const before = knots[i - 1] ?? prev;
    const after = knots[i + 1] ?? next;
    let x = 0;
    let y = 0;
    for (const [a, b] of [[before, here], [here, after]]) {
      if (!a || !b) continue;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 0.5) continue;
      x += (b.x - a.x) / len;
      y += (b.y - a.y) / len;
    }
    const n = before && after ? 2 : 1;
    return { x: x / n, y: y / n };
  };
  const out: MotionPoint[] = [{ x: knots[0]!.x, y: knots[0]!.y }];
  for (let i = 1; i < knots.length; i++) {
    const a = knots[i - 1]!;
    const b = knots[i]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const ta = tangentAt(i - 1);
    const tb = tangentAt(i);
    for (let s = 1; s <= samples; s++) {
      const u = s / samples;
      const u2 = u * u;
      const u3 = u2 * u;
      const h1 = 2 * u3 - 3 * u2 + 1;
      const h2 = u3 - 2 * u2 + u;
      const h3 = -2 * u3 + 3 * u2;
      const h4 = u3 - u2;
      out.push({
        x: h1 * a.x + h2 * len * ta.x + h3 * b.x + h4 * len * tb.x,
        y: h1 * a.y + h2 * len * ta.y + h3 * b.y + h4 * len * tb.y,
      });
    }
  }
  return out;
}

// Extra hop time spent getting up to speed or braking, as a share of the cruise time
export const GAIT_ACCEL = 0.4;
export const GAIT_BRAKE = 0.3;

// Distance profile for one tile: ramp up only on the first, ramp down only on the last, cruise in between
export function gaitProfile(t: number, startsHere: boolean, stopsHere: boolean): { along: number; stretch: number } {
  const accel = startsHere ? GAIT_ACCEL : 0;
  const brake = stopsHere ? GAIT_BRAKE : 0;
  const stretch = 1 + accel / 2 + brake / 2;
  const u = Math.min(1, Math.max(0, t)) * stretch;
  let along: number;
  if (u < accel) along = (u * u) / (2 * accel);
  else if (u <= stretch - brake) along = u - accel / 2;
  else along = 1 - ((stretch - u) * (stretch - u)) / (2 * Math.max(1e-6, brake));
  return { along: Math.min(1, Math.max(0, along)), stretch };
}
