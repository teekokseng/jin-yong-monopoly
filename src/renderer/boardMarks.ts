import { smoothRoute } from "../data/boardMotion.ts";
import { v4ViaPoints } from "../data/boardGraph.ts";
import { MAP_V2, nodeById, type NodeKind } from "../data/mapV2.ts";
import type { GameState } from "../engine/types.ts";
import { nodeWorld, plotAnchorWorld, roofColor } from "../world/tilemap.ts";
import { peekImage } from "./assetLoader.ts";
import { buildingAnchorY, buildingDrawWidth, playerBuildingUrl, visualBuildingLevel } from "./buildingManifest.ts";
import { wuxiaFont } from "./wuxiaFont.ts";
import { mapPx, TILE_SPAN } from "../ui/layoutMode.ts";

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
  jail: "牢",
  crossroads: "岔",
};

const FLAG_CACHE = new Map<string, HTMLCanvasElement>();

const ROAD_CACHE = new Map<string, Path2D>();

// Curved centre line through every pair of neighbouring stops, built once per board
function roadPath(): Path2D {
  const key = MAP_V2.length + ":" + (MAP_V2[0]?.id ?? "");
  const cached = ROAD_CACHE.get(key);
  if (cached) return cached;
  const path = new Path2D();
  const drawn = new Set<string>();
  for (const node of MAP_V2) {
    for (const nextId of node.neighbors) {
      const edge = node.id < nextId ? node.id + ">" + nextId : nextId + ">" + node.id;
      if (drawn.has(edge)) continue;
      drawn.add(edge);
      const route = smoothRoute([nodeWorld(node.id), ...v4ViaPoints(node.id, nextId), nodeWorld(nextId)]);
      route.forEach((point, i) => (i === 0 ? path.moveTo(point.x, point.y) : path.lineTo(point.x, point.y)));
    }
  }
  ROAD_CACHE.set(key, path);
  return path;
}

// Thin gold thread along the road the heroes run, over the painted paving
export function drawPathRoads(ctx: CanvasRenderingContext2D): void {
  const path = roadPath();
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = "rgba(92, 52, 22, 0.3)";
  ctx.lineWidth = mapPx(5);
  ctx.stroke(path);
  ctx.strokeStyle = "rgba(255, 226, 138, 0.6)";
  ctx.lineWidth = mapPx(2);
  ctx.stroke(path);
  ctx.restore();
}

