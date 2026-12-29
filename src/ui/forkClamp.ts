export type ForkBounds = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

export type ClampedFork = {
  x: number;
  y: number;
  originX: number;
  originY: number;
  moved: boolean;
};

// True when two CSS rectangles overlap
function rectsOverlap(a: ForkBounds, b: ForkBounds): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

// Arrow square centred on a CSS point
function arrowBox(x: number, y: number, half: number): ForkBounds {
  return { left: x - half, top: y - half, right: x + half, bottom: y + half };
}

// Keep a fork arrow inside the safe play area without moving the camera
export function clampForkArrow(
  x: number,
  y: number,
  bounds: ForkBounds,
  margin = 40,
  half = 32,
  avoid: ForkBounds[] = [],
): ClampedFork {
  const minX = bounds.left + margin + half;
  const maxX = bounds.right - margin - half;
  const minY = bounds.top + margin + half;
  const maxY = bounds.bottom - margin - half;
  let nextX = Math.min(Math.max(x, Math.min(minX, maxX)), Math.max(minX, maxX));
  let nextY = Math.min(Math.max(y, Math.min(minY, maxY)), Math.max(minY, maxY));
  for (let pass = 0; pass < 4; pass++) {
    let pushed = false;
    for (const rect of avoid) {
      const box = arrowBox(nextX, nextY, half + 4);
      if (!rectsOverlap(box, rect)) continue;
      const leftGap = Math.abs(nextX - (rect.left - half - 4));
      const rightGap = Math.abs(rect.right + half + 4 - nextX);
      const topGap = Math.abs(nextY - (rect.top - half - 4));
      const bottomGap = Math.abs(rect.bottom + half + 4 - nextY);
      const nearest = Math.min(leftGap, rightGap, topGap, bottomGap);
      if (nearest === leftGap) nextX = rect.left - half - 4;
      else if (nearest === rightGap) nextX = rect.right + half + 4;
      else if (nearest === topGap) nextY = rect.top - half - 4;
      else nextY = rect.bottom + half + 4;
      nextX = Math.min(Math.max(nextX, Math.min(minX, maxX)), Math.max(minX, maxX));
      nextY = Math.min(Math.max(nextY, Math.min(minY, maxY)), Math.max(minY, maxY));
      pushed = true;
    }
    if (!pushed) break;
  }
  return {
    x: nextX,
    y: nextY,
    originX: x,
    originY: y,
    moved: Math.hypot(nextX - x, nextY - y) > 2,
  };
}
