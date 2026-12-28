import { BUILDING_NAMES, DISTRICT_COLORS, MAP_V1, TOLL_RATE, tileDef } from "../data/mapV1.ts";
import { heroById } from "../data/characters.ts";
import type { GameState, PlayerState, TileDef } from "../engine/types.ts";
import { getBuilding, getCenterpiece, getStandee } from "./assetLoader.ts";

const INK = "#2B1E16";
const INK_SOFT = "#3A2A1E";
const PARCHMENT = "#FFF6E4";
const IVORY = "#F7EED8";
const HOP_MS = 180;
const SQUASH_MS = 120;

type Edge = "bottom" | "right" | "top" | "left" | "corner";

interface BoardLayout {
  x: number;
  y: number;
  size: number;
  corner: number;
  side: number;
}

interface TileRect {
  x: number;
  y: number;
  w: number;
  h: number;
  edge: Edge;
  cx: number;
  cy: number;
}

export interface BoardFx {
  hop: Record<number, number>;
  squash: Record<number, number>;
  hopFrom: Record<number, number>;
  hopTo: Record<number, number>;
  popups: Array<{ x: number; y: number; text: string; life: number; color: string }>;
  coins: Array<{ x: number; y: number; vx: number; vy: number; life: number }>;
  dice: number[];
  diceSpin: number;
  bubble: { playerId: number; text: string; life: number } | null;
}

// Create an empty effects bag
export function makeFx(): BoardFx {
  return { hop: {}, squash: {}, hopFrom: {}, hopTo: {}, popups: [], coins: [], dice: [], diceSpin: 0, bubble: null };
}

// Start a snappy tile-to-tile hop for one standee
export function startHop(fx: BoardFx, playerId: number, from?: number, to?: number): void {
  if (from !== undefined) fx.hopFrom[playerId] = from;
  if (to !== undefined) fx.hopTo[playerId] = to;
  fx.hop[playerId] = HOP_MS;
  fx.squash[playerId] = 0;
}

// Fit a square classic board inside the canvas
export function layoutBoard(width: number, height: number): BoardLayout {
  const pad = 10;
  const size = Math.max(280, Math.min(width, height) - pad * 2);
  const corner = Math.round(size * 0.168);
  const side = (size - corner * 2) / 6;
  return {
    x: (width - size) / 2,
    y: (height - size) / 2,
    size,
    corner,
    side,
  };
}

// Orthogonal rectangle for one perimeter tile
export function tileRect(index: number, layout: BoardLayout): TileRect {
  const { x, y, size, corner, side } = layout;
  let rx = x;
  let ry = y;
  let w = corner;
  let h = corner;
  let edge: Edge = "corner";

  if (index === 0) {
    rx = x;
    ry = y + size - corner;
  } else if (index >= 1 && index <= 6) {
    rx = x + corner + (index - 1) * side;
    ry = y + size - corner;
    w = side;
    h = corner;
    edge = "bottom";
  } else if (index === 7) {
    rx = x + size - corner;
    ry = y + size - corner;
  } else if (index >= 8 && index <= 13) {
    rx = x + size - corner;
    ry = y + size - corner - (index - 7) * side;
    w = corner;
    h = side;
    edge = "right";
  } else if (index === 14) {
    rx = x + size - corner;
    ry = y;
  } else if (index >= 15 && index <= 20) {
    rx = x + size - corner - (index - 14) * side;
    ry = y;
    w = side;
    h = corner;
    edge = "top";
  } else if (index === 21) {
    rx = x;
    ry = y;
  } else {
    rx = x;
    ry = y + corner + (index - 22) * side;
    w = corner;
    h = side;
    edge = "left";
  }

  return { x: rx, y: ry, w, h, edge, cx: rx + w / 2, cy: ry + h / 2 };
}

// Kept so older callers can still ask for a tile center on the flat board
export function isoPoint(col: number, row: number, originX: number, originY: number): { x: number; y: number } {
  const tile = MAP_V1.find((def) => def.col === col && def.row === row);
  const layout = layoutBoard(originX * 2, originY * 2 + 40);
  if (!tile) return { x: originX, y: originY };
  const rect = tileRect(tile.index, layout);
  return { x: rect.cx, y: rect.cy };
}

