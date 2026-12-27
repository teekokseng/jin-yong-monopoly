import { DISTRICT_COLORS, MAP_V1, tileDef } from "../data/mapV1.ts";
import { heroById } from "../data/characters.ts";
import type { GameState, PlayerState } from "../engine/types.ts";
import { getBuilding, getCenterpiece, getStandee } from "./assetLoader.ts";

const INK = "#2B1E17";
const TILE_W = 78;
const TILE_H = 40;
const HOP_MS = 220;
const SQUASH_MS = 140;

export interface BoardFx {
  hop: Record<number, number>;
  squash: Record<number, number>;
  popups: Array<{ x: number; y: number; text: string; life: number; color: string }>;
  coins: Array<{ x: number; y: number; vx: number; vy: number; life: number }>;
  dice: number[];
  diceSpin: number;
  bubble: { playerId: number; text: string; life: number } | null;
}

// Create an empty effects bag
export function makeFx(): BoardFx {
  return { hop: {}, squash: {}, popups: [], coins: [], dice: [], diceSpin: 0, bubble: null };
}

// Start a bouncy hop for one standee
export function startHop(fx: BoardFx, playerId: number): void {
  fx.hop[playerId] = HOP_MS;
  fx.squash[playerId] = 0;
}

// Project a grid cell onto the isometric canvas
export function isoPoint(col: number, row: number, originX: number, originY: number): { x: number; y: number } {
  return {
    x: originX + (col - row) * (TILE_W / 2),
    y: originY + (col + row) * (TILE_H / 2),
  };
}

// Draw the illustrated Xiangyang board, standees, dice, and particles
export function drawBoard(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  fx: BoardFx,
  width: number,
  height: number,
  time: number,
): void {
  ctx.clearRect(0, 0, width, height);
  const sky = ctx.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, "#FBE7B2");
  sky.addColorStop(1, "#F7EED8");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  const originX = width * 0.5;
  const originY = height * 0.16;

  drawCourtyard(ctx, originX, originY);

  const order = MAP_V1.slice().sort((a, b) => a.col + a.row - (b.col + b.row));
  for (const def of order) {
    drawTile(ctx, state, def.index, originX, originY);
  }

  const standees = state.players.filter((p) => p.alive).slice().sort((a, b) => a.position - b.position || a.id - b.id);
  for (const player of standees) {
    drawStandee(ctx, state, player, fx, originX, originY, time);
  }

  if (fx.dice.length > 0) drawDice(ctx, fx, width, height);
  drawParticles(ctx, fx);
  if (fx.bubble) drawBubble(ctx, state, fx, originX, originY);
}

// Painted centerpiece inside the board loop, with a parchment fallback
function drawCourtyard(ctx: CanvasRenderingContext2D, originX: number, originY: number): void {
  const c = isoPoint(3.5, 3.5, originX, originY);
  const art = getCenterpiece();
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(c.x, c.y + 8, 168, 92, 0, 0, Math.PI * 2);
  ctx.clip();
  if (art) {
    const size = 250;
    ctx.drawImage(art, c.x - size / 2, c.y - size / 2 + 6, size, size);
  } else {
    ctx.fillStyle = "#E7F3C8";
    ctx.fillRect(c.x - 180, c.y - 100, 360, 210);
    ctx.fillStyle = INK;
    ctx.font = "700 22px serif";
    ctx.textAlign = "center";
    ctx.fillText("襄阳江湖卷", c.x, c.y + 8);
  }
  ctx.restore();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(c.x, c.y + 8, 168, 92, 0, 0, Math.PI * 2);
  ctx.stroke();
}

// Extruded isometric tile with ownership strip and building
function drawTile(ctx: CanvasRenderingContext2D, state: GameState, index: number, originX: number, originY: number): void {
  const def = tileDef(index);
  const tile = state.tiles[index]!;
  const p = isoPoint(def.col, def.row, originX, originY);
  const depth = 10 + (def.kind === "property" ? tile.level * 3 : 6);
  const top = tileColor(def.kind, def.district);

  face(ctx, p.x, p.y + depth, top, depth);
  diamond(ctx, p.x, p.y, top);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  diamondPath(ctx, p.x, p.y);
  ctx.stroke();

  if (tile.owner !== null) {
    const owner = state.players[tile.owner]!;
    ctx.fillStyle = heroById(owner.heroId).color;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + 10, 16, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.stroke();
  }

  if (def.kind === "property") drawBuilding(ctx, p.x, p.y - 2, tile.level, def.district ?? "A", tile.owner !== null ? heroById(state.players[tile.owner]!.heroId).color : null);
  else drawLandmark(ctx, p.x, p.y - 4, def.kind);

  ctx.fillStyle = INK;
  ctx.font = "10px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(def.name, p.x, p.y + 22);
}

