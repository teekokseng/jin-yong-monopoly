import type { GameState } from "../engine/types.ts";
import { clampForkArrow, type ForkBounds } from "./forkClamp.ts";

export type NodeLocate = (nodeId: string) => { x: number; y: number };

export type ForkCamera = {
  x: number;
  y: number;
  scale: number;
};

export type ForkViewport = {
  width: number;
  height: number;
  canvasLeft: number;
  canvasTop: number;
  bounds: ForkBounds;
  avoid?: ForkBounds[];
};

export type ForkArrow = {
  id: string;
  x: number;
  y: number;
  originX: number;
  originY: number;
  moved: boolean;
  dir: "up" | "down" | "left" | "right";
  size: number;
  // Degrees clockwise from straight up
  angle?: number;
  rect: ForkBounds;
};

const ARROW_SIZE = 64;
const TAP_SIZE = 56;

// Project a world point into window CSS pixels
function worldToCss(wx: number, wy: number, camera: ForkCamera, viewport: ForkViewport): { x: number; y: number } {
  return {
    x: viewport.canvasLeft + (wx - camera.x) * camera.scale + viewport.width / 2,
    y: viewport.canvasTop + (wy - camera.y) * camera.scale + viewport.height / 2,
  };
}

// Heading of one fork branch from the waiting tile
function forkDir(dx: number, dy: number): ForkArrow["dir"] {
  if (Math.abs(dx) > Math.abs(dy)) return dx >= 0 ? "right" : "left";
  return dy >= 0 ? "down" : "up";
}

// Tap square of at least 56 CSS pixels around an arrow centre
function tapRect(x: number, y: number, size: number): ForkBounds {
  const half = Math.max(size, TAP_SIZE) / 2;
  return { left: x - half, top: y - half, right: x + half, bottom: y + half };
}

// Nudge overlapping arrows apart while keeping one arrow per choice
function separateArrows(arrows: ForkArrow[], bounds: ForkBounds, avoid: ForkBounds[]): ForkArrow[] {
  const next = arrows.map((arrow) => ({ ...arrow }));
  for (let pass = 0; pass < 6; pass++) {
    let moved = false;
    for (let i = 0; i < next.length; i++) {
      for (let j = i + 1; j < next.length; j++) {
        const a = next[i]!;
        const b = next[j]!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        if (dist >= TAP_SIZE) continue;
        const push = (TAP_SIZE - dist) / 2 + 1;
        const nx = dist < 0.1 ? 1 : dx / dist;
        const ny = dist < 0.1 ? 0 : dy / dist;
        a.x -= nx * push;
        a.y -= ny * push;
        b.x += nx * push;
        b.y += ny * push;
        moved = true;
      }
    }
    for (const arrow of next) {
      const clamped = clampForkArrow(arrow.x, arrow.y, bounds, 8, ARROW_SIZE / 2, avoid);
      arrow.x = clamped.x;
      arrow.y = clamped.y;
      arrow.moved = arrow.moved || clamped.moved || Math.hypot(arrow.x - arrow.originX, arrow.y - arrow.originY) > 2;
      arrow.rect = tapRect(arrow.x, arrow.y, arrow.size);
    }
    if (!moved) break;
  }
  return next;
}

// Fresh fork arrows for the current choices, clamped in CSS pixels
export function getForkArrows(
  state: GameState,
  camera: ForkCamera,
  viewport: ForkViewport,
  locate: NodeLocate,
): ForkArrow[] {
  if (state.phase !== "AWAITING_DIRECTION" || state.pending?.kind !== "direction") return [];
  const player = state.players[state.currentPlayer];
  if (!player || player.isAI) return [];
  const choices = state.pending.choices;
  const from = locate(player.nodeId);
  const avoid = viewport.avoid ?? [];
  const arrows = choices.map((id) => {
    const to = locate(id);
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    const origin = worldToCss(from.x + (dx / len) * 58, from.y + (dy / len) * 58, camera, viewport);
    const clamped = clampForkArrow(origin.x, origin.y, viewport.bounds, 40, ARROW_SIZE / 2, avoid);
    return {
      id,
      x: clamped.x,
      y: clamped.y,
      originX: origin.x,
      originY: origin.y,
      moved: clamped.moved,
      dir: forkDir(dx, dy),
      size: ARROW_SIZE,
      angle: Math.round((Math.atan2(dx, -dy) * 180) / Math.PI),
      rect: tapRect(clamped.x, clamped.y, ARROW_SIZE),
    };
  });
  return separateArrows(arrows, viewport.bounds, avoid);
}

// Hit-test a window CSS tap against the same fork rectangles
export function hitForkArrow(arrows: ForkArrow[], cssX: number, cssY: number): string | null {
  let best: string | null = null;
  let bestD = Infinity;
  for (const arrow of arrows) {
    if (cssX < arrow.rect.left || cssX > arrow.rect.right || cssY < arrow.rect.top || cssY > arrow.rect.bottom) continue;
    const dist = Math.hypot(cssX - arrow.x, cssY - arrow.y);
    if (dist < bestD) {
      bestD = dist;
      best = arrow.id;
    }
  }
  return best;
}

// Floating HUD rectangles the camera and fork arrows must keep clear
export function readHudAvoidRects(): ForkBounds[] {
  if (typeof document === "undefined") return [];
  const rects: ForkBounds[] = [];
  for (const selector of [".score-strip", ".classic-dock", ".classic-left", ".classic-right", ".item-tray"]) {
    const node = document.querySelector(selector);
    if (!node) continue;
    const box = node.getBoundingClientRect();
    if (box.width < 2 || box.height < 2) continue;
    rects.push({ left: box.left, top: box.top, right: box.right, bottom: box.bottom });
  }
  return rects;
}

// Canvas viewport plus safe-area bounds for getForkArrows
export function readForkViewport(canvas: HTMLCanvasElement, insets: { top: number; right: number; bottom: number; left: number }): ForkViewport {
  const rect = canvas.getBoundingClientRect();
  const strip = document.querySelector(".score-strip")?.getBoundingClientRect();
  const avoid = readHudAvoidRects();
  for (const node of document.querySelectorAll(".town-plan, .town-turns, .day-card")) {
    const box = node.getBoundingClientRect();
    if (box.width > 2) avoid.push({ left: box.left, top: box.top, right: box.right, bottom: box.bottom });
  }
  let bottom = window.innerHeight - insets.bottom;
  for (const box of avoid) {
    if (box.right - box.left > rect.width * 0.55 && box.top > rect.top + rect.height * 0.45) {
      bottom = Math.min(bottom, box.top);
    }
  }
  return {
    width: rect.width,
    height: rect.height,
    canvasLeft: rect.left,
    canvasTop: rect.top,
    bounds: {
      left: insets.left,
      top: Math.max(insets.top, strip ? strip.bottom : insets.top),
      right: window.innerWidth - insets.right,
      bottom,
    },
    avoid,
  };
}