// Draw the classic flat Xiangyang board, standees, dice, and particles
export function drawBoard(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  fx: BoardFx,
  width: number,
  height: number,
  time: number,
): void {
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#EFE2C4";
  ctx.fillRect(0, 0, width, height);

  const layout = layoutBoard(width, height);
  drawBoardPlate(ctx, layout);
  drawCenter(ctx, state, fx, layout);

  for (const def of MAP_V1) {
    drawTile(ctx, state, def, layout);
  }

  const standees = state.players.filter((p) => p.alive).slice().sort((a, b) => a.position - b.position || a.id - b.id);
  for (const player of standees) {
    drawStandee(ctx, state, player, fx, layout, time);
  }

  drawParticles(ctx, fx);
  if (fx.bubble) drawBubble(ctx, state, fx, layout);
}

// Outer wooden plate behind the square track
function drawBoardPlate(ctx: CanvasRenderingContext2D, layout: BoardLayout): void {
  ctx.fillStyle = "#E7D3A4";
  ctx.fillRect(layout.x - 6, layout.y - 6, layout.size + 12, layout.size + 12);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.strokeRect(layout.x - 6, layout.y - 6, layout.size + 12, layout.size + 12);
}

// Framed centerpiece plus a dice and event strip
function drawCenter(ctx: CanvasRenderingContext2D, state: GameState, fx: BoardFx, layout: BoardLayout): void {
  const x = layout.x + layout.corner;
  const y = layout.y + layout.corner;
  const s = layout.size - layout.corner * 2;
  ctx.fillStyle = IVORY;
  ctx.fillRect(x, y, s, s);

  const frame = 10;
  const bannerH = Math.max(36, s * 0.16);
  const artBox = s - frame * 2;
  const artH = artBox - bannerH - 8;
  const art = getCenterpiece();

  ctx.save();
  ctx.beginPath();
  ctx.rect(x + frame, y + frame, artBox, artH);
  ctx.clip();
  if (art) {
    const side = Math.min(artBox, artH);
    ctx.drawImage(art, x + frame + (artBox - side) / 2, y + frame + (artH - side) / 2, side, side);
  } else {
    ctx.fillStyle = "#E7F0C8";
    ctx.fillRect(x + frame, y + frame, artBox, artH);
    ctx.fillStyle = INK;
    ctx.font = "700 22px serif";
    ctx.textAlign = "center";
    ctx.fillText("襄阳江湖卷", x + s / 2, y + frame + artH / 2);
  }
  ctx.restore();

  drawOrnateFrame(ctx, x + 4, y + 4, s - 8, s - 8);

  const bannerY = y + s - frame - bannerH;
  ctx.fillStyle = PARCHMENT;
  ctx.fillRect(x + frame, bannerY, artBox, bannerH);
  ctx.strokeStyle = INK_SOFT;
  ctx.lineWidth = 2;
  ctx.strokeRect(x + frame, bannerY, artBox, bannerH);

  const banner = state.log[state.log.length - 1] ?? "襄阳城门大开";
  ctx.fillStyle = INK;
  ctx.font = "600 13px serif";
  ctx.textAlign = "center";
  ctx.fillText(clipText(ctx, banner, artBox - 16), x + s / 2, bannerY + bannerH * 0.38);

  if (fx.dice.length > 0) drawDice(ctx, fx, x + s / 2, bannerY + bannerH * 0.72);
}

// Classic double-line frame with corner ticks
function drawOrnateFrame(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.strokeRect(x, y, w, h);
  ctx.strokeStyle = "#C9A24A";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x + 5, y + 5, w - 10, h - 10);
  ctx.fillStyle = "#D94436";
  const tick = 8;
  for (const [cx, cy] of [
    [x, y],
    [x + w, y],
    [x, y + h],
    [x + w, y + h],
  ] as const) {
    ctx.fillRect(cx - tick / 2, cy - tick / 2, tick, tick);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(cx - tick / 2, cy - tick / 2, tick, tick);
  }
}

