import type { Expression, GameState, HeroId } from "../engine/types.ts";
import { getGuojingSheet, getStandee } from "./assetLoader.ts";
import type { SpriteMotionState } from "./motionRig.ts";

export const GUOJING_SHEET = {
  cellW: 256,
  cellH: 256,
  walkRow: 0,
  reactionRow: 1,
  walkFps: 9,
  anchorX: 0.5,
  anchorY: 0.96,
  reactionCol: { idle: 0, happy: 1, shocked: 2, dizzy: 3 } as Record<Expression, number>,
};

const IDLE_FAN = [
  { x: -22, y: -14 },
  { x: 22, y: -14 },
  { x: 22, y: 10 },
];

// Fan idle co-occupants aside so the active walker stays on the tile center
export function stackOffset(state: GameState, playerId: number): { x: number; y: number } {
  const player = state.players[playerId];
  if (!player || player.id === state.currentPlayer) return { x: 0, y: 0 };
  const idle = state.players.filter(
    (other) => other.alive && other.id !== state.currentPlayer && other.nodeId === player.nodeId && other.zone === player.zone,
  );
  const index = Math.max(0, idle.findIndex((other) => other.id === player.id));
  return IDLE_FAN[index] ?? { x: 0, y: 0 };
}

// Soft oval shadow under a hero standing on a golden tile
export function drawTileShadow(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number): void {
  ctx.save();
  ctx.fillStyle = "rgba(43, 30, 23, 0.28)";
  ctx.beginPath();
  ctx.ellipse(x, y + 2, 22 * scale, 8 * scale, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// Draw 郭靖 from the 4×2 sheet, facing left unless the step goes right
export function drawGuojingSprite(
  ctx: CanvasRenderingContext2D,
  rig: SpriteMotionState,
  faceDx: number,
  walking: boolean,
  pose: Expression,
  time: number,
  offset: { x: number; y: number },
): boolean {
  const sheet = getGuojingSheet();
  if (!sheet) return false;
  const col = walking ? Math.floor(time * GUOJING_SHEET.walkFps) % 4 : GUOJING_SHEET.reactionCol[pose];
  const row = walking ? GUOJING_SHEET.walkRow : GUOJING_SHEET.reactionRow;
  const size = 92;
  const flip = faceDx > 0 ? -1 : 1;
  const x = rig.x + offset.x;
  const y = rig.y + offset.y;
  drawTileShadow(ctx, x, y, rig.shadowScale);
  ctx.save();
  ctx.translate(x, y - rig.jumpZ);
  ctx.rotate(rig.rotation);
  ctx.scale(rig.scaleX * flip, rig.scaleY);
  ctx.globalAlpha = rig.alpha;
  ctx.drawImage(
    sheet,
    col * GUOJING_SHEET.cellW,
    row * GUOJING_SHEET.cellH,
    GUOJING_SHEET.cellW,
    GUOJING_SHEET.cellH,
    -size * GUOJING_SHEET.anchorX,
    -size * GUOJING_SHEET.anchorY,
    size,
    size,
  );
  ctx.restore();
  return true;
}

// Draw a non-sheet hero standee with the same foot anchor
export function drawStandeeSprite(
  ctx: CanvasRenderingContext2D,
  heroId: HeroId,
  rig: SpriteMotionState,
  faceDx: number,
  offset: { x: number; y: number },
): void {
  const img = getStandee(heroId);
  const x = rig.x + offset.x;
  const y = rig.y + offset.y;
  drawTileShadow(ctx, x, y, rig.shadowScale);
  if (!img) return;
  const h = 88;
  const w = h * (img.width / Math.max(1, img.height));
  const flip = faceDx > 0 ? -1 : 1;
  ctx.save();
  ctx.translate(x, y - rig.jumpZ);
  ctx.rotate(rig.rotation);
  ctx.scale(rig.scaleX * flip, rig.scaleY);
  ctx.globalAlpha = rig.alpha;
  ctx.drawImage(img, -w * 0.5, -h * 0.96, w, h);
  ctx.restore();
}
