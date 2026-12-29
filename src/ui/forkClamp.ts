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

// Keep a fork arrow inside the safe play area without moving the camera
export function clampForkArrow(
  x: number,
  y: number,
  bounds: ForkBounds,
  margin = 40,
  half = 32,
): ClampedFork {
  const minX = bounds.left + margin + half;
  const maxX = bounds.right - margin - half;
  const minY = bounds.top + margin + half;
  const maxY = bounds.bottom - margin - half;
  const nextX = Math.min(Math.max(x, Math.min(minX, maxX)), Math.max(minX, maxX));
  const nextY = Math.min(Math.max(y, Math.min(minY, maxY)), Math.max(minY, maxY));
  return {
    x: nextX,
    y: nextY,
    originX: x,
    originY: y,
    moved: Math.hypot(nextX - x, nextY - y) > 2,
  };
}
