import type { Expression, GameState, HeroId } from "../engine/types.ts";
import { HERO_DRAW_PX, mapPx, mapSpriteScale, shareFanOffset } from "../ui/layoutMode.ts";
import { getHeroSheet, getStandee, hasHeroSheet, peekImage } from "./assetLoader.ts";
import type { SpriteMotionState } from "./motionRig.ts";

export const HERO_4DIR_SHEET = {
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

export const GUOJING_SHEET = HERO_4DIR_SHEET;

// Walk row and mirror for a 4-diagonal step: SW/SE on row 0, NW/NE on row 1
export function heroWalkFacing(dx: number, dy: number): { row: number; flip: boolean } {
  return { row: dy < 0 ? HERO_4DIR_SHEET.walkNwRow : HERO_4DIR_SHEET.walkSwRow, flip: dx > 0 };
}

// Walk row and mirror for 郭靖, same 4-diagonal sheet layout
export function guojingWalkFacing(dx: number, dy: number): { row: number; flip: boolean } {
  return heroWalkFacing(dx, dy);
}

const SHARE_SLOTS = [
  { x: -18, y: -10 },
  { x: 18, y: -10 },
  { x: -18, y: 12 },
  { x: 18, y: 12 },
];

// Offset every hero who shares a tile so none of the tokens is hidden
export function stackOffset(state: GameState, playerId: number): { x: number; y: number } {
  const player = state.players[playerId];
  if (!player) return { x: 0, y: 0 };
  const mates = state.players.filter(
    (other) => other.alive && other.nodeId === player.nodeId && other.zone === player.zone,
  );
  if (mates.length <= 1) return { x: 0, y: 0 };
  const index = Math.max(0, mates.findIndex((other) => other.id === player.id));
  const slot = SHARE_SLOTS[index] ?? { x: 0, y: 0 };
  return shareFanOffset(mapPx(slot.x), mapPx(slot.y));
}

// Soft elliptical contact shadow cast down-right by the warm daylight
export function drawTileShadow(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number): void {
  ctx.save();
  ctx.fillStyle = "rgba(62, 38, 18, 0.34)";
  ctx.beginPath();
  const board = mapSpriteScale();
  ctx.ellipse(x + 5 * scale * board, y + 4 * scale * board, 18 * scale * board, 7 * scale * board, 0.28, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// Player-colour ring under a hero: pulsing for the active seat, small for the rest
export function drawFootRing(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  time: number,
  color = "#FFE7A0",
  active = true,
): void {
  const pulse = active ? 0.55 + 0.35 * Math.sin(time * 5.2) : 0.9;
  const ring = peekImage("/assets/props/token-ring.webp");
  ctx.save();
  ctx.globalAlpha = pulse;
  if (ring) ctx.drawImage(ring, x - mapPx(24), y - mapPx(10), mapPx(48), mapPx(20));
  ctx.strokeStyle = color;
  ctx.globalAlpha = pulse;
  ctx.lineWidth = mapPx(active ? 3 : 2);
  ctx.beginPath();
  ctx.ellipse(x, y + mapPx(2), mapPx(active ? 18 : 13), mapPx(active ? 9 : 6), 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

// Small name flag planted beside a hero token
export function drawNameFlag(ctx: CanvasRenderingContext2D, x: number, y: number, name: string, color: string): void {
  ctx.save();
  ctx.font = "700 " + mapPx(14) + "px sans-serif";
  const w = Math.max(mapPx(28), ctx.measureText(name).width + mapPx(10));
  ctx.fillStyle = color;
  ctx.strokeStyle = "#2B1E17";
  ctx.lineWidth = mapPx(1.5);
  ctx.beginPath();
  ctx.roundRect(x + mapPx(10), y - mapPx(28), w, mapPx(16), mapPx(4));
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#FFF8D6";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(name, x + mapPx(14), y - mapPx(20));
  ctx.restore();
}

// Draw a 4×3 hero sheet: diagonal walk rows, then front reactions
export function drawHero4DirSprite(
  ctx: CanvasRenderingContext2D,
  heroId: HeroId,
  rig: SpriteMotionState,
  faceDx: number,
  faceDy: number,
  walking: boolean,
  pose: Expression,
  time: number,
  offset: { x: number; y: number },
  active = false,
  ringColor = "#FFE7A0",
): boolean {
  if (!hasHeroSheet(heroId)) return false;
  const sheet = getHeroSheet(heroId);
  if (!sheet) return false;
  const facing = heroWalkFacing(faceDx, faceDy);
  const col = walking ? Math.floor(time * HERO_4DIR_SHEET.walkFps) % 4 : HERO_4DIR_SHEET.reactionCol[pose];
  const row = walking ? facing.row : HERO_4DIR_SHEET.reactionRow;
  const size = mapPx(HERO_DRAW_PX);
  const flip = walking && facing.flip ? -1 : 1;
  const x = rig.x + offset.x;
  const y = rig.y + offset.y;
  drawTileShadow(ctx, x, y, rig.shadowScale);
  drawFootRing(ctx, x, y, time, ringColor, active);
  ctx.save();
  ctx.translate(x, y - rig.jumpZ);
  ctx.rotate(rig.rotation);
  ctx.scale(rig.scaleX * flip, rig.scaleY);
  ctx.globalAlpha = rig.alpha;
  ctx.drawImage(
    sheet,
    col * HERO_4DIR_SHEET.cellW,
    row * HERO_4DIR_SHEET.cellH,
    HERO_4DIR_SHEET.cellW,
    HERO_4DIR_SHEET.cellH,
    -size * HERO_4DIR_SHEET.anchorX,
    -size * HERO_4DIR_SHEET.anchorY,
    size,
    size,
  );
  ctx.restore();
  return true;
}

// Draw 郭靖 from the shared 4-direction sheet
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
  return drawHero4DirSprite(ctx, "guojing", rig, faceDx, faceDy, walking, pose, time, offset, active);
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
  ringColor = "#FFE7A0",
): void {
  const img = getStandee(heroId);
  const x = rig.x + offset.x;
  const y = rig.y + offset.y;
  drawTileShadow(ctx, x, y, rig.shadowScale);
  drawFootRing(ctx, x, y, time, ringColor, active);
  if (!img) return;
  const h = mapPx(HERO_DRAW_PX);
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
