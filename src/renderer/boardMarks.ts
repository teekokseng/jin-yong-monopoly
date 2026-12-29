import { MAP_V2, nodeById, type NodeKind } from "../data/mapV2.ts";
import type { GameState } from "../engine/types.ts";
import { nodeWorld, plotAnchorWorld, roofColor } from "../world/tilemap.ts";
import { peekImage } from "./assetLoader.ts";
import { buildingAnchorY, buildingDrawWidth, playerBuildingUrl, visualBuildingLevel } from "./buildingManifest.ts";
import { wuxiaFont } from "./wuxiaFont.ts";

export interface BuildFx {
  nodeId: string;
  owner: number;
  kind: "buy" | "upgrade";
  fromLevel: number;
  toLevel: number;
  age: number;
}

export interface StepTrail {
  x: number;
  y: number;
  age: number;
}

const TYPE_ICON: Record<NodeKind, string> = {
  start: "起",
  property: "地",
  shop: "铺",
  shrine: "遇",
  minigame: "戏",
  trap: "谷",
  bank: "庄",
  heaven_gate: "门",
  unlucky: "谷",
  heaven: "宴",
};

const FLAG_CACHE = new Map<string, HTMLCanvasElement>();

// Draw the walking road that joins every neighboring tile
export function drawPathRoads(ctx: CanvasRenderingContext2D): void {
  const drawn = new Set<string>();
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const node of MAP_V2) {
    const from = nodeWorld(node.id);
    for (const nextId of node.neighbors) {
      const key = node.id < nextId ? node.id + ">" + nextId : nextId + ">" + node.id;
      if (drawn.has(key)) continue;
      drawn.add(key);
      const to = nodeWorld(nextId);
      ctx.strokeStyle = "rgba(92, 52, 22, 0.55)";
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
      ctx.strokeStyle = "rgba(242, 196, 92, 0.78)";
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
    }
  }
  ctx.restore();
}

