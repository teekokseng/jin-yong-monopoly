import { DISTRICT_COLORS, MAP_V1, tileDef } from "../data/mapV1.ts";
import { heroById } from "../data/characters.ts";
import type { GameState, PlayerState } from "../engine/types.ts";

const INK = "#2B1E17";
const TILE_W = 78;
const TILE_H = 40;

export interface BoardFx {
  hop: Record<number, number>;
  popups: Array<{ x: number; y: number; text: string; life: number; color: string }>;
  coins: Array<{ x: number; y: number; vx: number; vy: number; life: number }>;
  dice: number[];
  diceSpin: number;
  bubble: { playerId: number; text: string; life: number } | null;
}

// Create an empty effects bag
export function makeFx(): BoardFx {
  return { hop: {}, popups: [], coins: [], dice: [], diceSpin: 0, bubble: null };
}

// Project a grid cell onto the isometric canvas
export function isoPoint(col: number, row: number, originX: number, originY: number): { x: number; y: number } {
  return {
    x: originX + (col - row) * (TILE_W / 2),
    y: originY + (col + row) * (TILE_H / 2),
  };
}

// Draw the 2.5D Xiangyang board, standees, dice, and particles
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
  const originY = height * 0.18;

  drawCourtyard(ctx, originX, originY);

  const order = MAP_V1.slice().sort((a, b) => a.col + a.row - (b.col + b.row));
  for (const def of order) {
    drawTile(ctx, state, def.index, originX, originY);
  }

  for (const player of state.players) {
    if (!player.alive) continue;
    drawStandee(ctx, state, player, fx, originX, originY, time);
  }

  if (fx.dice.length > 0) drawDice(ctx, fx, width, height);
  drawParticles(ctx, fx);
  if (fx.bubble) drawBubble(ctx, state, fx, originX, originY);
}

// Soft inner courtyard with a sun and title plaque
function drawCourtyard(ctx: CanvasRenderingContext2D, originX: number, originY: number): void {
  const c = isoPoint(3.5, 3.5, originX, originY);
  ctx.fillStyle = "#E7F3C8";
  ctx.beginPath();
  ctx.ellipse(c.x, c.y + 10, 150, 78, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = "#F2B830";
  ctx.beginPath();
  ctx.arc(c.x + 70, c.y - 36, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = INK;
  ctx.font = "700 22px serif";
  ctx.textAlign = "center";
  ctx.fillText("襄阳江湖卷", c.x, c.y + 8);
  ctx.font = "12px serif";
  ctx.fillText("晴日 · 元宝 · 江湖", c.x, c.y + 26);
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
    ctx.fillRect(p.x - 16, p.y + 8, 32, 5);
    ctx.strokeRect(p.x - 16, p.y + 8, 32, 5);
  }

  if (def.kind === "property") drawBuilding(ctx, p.x, p.y - 6, tile.level, def.district ?? "A");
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

// Four stepped miniature buildings
function drawBuilding(ctx: CanvasRenderingContext2D, x: number, y: number, level: number, district: string): void {
  if (level <= 0) return;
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
  if (level >= 3) {
    ctx.fillStyle = "#F2B830";
    ctx.fillRect(x - 3, y - h - 12 - level, 6, 6);
  }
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

// Bouncy chibi standee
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
  const bounce = Math.sin(time / 180 + player.id) * 2 + (fx.hop[player.id] ?? 0);
  const x = p.x + (slot - (mates.length - 1) / 2) * 14;
  const y = p.y - 18 - bounce;
  const hero = heroById(player.heroId);
  ctx.fillStyle = "rgba(43,30,23,0.18)";
  ctx.beginPath();
  ctx.ellipse(x, p.y + 2, 8, 3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = hero.color;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#F6D7B0";
  ctx.beginPath();
  ctx.arc(x, y - 8, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = INK;
  ctx.font = "700 10px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(player.name.slice(0, 1), x, y + 3);
  if (state.currentPlayer === player.id) {
    ctx.strokeStyle = "#D94436";
    ctx.strokeRect(x - 12, y - 18, 24, 30);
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
  const y = p.y - 62;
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

// Advance particles and hops by dt milliseconds
export function tickFx(fx: BoardFx, dt: number): void {
  fx.diceSpin += dt / 80;
  for (const id of Object.keys(fx.hop)) {
    const key = Number(id);
    fx.hop[key] = Math.max(0, (fx.hop[key] ?? 0) - dt / 40);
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

// Spawn a silver popup near the board center-top of a tile is handled by the caller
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