// Top face colors by tile role
function tileColor(kind: string, district?: string): string {
  if (kind === "property" && district) return DISTRICT_COLORS[district] ?? "#F7EED8";
  if (kind === "start") return "#F2B830";
  if (kind === "bank") return "#F2B830";
  if (kind === "villain") return "#8C47B8";
  if (kind === "huashan") return "#D9C7FF";
  if (kind === "blackshop") return "#5C4638";
  if (kind === "shop") return "#F6D7B0";
  if (kind === "minigame") return "#D94436";
  if (kind === "shrine") return "#F7EED8";
  if (kind === "station") return "#3B7DD8";
  return "#F7EED8";
}

// Illustrated 4-tier building, with a geometric fallback
function drawBuilding(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  level: number,
  district: string,
  ownerColor: string | null,
): void {
  if (level <= 0) return;
  const sprite = getBuilding(level);
  if (sprite) {
    const h = 28 + level * 6;
    const w = h * (sprite.naturalWidth / sprite.naturalHeight);
    if (ownerColor) {
      ctx.fillStyle = ownerColor;
      ctx.beginPath();
      ctx.ellipse(x, y + 2, w * 0.38, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.drawImage(sprite, x - w / 2, y - h, w, h);
    return;
  }
  const color = DISTRICT_COLORS[district] ?? "#3FA37A";
  const h = 8 + level * 7;
  const w = 10 + level * 2;
  ctx.fillStyle = "#FFF8EA";
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.fillRect(x - w, y - h, w * 2, h);
  ctx.strokeRect(x - w, y - h, w * 2, h);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x - w - 3, y - h);
  ctx.lineTo(x, y - h - 8 - level);
  ctx.lineTo(x + w + 3, y - h);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

// Corner and special-tile silhouettes
function drawLandmark(ctx: CanvasRenderingContext2D, x: number, y: number, kind: string): void {
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.fillStyle = "#FFF8EA";
  if (kind === "start") {
    ctx.fillRect(x - 14, y - 22, 6, 22);
    ctx.fillRect(x + 8, y - 22, 6, 22);
    ctx.strokeRect(x - 14, y - 22, 6, 22);
    ctx.strokeRect(x + 8, y - 22, 6, 22);
    ctx.fillStyle = "#D94436";
    ctx.fillRect(x - 16, y - 28, 32, 8);
    ctx.strokeRect(x - 16, y - 28, 32, 8);
  } else if (kind === "bank") {
    ctx.fillStyle = "#F2B830";
    ctx.fillRect(x - 12, y - 20, 24, 18);
    ctx.strokeRect(x - 12, y - 20, 24, 18);
    ctx.fillStyle = INK;
    ctx.fillRect(x - 3, y - 12, 6, 10);
  } else if (kind === "huashan") {
    ctx.beginPath();
    ctx.arc(x, y - 12, 12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y - 12, 6, 0, Math.PI * 2);
    ctx.stroke();
  } else if (kind === "villain") {
    ctx.fillStyle = "#8C47B8";
    ctx.beginPath();
    ctx.moveTo(x, y - 24);
    ctx.lineTo(x + 8, y - 8);
    ctx.lineTo(x - 8, y - 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (kind === "shop") {
    ctx.fillRect(x - 10, y - 16, 20, 14);
    ctx.strokeRect(x - 10, y - 16, 20, 14);
  } else if (kind === "minigame") {
    ctx.beginPath();
    ctx.arc(x, y - 10, 8, 0, Math.PI * 2);
    ctx.stroke();
  } else if (kind === "shrine") {
    ctx.beginPath();
    ctx.moveTo(x, y - 22);
    ctx.lineTo(x + 10, y - 6);
    ctx.lineTo(x - 10, y - 6);
    ctx.closePath();
    ctx.stroke();
  } else if (kind === "station") {
    ctx.strokeRect(x - 8, y - 16, 16, 12);
  } else if (kind === "blackshop") {
    ctx.fillStyle = "#2B1E17";
    ctx.fillRect(x - 9, y - 16, 18, 14);
  }
}

// Full-body standee with idle bob, hop arc, and landing squash
function drawStandee(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  player: PlayerState,
  fx: BoardFx,
  originX: number,
  originY: number,
  time: number,
): void {
  const def = tileDef(player.position);
  const p = isoPoint(def.col, def.row, originX, originY);
  const mates = state.players.filter((o) => o.alive && o.position === player.position);
  const slot = mates.findIndex((o) => o.id === player.id);
  const hopLeft = fx.hop[player.id] ?? 0;
  const hopT = hopLeft > 0 ? 1 - hopLeft / HOP_MS : 0;
  const arc = hopLeft > 0 ? Math.sin(hopT * Math.PI) * 18 : Math.sin(time / 280 + player.id) * 2.2;
  const squashLeft = fx.squash[player.id] ?? 0;
  const squash = squashLeft > 0 ? 1 + Math.sin((1 - squashLeft / SQUASH_MS) * Math.PI) * 0.16 : 1;
  const breath = 1 + Math.sin(time / 420 + player.id) * 0.025;
  const x = p.x + (slot - (mates.length - 1) / 2) * 16;
  const y = p.y - 4 - arc;
  const hero = heroById(player.heroId);
  const sprite = getStandee(player.heroId);

  ctx.fillStyle = "rgba(43,30,23,0.2)";
  ctx.beginPath();
  ctx.ellipse(x, p.y + 3, 12, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = hero.color;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(x, p.y + 2, 13, 5, 0, 0, Math.PI * 2);
  ctx.stroke();

  if (sprite) {
    const h = 54 * breath;
    const w = h * (sprite.naturalWidth / sprite.naturalHeight);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(squash, 2 - squash);
    ctx.drawImage(sprite, -w / 2, -h, w, h);
    ctx.restore();
  } else {
    ctx.fillStyle = hero.color;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y - 16, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#F6D7B0";
    ctx.beginPath();
    ctx.arc(x, y - 24, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  if (state.currentPlayer === player.id) {
    ctx.strokeStyle = "#D94436";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(x, p.y + 2, 16, 6.5, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
}

// Tumbling dice faces
function drawDice(ctx: CanvasRenderingContext2D, fx: BoardFx, width: number, height: number): void {
  const cx = width * 0.5;
  const cy = height * 0.42;
  fx.dice.forEach((face, i) => {
    const x = cx + (i - (fx.dice.length - 1) / 2) * 46;
    const y = cy + Math.sin(fx.diceSpin + i) * 6;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.sin(fx.diceSpin) * 0.2);
    ctx.fillStyle = "#FFF8EA";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.fillRect(-16, -16, 32, 32);
    ctx.strokeRect(-16, -16, 32, 32);
    ctx.fillStyle = "#D94436";
    ctx.font = "700 18px serif";
    ctx.textAlign = "center";
    ctx.fillText(String(face), 0, 6);
    ctx.restore();
  });
}

// Arcing yuanbao particles and floating silver popups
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

// Speech bubble over a standee
function drawBubble(ctx: CanvasRenderingContext2D, state: GameState, fx: BoardFx, originX: number, originY: number): void {
  const player = state.players[fx.bubble!.playerId];
  if (!player) return;
  const def = tileDef(player.position);
  const p = isoPoint(def.col, def.row, originX, originY);
  const text = fx.bubble!.text;
  ctx.font = "12px sans-serif";
  const w = Math.min(180, ctx.measureText(text).width + 16);
  const x = p.x - w / 2;
  const y = p.y - 78;
  ctx.fillStyle = "#FFF8EA";
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x, y, w, 24, 8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = INK;
  ctx.textAlign = "center";
  ctx.fillText(text, p.x, y + 16);
}

// Diamond path for a tile top
function diamondPath(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.beginPath();
  ctx.moveTo(x, y - TILE_H / 2);
  ctx.lineTo(x + TILE_W / 2, y);
  ctx.lineTo(x, y + TILE_H / 2);
  ctx.lineTo(x - TILE_W / 2, y);
  ctx.closePath();
}

// Fill a tile diamond
function diamond(ctx: CanvasRenderingContext2D, x: number, y: number, color: string): void {
  diamondPath(ctx, x, y);
  ctx.fillStyle = color;
  ctx.fill();
}

// Left and right extrusion faces
function face(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, depth: number): void {
  ctx.fillStyle = shade(color, -18);
  ctx.beginPath();
  ctx.moveTo(x - TILE_W / 2, y - depth);
  ctx.lineTo(x, y + TILE_H / 2 - depth);
  ctx.lineTo(x, y + TILE_H / 2);
  ctx.lineTo(x - TILE_W / 2, y);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = shade(color, -32);
  ctx.beginPath();
  ctx.moveTo(x + TILE_W / 2, y - depth);
  ctx.lineTo(x, y + TILE_H / 2 - depth);
  ctx.lineTo(x, y + TILE_H / 2);
  ctx.lineTo(x + TILE_W / 2, y);
  ctx.closePath();
  ctx.fill();
  void depth;
}

// Darken a hex color
function shade(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, (n >> 16) + amt));
  const g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amt));
  const b = Math.max(0, Math.min(255, (n & 255) + amt));
  return `rgb(${r},${g},${b})`;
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

// Spawn a silver popup near the board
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
