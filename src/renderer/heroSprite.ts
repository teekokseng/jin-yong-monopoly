import type { Expression, GameState, HeroId } from "../engine/types.ts";
import { HERO_DRAW_PX, mapPx, mapSpriteScale, shareFanSlot } from "../ui/layoutMode.ts";
import { getFigurineImage, getHeroSheet, getImage, getStandee, hasHeroSheet, peekImage } from "./assetLoader.ts";
import { FIG_ANCHOR_X, FIG_ANCHOR_Y, FIG_BODY, FIG_CANVAS, FIG_STILL_PX, figurineReactPick, hasFigurine, pickFigurine, type FigDir } from "./figurineLook.ts";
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

// Offset every hero who shares a tile so none of the tokens is hidden
export function stackOffset(state: GameState, playerId: number): { x: number; y: number } {
  const player = state.players[playerId];
  if (!player) return { x: 0, y: 0 };
  const mates = state.players.filter(
    (other) => other.alive && other.nodeId === player.nodeId && other.zone === player.zone,
  );
  if (mates.length <= 1) return { x: 0, y: 0 };
  const index = Math.max(0, mates.findIndex((other) => other.id === player.id));
  return shareFanSlot(mates.length, index);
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

// Small name plate under a hero token, clear of the face and legs
export function drawNameFlag(ctx: CanvasRenderingContext2D, x: number, y: number, name: string, color: string): void {
  ctx.save();
  ctx.font = "700 " + mapPx(12) + "px sans-serif";
  const w = Math.max(mapPx(28), ctx.measureText(name).width + mapPx(12));
  const top = y + mapPx(11);
  ctx.fillStyle = color;
  ctx.strokeStyle = "#2B1E17";
  ctx.lineWidth = mapPx(1.5);
  ctx.beginPath();
  ctx.roundRect(x - w / 2, top, w, mapPx(16), mapPx(8));
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#FFF8D6";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(name, x, top + mapPx(8.5));
  ctx.restore();
}

const PUPPET_CELL = 256;
const PUPPET_PAD = 72;
const PUPPET_ROW = 4;
let puppet: HTMLCanvasElement | null = null;

// Bend a flat sprite like a paper puppet: feet planted, head leading or trailing the run, cloth swaying at rest
function drawPuppet(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource,
  src: { x: number; y: number; w: number; h: number },
  size: number,
  footY: number,
  rig: SpriteMotionState,
  time: number,
  walking: boolean,
): void {
  puppet ??= document.createElement("canvas");
  const wide = PUPPET_CELL + PUPPET_PAD * 2;
  if (puppet.width !== wide) {
    puppet.width = wide;
    puppet.height = PUPPET_CELL;
  }
  const cell = puppet.getContext("2d")!;
  cell.clearRect(0, 0, wide, PUPPET_CELL);
  const toCell = PUPPET_CELL / HERO_DRAW_PX;
  const mirror = rig.flipScaleX >= 0 ? -1 : 1;
  const w = PUPPET_CELL * (src.w / Math.max(1, src.h));
  const left = (wide - w) / 2;
  const foot = PUPPET_CELL * footY;
  const swayPx = walking ? 0.7 : 1.3;
  const swayHz = walking ? 9 : 1.7;
  for (let y = 0; y < PUPPET_CELL; y += PUPPET_ROW) {
    const lift = Math.max(0, (foot - y) / foot);
    const lean = rig.bend * mirror * Math.pow(lift, 1.5);
    const sway = Math.sin(time * swayHz + rig.phase - lift * 2.2) * swayPx * lift * lift;
    cell.drawImage(
      img,
      src.x, src.y + (y / PUPPET_CELL) * src.h, src.w, (PUPPET_ROW / PUPPET_CELL) * src.h,
      left + (lean + sway) * toCell, y, w, PUPPET_ROW,
    );
  }
  const k = size / PUPPET_CELL;
  // Turns narrow the body but never collapse it to a paper edge
  const turn = Math.max(0.35, Math.abs(rig.flipScaleX)) * mirror;
  ctx.save();
  ctx.translate(rig.x, rig.y - rig.jumpZ);
  ctx.rotate(rig.rotation);
  ctx.scale(rig.scaleX * turn, rig.scaleY);
  ctx.globalAlpha *= rig.alpha;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(puppet, (-wide / 2) * k, -foot * k, wide * k, size);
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
  ghost = false,
): boolean {
  if (hasFigurine(heroId) && drawHeroFigurine(ctx, heroId, rig, faceDx, faceDy, walking, time, offset, active, ringColor, ghost)) return true;
  if (!hasHeroSheet(heroId)) return false;
  const sheet = getHeroSheet(heroId);
  if (!sheet) return false;
  const facing = heroWalkFacing(faceDx, faceDy);
  const col = walking ? Math.floor(rig.gait) % 4 : HERO_4DIR_SHEET.reactionCol[pose];
  const row = walking ? facing.row : HERO_4DIR_SHEET.reactionRow;
  const at = { ...rig, x: rig.x + offset.x, y: rig.y + offset.y };
  if (!ghost) {
    drawTileShadow(ctx, at.x, at.y, rig.shadowScale);
    drawFootRing(ctx, at.x, at.y, time, ringColor, active);
  }
  const { cellW, cellH } = HERO_4DIR_SHEET;
  drawPuppet(ctx, sheet, { x: col * cellW, y: row * cellH, w: cellW, h: cellH }, mapPx(HERO_DRAW_PX), HERO_4DIR_SHEET.anchorY, at, time, walking);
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

const figurineDirHold = new Map<string, FigDir>();

// Draw one hero as the chibi figurine on a flat board, feet on the same ground anchor
export function drawHeroFigurine(
  ctx: CanvasRenderingContext2D,
  heroId: HeroId,
  rig: SpriteMotionState,
  faceDx: number,
  faceDy: number,
  walking: boolean,
  time: number,
  offset: { x: number; y: number },
  active = false,
  ringColor = "#FFE7A0",
  ghost = false,
): boolean {
  const len = Math.hypot(faceDx, faceDy);
  const rel = len < 0.05 ? 0 : Math.atan2(faceDx / len, faceDy / len);
  const react = ghost ? null : figurineReactPick(heroId, time);
  const pick = pickFigurine(heroId, rel, walking, time, figurineDirHold.get(heroId));
  figurineDirHold.set(heroId, pick.dir);
  const reactImg = react ? getFigurineImage(react.url) : null;
  const walkImg = getFigurineImage(react ? react.stillUrl : pick.url);
  const img = reactImg ?? walkImg ?? getFigurineImage(react ? react.stillUrl : pick.stillUrl);
  if (!img) return false;
  const at = { ...rig, x: rig.x + offset.x, y: rig.y + offset.y };
  if (!ghost) {
    drawTileShadow(ctx, at.x, at.y, rig.shadowScale);
    drawFootRing(ctx, at.x, at.y, time, ringColor, active);
  }
  const scale = react ? 1 : walkImg || !pick.walk ? pick.scale : 1;
  const body = mapPx(HERO_DRAW_PX) * (FIG_BODY / 100);
  const canvas = body * (FIG_CANVAS / FIG_STILL_PX) * scale;
  ctx.save();
  ctx.translate(at.x, at.y - at.jumpZ - (react ? 0 : pick.bob));
  ctx.rotate(at.rotation);
  ctx.scale(at.scaleX, at.scaleY);
  ctx.globalAlpha *= at.alpha;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, -canvas * (FIG_ANCHOR_X / FIG_CANVAS), -canvas * (FIG_ANCHOR_Y / FIG_CANVAS), canvas, canvas);
  ctx.restore();
  return true;
}

// Draw 郭靖 as the chibi figurine on a flat board
export function drawGuojingFigurine(
  ctx: CanvasRenderingContext2D,
  rig: SpriteMotionState,
  faceDx: number,
  faceDy: number,
  walking: boolean,
  time: number,
  offset: { x: number; y: number },
  active = false,
  ringColor = "#FFE7A0",
  ghost = false,
): boolean {
  return drawHeroFigurine(ctx, "guojing", rig, faceDx, faceDy, walking, time, offset, active, ringColor, ghost);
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
  walking = false,
  ghost = false,
): void {
  const img = getStandee(heroId);
  const at = { ...rig, x: rig.x + offset.x, y: rig.y + offset.y };
  if (!ghost) {
    drawTileShadow(ctx, at.x, at.y, rig.shadowScale);
    drawFootRing(ctx, at.x, at.y, time, ringColor, active);
  }
  if (!img) return;
  // Standees have one drawing, so a weight shift per footfall stands in for the walk frames
  if (walking) at.rotation += 0.075 * Math.sin((rig.gait * Math.PI) / 2);
  drawPuppet(ctx, img, { x: 0, y: 0, w: img.width, h: img.height }, mapPx(HERO_DRAW_PX), 0.96, at, time, walking);
}
