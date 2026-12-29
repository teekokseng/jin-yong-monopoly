export type HudAvoidRect = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

export type HudInsets = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

// Insets of floating HUD chips that cover the canvas edges
export function hudInsetsFromRects(canvas: HudAvoidRect, avoid: HudAvoidRect[]): HudInsets {
  const insets: HudInsets = { left: 0, top: 0, right: 0, bottom: 0 };
  const viewW = Math.max(1, canvas.right - canvas.left);
  const viewH = Math.max(1, canvas.bottom - canvas.top);
  for (const rect of avoid) {
    const overlapL = Math.max(canvas.left, rect.left);
    const overlapR = Math.min(canvas.right, rect.right);
    const overlapT = Math.max(canvas.top, rect.top);
    const overlapB = Math.min(canvas.bottom, rect.bottom);
    if (overlapR - overlapL < 2 || overlapB - overlapT < 2) continue;
    const wide = rect.right - rect.left > viewW * 0.45;
    const tall = rect.bottom - rect.top > viewH * 0.35;
    if (tall && rect.left <= canvas.left + 16) insets.left = Math.max(insets.left, rect.right - canvas.left);
    if (tall && rect.right >= canvas.right - 16) insets.right = Math.max(insets.right, canvas.right - rect.left);
    if (wide && rect.bottom >= canvas.bottom - 16) insets.bottom = Math.max(insets.bottom, canvas.bottom - rect.top);
    if (wide && rect.top <= canvas.top + 16) insets.top = Math.max(insets.top, rect.bottom - canvas.top);
    // A chip floating mid-bottom only costs height, never width
    if (!wide && !tall && rect.top > canvas.top + viewH * 0.6 && rect.left > canvas.left + viewW * 0.2 && rect.right < canvas.right - viewW * 0.2) {
      insets.bottom = Math.max(insets.bottom, canvas.bottom - rect.top);
      continue;
    }
    if (!wide && !tall && rect.left > canvas.left + viewW * 0.45 && rect.top > canvas.top + viewH * 0.45) {
      insets.right = Math.max(insets.right, canvas.right - rect.left);
      insets.bottom = Math.max(insets.bottom, canvas.bottom - rect.top);
    } else if (!wide && rect.left < canvas.left + viewW * 0.4) {
      insets.left = Math.max(insets.left, rect.right - canvas.left);
    }
  }
  return insets;
}