// Prominent numbered plate on every stepping stone, with an owner ring when claimed
export function drawTilePlates(ctx: CanvasRenderingContext2D, state: GameState, activeId: string | null, time: number): void {
  const plate = peekImage("/assets/props/tile-plate.webp");
  const activePlate = peekImage("/assets/props/tile-plate-active.webp");
  for (const node of MAP_V2) {
    const pos = nodeWorld(node.id);
    const prop = state.properties.find((entry) => entry.nodeId === node.id);
    const owner = prop?.owner ?? null;
    const active = node.id === activeId;
    const img = active ? activePlate ?? plate : plate;
    const w = active ? 52 : 44;
    const h = active ? 36 : 30;
    ctx.save();
    if (img) ctx.drawImage(img, pos.x - w / 2, pos.y - h / 2 + 2, w, h);
    else {
      ctx.fillStyle = "#F6E2B3";
      ctx.strokeStyle = "#2B1E17";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(pos.x, pos.y + 1, w / 2, h / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    if (owner !== null) {
      ctx.strokeStyle = roofColor(owner);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(pos.x, pos.y + 2, w / 2 + 3, h / 2 + 2, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.font = wuxiaFont(14);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#2B1E17";
    ctx.fillStyle = "#FFF8D6";
    const mark = node.type === "property" ? String(MAP_V2.indexOf(node) + 1) : TYPE_ICON[node.type];
    ctx.strokeText(mark, pos.x, pos.y + 1);
    ctx.fillText(mark, pos.x, pos.y + 1);
    ctx.restore();
  }
  if (activeId) drawLandingMarker(ctx, activeId, time);
}

// Bounce the landing marker over the tile the hero just reached
function drawLandingMarker(ctx: CanvasRenderingContext2D, nodeId: string, time: number): void {
  const pos = nodeWorld(nodeId);
  const marker = peekImage("/assets/props/landing-marker.webp");
  const bob = 5 * Math.sin(time * 7);
  ctx.save();
  if (marker) ctx.drawImage(marker, pos.x - 16, pos.y - 52 + bob, 32, 42);
  else {
    ctx.fillStyle = "#F2B830";
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y - 28 + bob);
    ctx.lineTo(pos.x - 10, pos.y - 46 + bob);
    ctx.lineTo(pos.x + 10, pos.y - 46 + bob);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

// Highlight the destination chosen by the dice
export function drawTileHighlights(
  ctx: CanvasRenderingContext2D,
  currentId: string,
  destId: string | null,
  color: string,
  time: number,
): void {
  const pulse = 0.5 + 0.4 * Math.sin(time * 6);
  const current = nodeWorld(currentId);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.globalAlpha = pulse;
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.ellipse(current.x, current.y + 1, 26, 16, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  if (!destId || destId === currentId) return;
  const dest = nodeWorld(destId);
  ctx.save();
  ctx.strokeStyle = "#FFF4C2";
  ctx.fillStyle = "rgba(255, 213, 79, 0.28)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(dest.x, dest.y + 1, 28, 17, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.font = wuxiaFont(14);
  ctx.textAlign = "center";
  ctx.fillStyle = "#2B1E17";
  ctx.fillText("终点", dest.x, dest.y - 28);
  ctx.restore();
}

// Fade a step-trail dot left on each hop
export function drawStepTrails(ctx: CanvasRenderingContext2D, trails: StepTrail[]): void {
  const img = peekImage("/assets/props/step-trail.webp");
  for (const trail of trails) {
    const alpha = Math.max(0, 1 - trail.age / 0.4);
    ctx.save();
    ctx.globalAlpha = alpha;
    if (img) ctx.drawImage(img, trail.x - 12, trail.y - 10, 24, 22);
    else {
      ctx.fillStyle = "#F2C14E";
      ctx.beginPath();
      ctx.ellipse(trail.x, trail.y + 2, 8, 5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

// Soft elliptical ground shadow under a lot sprite
function drawLotShadow(ctx: CanvasRenderingContext2D, width: number): void {
  ctx.save();
  ctx.fillStyle = "rgba(62, 38, 18, 0.28)";
  ctx.beginPath();
  ctx.ellipse(2, 3, width * 0.38, width * 0.12, 0.18, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// Draw one sprite-sheet frame
function drawSheetFrame(
  ctx: CanvasRenderingContext2D,
  url: string,
  frame: number,
  frameW: number,
  x: number,
  y: number,
  w: number,
  h: number,
): boolean {
  const img = peekImage(url);
  if (!img) return false;
  ctx.drawImage(img, frame * frameW, 0, frameW, frameW, x, y, w, h);
  return true;
}

// Tint a white flag frame to the owner's colour
function tintedFlag(frame: number, color: string): HTMLCanvasElement | null {
  const key = frame + ":" + color;
  const cached = FLAG_CACHE.get(key);
  if (cached) return cached;
  const img = peekImage("/assets/props/fx-flag-wave.webp");
  if (!img || typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const paint = canvas.getContext("2d");
  if (!paint) return null;
  paint.drawImage(img, frame * 128, 0, 128, 128, 0, 0, 128, 128);
  paint.globalCompositeOperation = "source-atop";
  paint.fillStyle = color;
  paint.fillRect(0, 0, 128, 128);
  FLAG_CACHE.set(key, canvas);
  return canvas;
}

// Owner flag that loops on a claimed lot
function drawOwnerFlag(ctx: CanvasRenderingContext2D, owner: number, time: number, width: number): void {
  const frame = Math.floor(time * 8) % 6;
  const tinted = tintedFlag(frame, roofColor(owner));
  const size = Math.max(28, width * 0.42);
  if (tinted) ctx.drawImage(tinted, -width * 0.52, -width * 0.72, size, size);
}

// Pop scale for a newly bought building
function buyScale(age: number): number {
  if (age < 0.6) return 0.2;
  const u = Math.min(1, (age - 0.6) / 0.6);
  if (u < 0.7) return 0.6 + (u / 0.7) * 0.48;
  return 1.08 - ((u - 0.7) / 0.3) * 0.08;
}

// Draw one property lot: deed sign or pre-coloured building, shadow, flag, and juice
export function drawOwnedBuilding(
  ctx: CanvasRenderingContext2D,
  nodeId: string,
  owner: number | null,
  level: number,
  time: number,
  fx: BuildFx | undefined,
): void {
  const anchor = plotAnchorWorld(nodeId);
  const showing = fx && fx.kind === "upgrade" && fx.age < 4 / 14 ? fx.fromLevel : level;
  const visual = visualBuildingLevel(showing);
  const width = buildingDrawWidth(showing);
  const height = width;
  const anchorY = buildingAnchorY(showing);
  let scale = 1;
  if (fx?.kind === "buy") scale = buyScale(fx.age);
  if (fx?.kind === "upgrade" && fx.age >= 4 / 14) scale = buyScale(fx.age - 4 / 14 + 0.6);
  ctx.save();
  ctx.translate(anchor.x, anchor.y);
  ctx.scale(scale, scale);
  drawLotShadow(ctx, width);
  const sprite = peekImage(playerBuildingUrl(owner, showing));
  if (sprite) ctx.drawImage(sprite, -width * 0.5, -height * anchorY, width, height);
  if (owner !== null && visual >= 1) drawOwnerFlag(ctx, owner, time, width);
  ctx.restore();
  if (fx?.kind === "buy") drawBuyFx(ctx, anchor.x, anchor.y, fx.age);
  if (fx?.kind === "upgrade") drawUpgradeFx(ctx, anchor.x, anchor.y, fx.age);
}

// Stamp, then dust, while a bought lot pops in
function drawBuyFx(ctx: CanvasRenderingContext2D, x: number, y: number, age: number): void {
  if (age < 0.6) {
    const frame = Math.min(5, Math.floor(age * 10));
    drawSheetFrame(ctx, "/assets/props/fx-deed-stamp.webp", frame, 128, x - 32, y - 72, 64, 64);
  }
  if (age >= 0.6 && age < 0.6 + 8 / 12) {
    const frame = Math.min(7, Math.floor((age - 0.6) * 12));
    drawSheetFrame(ctx, "/assets/props/fx-build-dust.webp", frame, 128, x - 40, y - 48, 80, 80);
  }
}

// Upgrade burst that swaps the building at frame 4
function drawUpgradeFx(ctx: CanvasRenderingContext2D, x: number, y: number, age: number): void {
  if (age > 8 / 14) return;
  const frame = Math.min(7, Math.floor(age * 14));
  drawSheetFrame(ctx, "/assets/props/fx-upgrade-burst.webp", frame, 128, x - 40, y - 72, 80, 80);
}

// Every property lot, including unowned deed signs
export function propertyLots(state: GameState): Array<{ nodeId: string; owner: number | null; level: number; y: number }> {
  return state.properties.map((prop) => ({
    nodeId: prop.nodeId,
    owner: prop.owner,
    level: prop.level,
    y: plotAnchorWorld(prop.nodeId).y,
  }));
}

// Short name used by the upgrade sheet for the offered level
export function buildingLevelName(level: number): string {
  const names = ["地契", "茅屋", "瓦房", "酒楼", "宝塔庄园"];
  return names[Math.max(0, Math.min(4, level))] ?? "地契";
}

// Node lookup kept local so the board can caption a destination tile
export function tileCaption(nodeId: string): string {
  return nodeById(nodeId).name;
}