// Flat rectangular tile with header strip, label, and owner tint
function drawTile(ctx: CanvasRenderingContext2D, state: GameState, def: TileDef, layout: BoardLayout): void {
  const rect = tileRect(def.index, layout);
  const tile = state.tiles[def.index]!;
  const owner = tile.owner !== null ? state.players[tile.owner] : null;

  ctx.fillStyle = owner ? tint(PARCHMENT, heroById(owner.heroId).color, 0.22) : tileFill(def);
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.w - 1, rect.h - 1);

  if (def.kind === "property" && def.district) {
    drawHeaderStrip(ctx, rect, DISTRICT_COLORS[def.district] ?? "#3FA37A");
  } else {
    drawSpecialAccent(ctx, rect, def.kind);
  }

  if (owner) drawOwnerFlag(ctx, rect, heroById(owner.heroId).color);

  drawTileLabel(ctx, def, tile.level, rect);
  if (def.kind === "property" && tile.level > 0) drawBuilding(ctx, rect, tile.level, owner ? heroById(owner.heroId).color : null);
}

// Warm fill for non-property tiles
function tileFill(def: TileDef): string {
  if (def.kind === "start") return "#F6E2A8";
  if (def.kind === "bank") return "#F3D98A";
  if (def.kind === "villain" || def.kind === "blackshop") return "#E7D3C4";
  if (def.kind === "shrine" || def.kind === "huashan") return "#F4E7FF";
  if (def.kind === "shop") return "#F8E7C8";
  if (def.kind === "minigame") return "#F6D5CF";
  if (def.kind === "station") return "#D9E6F8";
  return PARCHMENT;
}

// Color strip on the inner edge of a property tile
function drawHeaderStrip(ctx: CanvasRenderingContext2D, rect: TileRect, color: string): void {
  const t = Math.max(8, Math.min(rect.w, rect.h) * 0.16);
  ctx.fillStyle = color;
  if (rect.edge === "bottom") ctx.fillRect(rect.x, rect.y, rect.w, t);
  else if (rect.edge === "top") ctx.fillRect(rect.x, rect.y + rect.h - t, rect.w, t);
  else if (rect.edge === "right") ctx.fillRect(rect.x, rect.y, t, rect.h);
  else if (rect.edge === "left") ctx.fillRect(rect.x + rect.w - t, rect.y, t, rect.h);
  else ctx.fillRect(rect.x, rect.y, rect.w, t);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  if (rect.edge === "bottom" || rect.edge === "corner") {
    ctx.beginPath();
    ctx.moveTo(rect.x, rect.y + t);
    ctx.lineTo(rect.x + rect.w, rect.y + t);
    ctx.stroke();
  }
}

// Flat accent bar and icon for special tiles
function drawSpecialAccent(ctx: CanvasRenderingContext2D, rect: TileRect, kind: string): void {
  const color =
    kind === "start" ? "#D94436" :
    kind === "bank" ? "#C9A24A" :
    kind === "villain" || kind === "blackshop" ? "#6B3A2A" :
    kind === "shrine" || kind === "huashan" ? "#8C47B8" :
    kind === "shop" ? "#C9842A" :
    kind === "minigame" ? "#D94436" :
    kind === "station" ? "#3B7DD8" : INK_SOFT;
  drawHeaderStrip(ctx, rect, color);
  drawSpecialIcon(ctx, rect, kind, color);
}