// Prominent numbered plate on every stepping stone, with an owner ring when claimed
export function drawTilePlates(ctx: CanvasRenderingContext2D, state: GameState, activeId: string | null, time: number, dips?: Map<string, number>): void {
  const plate = peekImage("/assets/props/tile-plate.webp");
  const activePlate = peekImage("/assets/props/tile-plate-active.webp");
  for (const node of MAP_V2) {
    const pos = nodeWorld(node.id);
    const prop = state.properties.find((entry) => entry.nodeId === node.id);
    const owner = prop?.owner ?? null;
    const active = node.id === activeId;
    const img = active ? activePlate ?? plate : plate;
    const w = mapPx(active ? 52 : 44);
    const h = mapPx(active ? 36 : 30);
    ctx.save();
    // A stepped-on stone sinks, rebounds, and settles
    const dip = dips?.get(node.id);
    if (dip !== undefined) ctx.translate(0, mapPx(4.5) * Math.exp(-dip * 6) * Math.cos(dip * 20));
    if (img) ctx.drawImage(img, pos.x - w / 2, pos.y - h / 2 + mapPx(2), w, h);
    else {
      ctx.fillStyle = "#F6E2B3";
      ctx.strokeStyle = "#2B1E17";
      ctx.lineWidth = mapPx(2);
      ctx.beginPath();
      ctx.ellipse(pos.x, pos.y + mapPx(1), w / 2, h / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    if (owner !== null) {
      ctx.strokeStyle = roofColor(owner);
      ctx.lineWidth = mapPx(3);
      ctx.beginPath();
      ctx.ellipse(pos.x, pos.y + mapPx(2), w / 2 + mapPx(3), h / 2 + mapPx(2), 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.font = wuxiaFont(mapPx(14));
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = mapPx(3);
    ctx.strokeStyle = "#2B1E17";
    ctx.fillStyle = "#FFF8D6";
    const mark = node.type === "property" ? String(MAP_V2.indexOf(node) + 1) : TYPE_ICON[node.type];
    ctx.strokeText(mark, pos.x, pos.y + mapPx(1));
    ctx.fillText(mark, pos.x, pos.y + mapPx(1));
    ctx.restore();
  }
  if (activeId) drawLandingMarker(ctx, activeId, time);
}

// Bounce the landing marker over the tile the hero just reached
function drawLandingMarker(ctx: CanvasRenderingContext2D, nodeId: string, time: number): void {
  const pos = nodeWorld(nodeId);
  const marker = peekImage("/assets/props/landing-marker.webp");
  const bob = mapPx(5) * Math.sin(time * 7);
  ctx.save();
  if (marker) ctx.drawImage(marker, pos.x - mapPx(16), pos.y - mapPx(52) + bob, mapPx(32), mapPx(42));
  else {
    ctx.fillStyle = "#F2B830";
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y - mapPx(28) + bob);
    ctx.lineTo(pos.x - mapPx(10), pos.y - mapPx(46) + bob);
    ctx.lineTo(pos.x + mapPx(10), pos.y - mapPx(46) + bob);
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
  ctx.lineWidth = mapPx(3.4);
  ctx.beginPath();
  ctx.ellipse(current.x, current.y + mapPx(1), mapPx(26), mapPx(16), 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  if (!destId || destId === currentId) return;
  const dest = nodeWorld(destId);
  ctx.save();
  ctx.strokeStyle = "#FFF4C2";
  ctx.fillStyle = "rgba(255, 213, 79, 0.28)";
  ctx.lineWidth = mapPx(3);
  ctx.beginPath();
  ctx.ellipse(dest.x, dest.y + mapPx(1), mapPx(28), mapPx(17), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.font = wuxiaFont(mapPx(14));
  ctx.textAlign = "center";
  ctx.lineJoin = "round";
  ctx.lineWidth = mapPx(4);
  ctx.strokeStyle = "#2B1E17";
  ctx.fillStyle = "#FFF4C2";
  ctx.strokeText("终点", dest.x, dest.y - mapPx(60));
  ctx.fillText("终点", dest.x, dest.y - mapPx(60));
  ctx.restore();
}

// Gold ring on the landing tile after the camera has settled
export function drawLandingGoldRing(ctx: CanvasRenderingContext2D, nodeId: string, time: number): void {
  const pos = nodeWorld(nodeId);
  const pulse = 0.55 + 0.35 * Math.sin(time * 5);
  ctx.save();
  ctx.strokeStyle = "#F2B830";
  ctx.globalAlpha = pulse;
  ctx.lineWidth = mapPx(4.2);
  ctx.beginPath();
  ctx.ellipse(pos.x, pos.y + mapPx(1), mapPx(30), mapPx(18), 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

// Fade a step-trail dot left on each hop
export function drawStepTrails(ctx: CanvasRenderingContext2D, trails: StepTrail[]): void {
  const img = peekImage("/assets/props/step-trail.webp");
  for (const trail of trails) {
    const alpha = Math.max(0, 1 - trail.age / 0.4);
    ctx.save();
    ctx.globalAlpha = alpha;
    if (img) ctx.drawImage(img, trail.x - mapPx(12), trail.y - mapPx(10), mapPx(24), mapPx(22));
    else {
      ctx.fillStyle = "#F2C14E";
      ctx.beginPath();
      ctx.ellipse(trail.x, trail.y + mapPx(2), mapPx(8), mapPx(5), 0, 0, Math.PI * 2);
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
  const size = TILE_SPAN * 0.35;
  if (tinted) ctx.drawImage(tinted, width * 0.32, -width * 0.86, size, size);
}

// Building width in board units, capped when the next plot sits closer than 1.5u
export function lotDrawWidth(nodeId: string, level: number): number {
  const visual = visualBuildingLevel(level);
  let width = mapPx(buildingDrawWidth(level));
  if (visual >= 3) {
    const here = plotAnchorWorld(nodeId);
    let nearest = Infinity;
    for (const node of MAP_V2) {
      if (node.id === nodeId || node.type !== "property") continue;
      const other = plotAnchorWorld(node.id);
      nearest = Math.min(nearest, Math.hypot(other.x - here.x, other.y - here.y));
    }
    if (nearest < TILE_SPAN * 1.5) width = Math.min(width, TILE_SPAN * 1.8);
  }
  return width;
}

// Push a plot away from the path until its ground patch clears every tile plate by 0.15u
export function clearedPlotAnchor(nodeId: string, level: number): { x: number; y: number } {
  const tile = nodeWorld(nodeId);
  const anchor = plotAnchorWorld(nodeId);
  const width = lotDrawWidth(nodeId, level);
  const half = width * 0.38;
  const plate = TILE_SPAN * 0.4;
  const clear = TILE_SPAN * 0.15;
  let x = anchor.x;
  let y = anchor.y;
  const awayX = anchor.x - tile.x;
  const awayY = anchor.y - tile.y;
  const away = Math.hypot(awayX, awayY);
  const dirX = away > 1 ? awayX / away : 0;
  const dirY = away > 1 ? awayY / away : -1;
  for (let pass = 0; pass < 8; pass++) {
    let moved = false;
    for (const node of MAP_V2) {
      const plateAt = nodeWorld(node.id);
      const dist = Math.hypot(x - plateAt.x, y - plateAt.y);
      const need = plate + clear + half;
      if (dist >= need) continue;
      const push = need - dist;
      x += dirX * push;
      y += dirY * push;
      moved = true;
    }
    if (!moved) break;
  }
  return { x, y };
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
  const showing = fx && fx.kind === "upgrade" && fx.age < 4 / 14 ? fx.fromLevel : level;
  const anchor = clearedPlotAnchor(nodeId, showing);
  const visual = visualBuildingLevel(showing);
  const width = lotDrawWidth(nodeId, showing);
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
    drawSheetFrame(ctx, "/assets/props/fx-deed-stamp.webp", frame, 128, x - mapPx(32), y - mapPx(72), mapPx(64), mapPx(64));
  }
  if (age >= 0.6 && age < 0.6 + 8 / 12) {
    const frame = Math.min(7, Math.floor((age - 0.6) * 12));
    drawSheetFrame(ctx, "/assets/props/fx-build-dust.webp", frame, 128, x - mapPx(40), y - mapPx(48), mapPx(80), mapPx(80));
  }
}

// Upgrade burst that swaps the building at frame 4
function drawUpgradeFx(ctx: CanvasRenderingContext2D, x: number, y: number, age: number): void {
  if (age > 8 / 14) return;
  const frame = Math.min(7, Math.floor(age * 14));
  drawSheetFrame(ctx, "/assets/props/fx-upgrade-burst.webp", frame, 128, x - mapPx(40), y - mapPx(72), mapPx(80), mapPx(80));
}

// Every property lot, including unowned deed signs
export function propertyLots(state: GameState): Array<{ nodeId: string; owner: number | null; level: number; y: number }> {
  return state.properties.map((prop) => ({
    nodeId: prop.nodeId,
    owner: prop.owner,
    level: prop.level,
    y: clearedPlotAnchor(prop.nodeId, prop.level).y,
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
