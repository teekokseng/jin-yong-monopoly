import type { Expression, GameState, HeroId } from "../engine/types.ts";
import { getGuojingSheet, getStandee } from "./assetLoader.ts";
import type { SpriteMotionState } from "./motionRig.ts";

export const GUOJING_SHEET = {
  cellW: 256,
  cellH: 256,
  walkSwRow: 0,
  walkNwRow: 1,
  reactionRow: 2,
  walkFps: 9,
  anchorX: 0.5,
  anchorY: 0.953,
  reactionCol: { idle: 0, happy: 1, shocked: 2, dizzy: 3 } as Record<Expression, number>,
};

// Walk row and mirror for a 4-diagonal step: SW/SE on row 0, NW/NE on row 1
export function guojingWalkFacing(dx: number, dy: number): { row: number; flip: boolean } {
  return { row: dy < 0 ? GUOJING_SHEET.walkNwRow : GUOJING_SHEET.walkSwRow, flip: dx > 0 };
}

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

// Soft elliptical contact shadow cast down-right by the warm daylight
export function drawTileShadow(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number): void {
  ctx.save();
  ctx.fillStyle = "rgba(62, 38, 18, 0.34)";
  ctx.beginPath();
  ctx.ellipse(x + 5 * scale, y + 4 * scale, 18 * scale, 7 * scale, 0.28, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// Crisp pulsing 淡金光圈 under the active hero's feet
export function drawFootRing(ctx: CanvasRenderingContext2D, x: number, y: number, time: number): void {
  const pulse = 0.55 + 0.35 * Math.sin(time * 5.2);
  ctx.save();
  ctx.strokeStyle = "rgba(255, 236, 170, " + pulse + ")";
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.ellipse(x, y + 2, 15, 7, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = "rgba(255, 248, 214, " + (pulse * 0.55) + ")";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.ellipse(x, y + 2, 19, 9, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

// Draw 郭靖 from the 4×3 sheet: diagonal walk rows, then front reactions
export function drawGuojingSprite(
  ctx: CanvasRenderingContext2D,
  rig: SpriteMotionState,
  faceDx: number,
  faceDy: number,
  walking: boolean,
  pose: Expression,
  time: number,
  offset: { x: number; y: number },
  active = false,
): boolean {
  const sheet = getGuojingSheet();
  if (!sheet) return false;
  const facing = guojingWalkFacing(faceDx, faceDy);
  const col = walking ? Math.floor(time * GUOJING_SHEET.walkFps) % 4 : GUOJING_SHEET.reactionCol[pose];
  const row = walking ? facing.row : GUOJING_SHEET.reactionRow;
  const size = 64;
  const flip = walking && facing.flip ? -1 : 1;
  const x = rig.x + offset.x;
  const y = rig.y + offset.y;
  drawTileShadow(ctx, x, y, rig.shadowScale);
  if (active) drawFootRing(ctx, x, y, time);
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
  active = false,
  time = 0,
): void {
  const img = getStandee(heroId);
  const x = rig.x + offset.x;
  const y = rig.y + offset.y;
  drawTileShadow(ctx, x, y, rig.shadowScale);
  if (active) drawFootRing(ctx, x, y, time);
  if (!img) return;
  const h = 62;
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