// Small readable icon for a special tile
function drawSpecialIcon(ctx: CanvasRenderingContext2D, rect: TileRect, kind: string, color: string): void {
  const spot = iconSpot(rect);
  ctx.save();
  ctx.translate(spot.x, spot.y);
  ctx.strokeStyle = INK;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.5;
  if (kind === "start") {
    ctx.fillRect(-8, -7, 16, 12);
    ctx.strokeRect(-8, -7, 16, 12);
    ctx.fillStyle = "#F2B830";
    ctx.fillRect(-5, -3, 10, 3);
  } else if (kind === "bank") {
    ctx.beginPath();
    ctx.arc(0, 0, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.font = "700 10px serif";
    ctx.textAlign = "center";
    ctx.fillText("庄", 0, 3);
  } else if (kind === "shop") {
    ctx.fillRect(-8, -6, 16, 12);
    ctx.strokeRect(-8, -6, 16, 12);
    ctx.fillStyle = INK;
    ctx.fillRect(-2, -2, 4, 8);
  } else if (kind === "shrine" || kind === "huashan") {
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(8, 6);
    ctx.lineTo(-8, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (kind === "villain" || kind === "blackshop") {
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(7, 0);
    ctx.lineTo(0, 8);
    ctx.lineTo(-7, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (kind === "minigame") {
    ctx.beginPath();
    ctx.arc(0, 0, 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-4, 0);
    ctx.lineTo(4, 0);
    ctx.moveTo(0, -4);
    ctx.lineTo(0, 4);
    ctx.stroke();
  } else if (kind === "station") {
    ctx.strokeRect(-8, -5, 16, 10);
    ctx.beginPath();
    ctx.moveTo(-8, 0);
    ctx.lineTo(8, 0);
    ctx.stroke();
  }
  ctx.restore();
}

// Icon anchor that stays off the name and the hero feet
function iconSpot(rect: TileRect): { x: number; y: number } {
  if (rect.edge === "bottom") return { x: rect.x + rect.w - 14, y: rect.y + rect.h - 16 };
  if (rect.edge === "top") return { x: rect.x + 14, y: rect.y + 16 };
  if (rect.edge === "right") return { x: rect.x + rect.w - 14, y: rect.y + 14 };
  if (rect.edge === "left") return { x: rect.x + 14, y: rect.y + rect.h - 14 };
  return { x: rect.x + rect.w - 16, y: rect.y + rect.h - 16 };
}

// Small owner-color flag in the outer corner
function drawOwnerFlag(ctx: CanvasRenderingContext2D, rect: TileRect, color: string): void {
  const x = rect.edge === "left" || rect.edge === "bottom" || rect.edge === "corner" ? rect.x + 4 : rect.x + rect.w - 14;
  const y = rect.edge === "top" || rect.edge === "left" ? rect.y + rect.h - 16 : rect.y + 4;
  ctx.fillStyle = color;
  ctx.fillRect(x, y, 10, 12);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x, y, 10, 12);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y + 16);
  ctx.stroke();
}

// Name plus price, level, or toll tag
function drawTileLabel(ctx: CanvasRenderingContext2D, def: TileDef, level: number, rect: TileRect): void {
  const tag = tileTag(def, level);
  ctx.fillStyle = INK;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  if (rect.edge === "left" || rect.edge === "right") {
    ctx.save();
    ctx.translate(rect.cx, rect.cy);
    ctx.rotate(rect.edge === "right" ? -Math.PI / 2 : Math.PI / 2);
    ctx.font = "700 12px serif";
    ctx.fillText(def.name, 0, -7);
    ctx.font = "600 10px sans-serif";
    ctx.fillText(tag, 0, 8);
    ctx.restore();
    return;
  }

  const nameY = rect.edge === "corner" ? rect.cy + 4 : rect.cy + 2;
  ctx.font = rect.edge === "corner" ? "700 13px serif" : "700 12px serif";
  ctx.fillText(def.name, rect.cx, nameY);
  ctx.font = "600 10px sans-serif";
  ctx.fillText(tag, rect.cx, nameY + 14);
}

// Short price or building tag
function tileTag(def: TileDef, level: number): string {
  if (def.kind === "property" && def.price) {
    if (level <= 0) return def.price + "两";
    const toll = Math.round(def.price * (TOLL_RATE[level] ?? 0.15));
    return (BUILDING_NAMES[level] ?? "Lv" + level) + " · 租" + toll;
  }
  if (def.kind === "start") return "起点 +2000";
  if (def.kind === "bank") return "钱庄";
  if (def.kind === "shop") return "藏宝阁";
  if (def.kind === "station") return "驿站";
  if (def.kind === "villain") return "霉运";
  if (def.kind === "blackshop") return "黑店";
  if (def.kind === "shrine" || def.kind === "huashan") return "奇遇";
  if (def.kind === "minigame") return "比武";
  return "";
}

// Building sprite parked on the inner header so names stay readable
function drawBuilding(ctx: CanvasRenderingContext2D, rect: TileRect, level: number, ownerColor: string | null): void {
  const sprite = getBuilding(level);
  const size = Math.min(28, Math.min(rect.w, rect.h) * 0.42);
  let x = rect.cx;
  let y = rect.cy;
  if (rect.edge === "bottom") {
    x = rect.x + 16;
    y = rect.y + 18;
  } else if (rect.edge === "top") {
    x = rect.x + rect.w - 16;
    y = rect.y + rect.h - 18;
  } else if (rect.edge === "right") {
    x = rect.x + 18;
    y = rect.y + rect.h - 16;
  } else if (rect.edge === "left") {
    x = rect.x + rect.w - 18;
    y = rect.y + 16;
  }

  if (ownerColor) {
    ctx.fillStyle = ownerColor;
    ctx.beginPath();
    ctx.arc(x, y + size * 0.28, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  if (sprite) {
    const h = size;
    const w = h * (sprite.naturalWidth / Math.max(1, sprite.naturalHeight));
    ctx.drawImage(sprite, x - w / 2, y - h / 2, w, h);
    return;
  }

  ctx.fillStyle = "#FFF8EA";
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.fillRect(x - 8, y - 8, 16, 14);
  ctx.strokeRect(x - 8, y - 8, 16, 14);
}

// Upright standee with slot offsets and a tile-to-tile hop
function drawStandee(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  player: PlayerState,
  fx: BoardFx,
  layout: BoardLayout,
  time: number,
): void {
  const hopLeft = fx.hop[player.id] ?? 0;
  const from = fx.hopFrom[player.id] ?? player.position;
  const to = fx.hopTo[player.id] ?? player.position;
  const fromRect = tileRect(from, layout);
  const toRect = tileRect(player.position, layout);
  const dest = hopLeft > 0 ? tileRect(to, layout) : toRect;
  const hopT = hopLeft > 0 ? 1 - hopLeft / HOP_MS : 1;
  const ease = hopT * hopT * (3 - 2 * hopT);
  const baseX = hopLeft > 0 ? fromRect.cx + (dest.cx - fromRect.cx) * ease : dest.cx;
  const baseY = hopLeft > 0 ? fromRect.cy + (dest.cy - fromRect.cy) * ease : dest.cy;
  const arc = hopLeft > 0 ? Math.sin(hopT * Math.PI) * 16 : Math.sin(time / 320 + player.id) * 1.6;
  const squashLeft = fx.squash[player.id] ?? 0;
  const squash = squashLeft > 0 ? 1 + Math.sin((1 - squashLeft / SQUASH_MS) * Math.PI) * 0.12 : 1;

  const mates = state.players.filter((o) => o.alive && o.position === player.position);
  const slot = mates.findIndex((o) => o.id === player.id);
  const offset = slotOffset(dest, slot, mates.length);
  const x = baseX + offset.x;
  const y = baseY + offset.y - arc;
  const hero = heroById(player.heroId);
  const sprite = getStandee(player.heroId);
  const standH = Math.max(34, Math.min(52, layout.corner * 0.62));

  ctx.fillStyle = "rgba(43,30,22,0.16)";
  ctx.beginPath();
  ctx.ellipse(x, y + standH * 0.42, 11, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = hero.color;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.ellipse(x, y + standH * 0.42, 12, 4.5, 0, 0, Math.PI * 2);
  ctx.stroke();

  if (sprite) {
    const h = standH;
    const w = h * (sprite.naturalWidth / Math.max(1, sprite.naturalHeight));
    ctx.save();
    ctx.translate(x, y + standH * 0.38);
    ctx.scale(squash, 2 - squash);
    ctx.drawImage(sprite, -w / 2, -h, w, h);
    ctx.restore();
  } else {
    ctx.fillStyle = hero.color;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  if (state.currentPlayer === player.id) {
    ctx.strokeStyle = "#D94436";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(x, y + standH * 0.42, 15, 6, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
}

// Spread 2–4 heroes across the same tile without covering the name
function slotOffset(rect: TileRect, slot: number, count: number): { x: number; y: number } {
  const spread = (slot - (count - 1) / 2) * 12;
  if (rect.edge === "left" || rect.edge === "right") return { x: 0, y: spread };
  return { x: spread, y: rect.edge === "corner" ? 8 : 6 };
}

// Dice faces in the center feedback strip
function drawDice(ctx: CanvasRenderingContext2D, fx: BoardFx, cx: number, cy: number): void {
  fx.dice.forEach((face, i) => {
    const x = cx + (i - (fx.dice.length - 1) / 2) * 28;
    const y = cy + Math.sin(fx.diceSpin + i) * 2;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = "#FFF8EA";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.fillRect(-11, -11, 22, 22);
    ctx.strokeRect(-11, -11, 22, 22);
    ctx.fillStyle = "#D94436";
    ctx.font = "700 13px serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(face), 0, 1);
    ctx.restore();
  });
}

// Yuanbao particles and floating silver popups
function drawParticles(ctx: CanvasRenderingContext2D, fx: BoardFx): void {
  for (const coin of fx.coins) {
    ctx.fillStyle = "#F2B830";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(coin.x, coin.y, 7, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.font = "700 14px sans-serif";
  ctx.textAlign = "center";
  for (const pop of fx.popups) {
    ctx.fillStyle = pop.color;
    ctx.fillText(pop.text, pop.x, pop.y);
  }
}

// Speech bubble over a standee on the flat board
function drawBubble(ctx: CanvasRenderingContext2D, state: GameState, fx: BoardFx, layout: BoardLayout): void {
  const player = state.players[fx.bubble!.playerId];
  if (!player) return;
  const rect = tileRect(player.position, layout);
  const text = fx.bubble!.text;
  ctx.font = "12px sans-serif";
  const w = Math.min(180, ctx.measureText(text).width + 16);
  const x = rect.cx - w / 2;
  const y = rect.y - 8;
  ctx.fillStyle = "#FFF8EA";
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x, y, w, 24, 8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = INK;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(text, rect.cx, y + 16);
}

// Mix parchment with an owner color
function tint(base: string, overlay: string, amount: number): string {
  const a = parseInt(base.slice(1), 16);
  const b = parseInt(overlay.slice(1), 16);
  const mix = (shift: number) => Math.round(((a >> shift) & 255) * (1 - amount) + ((b >> shift) & 255) * amount);
  return `rgb(${mix(16)},${mix(8)},${mix(0)})`;
}

// Trim a banner line to the center strip
function clipText(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(out + "…").width > max) out = out.slice(0, -1);
  return out + "…";
}

// Advance particles, hops, and squash by dt milliseconds
export function tickFx(fx: BoardFx, dt: number): void {
  fx.diceSpin += dt / 80;
  for (const id of Object.keys(fx.hop)) {
    const key = Number(id);
    const left = Math.max(0, (fx.hop[key] ?? 0) - dt);
    fx.hop[key] = left;
    if (left === 0 && (fx.squash[key] ?? 0) === 0) fx.squash[key] = SQUASH_MS;
  }
  for (const id of Object.keys(fx.squash)) {
    const key = Number(id);
    fx.squash[key] = Math.max(0, (fx.squash[key] ?? 0) - dt);
  }
  for (const pop of fx.popups) {
    pop.y -= dt / 30;
    pop.life -= dt;
  }
  fx.popups = fx.popups.filter((p) => p.life > 0);
  for (const coin of fx.coins) {
    coin.x += coin.vx * dt;
    coin.y += coin.vy * dt;
    coin.vy += dt * 0.0015;
    coin.life -= dt;
  }
  fx.coins = fx.coins.filter((c) => c.life > 0);
  if (fx.bubble) {
    fx.bubble.life -= dt;
    if (fx.bubble.life <= 0) fx.bubble = null;
  }
}

// Spawn a silver popup
export function pushPopup(fx: BoardFx, x: number, y: number, amount: number): void {
  fx.popups.push({
    x,
    y,
    text: (amount > 0 ? "+" : "") + amount + "两",
    life: 900,
    color: amount >= 0 ? "#1F7A4D" : "#D94436",
  });
}

// Fling a few yuanbao along an arc
export function pushCoins(fx: BoardFx, x: number, y: number): void {
  for (let i = 0; i < 6; i++) {
    fx.coins.push({
      x,
      y,
      vx: (Math.random() - 0.5) * 0.18,
      vy: -0.12 - Math.random() * 0.08,
      life: 700,
    });
  }
}
