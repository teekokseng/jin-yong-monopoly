import { heroById } from "../data/characters.ts";
import { BUILDING_NAMES, MAP_V2, nodeById } from "../data/mapV2.ts";
import type { GameEvent, GameState, HeroId } from "../engine/types.ts";
import {
  dustStripUrl,
  forkArrowUrl,
  getBuilding,
  getGuojingSheet,
  getImage,
  getItemIcon,
  getSaodiseng,
  getStandee,
  getWorldMap,
  hasBakedLandmark,
  plotAnchorWorld,
  tileMarkerUrl,
  yuanbaoStripUrl,
} from "./assetLoader.ts";
import {
  AnimationAssets,
  CharacterAnimator,
  YuanbaoShowerSystem,
  type HeroId as AnimHeroId,
} from "./animation-runtime-v2.ts";
import { clampDt, makeMotion, speedMult, type SpriteMotionState } from "./motionRig.ts";

export const WORLD_W = 1600;
export const WORLD_H = 900;

export interface CameraState {
  x: number;
  y: number;
  zoom: number;
  overview: boolean;
  dragX: number;
  dragY: number;
}

export interface BoardFx {
  pops: Array<{ x: number; y: number; text: string; color: string; age: number }>;
  coins: Array<{ x: number; y: number; vx: number; vy: number; age: number; tx: number; ty: number; spin: number }>;
  dust: Array<{ x: number; y: number; age: number }>;
  shake: number;
}

interface ActorDraw {
  id: string;
  heroId: HeroId | "saodiseng";
  rig: SpriteMotionState;
  animator: CharacterAnimator;
  nodeId: string;
  faceDx: number;
}

type GuojingPose = "idle" | "happy" | "shocked" | "dizzy";

// Map a node type onto its painted road marker
function markerKind(type: string, nodeId: string): string {
  if (nodeId === "M3" || nodeId === "M7" || nodeId === "M11" || nodeId === "M14" || nodeId === "M18") return "fork";
  if (type === "shop") return "shop";
  if (type === "bank") return "bank";
  if (type === "shrine") return "shrine";
  if (type === "trap" || type === "unlucky") return "trap";
  if (type === "minigame") return "minigame";
  if (type === "heaven_gate" || type === "heaven") return "heaven";
  return "property";
}

// Transparent foot padding inside each 512px building sprite
function buildingFootPad(level: number): number {
  if (level <= 1) return 63 / 512;
  if (level === 2) return 97 / 512;
  if (level === 3) return 27 / 512;
  if (level === 4) return 45 / 512;
  return 27 / 512;
}

// Convert normalized node coords onto the 1600×900 painting
export function nodeWorld(nodeId: string): { x: number; y: number } {
  const node = nodeById(nodeId);
  return { x: (node.x / 100) * WORLD_W, y: (node.y / 100) * WORLD_H };
}

// Fresh camera looking at 襄阳城门
export function makeCamera(): CameraState {
  const start = nodeWorld("M0");
  return { x: start.x, y: start.y, zoom: 1.35, overview: false, dragX: 0, dragY: 0 };
}

// Empty juice buffers
export function makeFx(): BoardFx {
  return { pops: [], coins: [], dust: [], shake: 0 };
}

// Living board renderer with hop queues and camera follow
export class WorldBoard {
  camera = makeCamera();
  fx = makeFx();
  actors = new Map<string, ActorDraw>();
  monk: ActorDraw;
  time = 0;
  speed: 1 | 2 = 1;
  forkHover: string | null = null;
  assets = new AnimationAssets("/assets/");
  coins = new YuanbaoShowerSystem(this.assets);
  guojingPose: GuojingPose = "idle";
  guojingPoseMs = 0;
  guojingBubble = "";

  constructor() {
    const monkPos = nodeWorld("M18");
    this.monk = this.makeActor("monk", "saodiseng", monkPos.x, monkPos.y, "M18");
    void this.assets.loadAll().catch(() => undefined);
  }

  // Build a foot-anchored animator bound to the shared sprite sheets
  makeActor(id: string, heroId: HeroId | "saodiseng", x: number, y: number, nodeId: string): ActorDraw {
    const animator = new CharacterAnimator({
      heroId: heroId as AnimHeroId,
      x,
      y,
      heroHeight: heroId === "saodiseng" ? 54 : 72,
      assets: this.assets,
      seed: id.length * 97 + nodeId.length,
    });
    return { id, heroId, rig: makeMotion(x, y), animator, nodeId, faceDx: -1 };
  }

  // Copy animator pose onto the camera-facing rig
  syncRig(actor: ActorDraw): void {
    const pose = actor.animator.state;
    actor.rig.x = pose.x;
    actor.rig.y = pose.y;
    actor.rig.jumpZ = pose.jumpZ;
    actor.rig.scaleX = pose.scaleX;
    actor.rig.scaleY = pose.scaleY;
    actor.rig.rotation = pose.rotation;
    actor.rig.facing = pose.facing;
    actor.rig.flipScaleX = pose.flipScaleX;
    actor.rig.shadowScale = pose.shadowScale;
    actor.rig.alpha = pose.alpha;
  }

  // Snap or hop actors to the latest engine state
  sync(state: GameState, events: GameEvent[]): void {
    for (const player of state.players) {
      const key = String(player.id);
      const dest = nodeWorld(player.nodeId);
      let actor = this.actors.get(key);
      if (!actor) {
        actor = this.makeActor(key, player.heroId, dest.x, dest.y, player.nodeId);
        this.actors.set(key, actor);
      }
      actor.heroId = player.heroId;
      actor.animator.flyCloud = player.flyTurns > 0;
      actor.animator.cloneSplit = player.cloneTurns > 0;
      const hops = events.filter((event) => event.type === "TILE_HOP" && event.playerId === player.id);
      if (hops.length > 0) {
        let fromId = actor.nodeId;
        let prevId: string | null = null;
        for (let i = 0; i < hops.length; i++) {
          const toId = hops[i]!.nodeId ?? player.nodeId;
          const nextId = hops[i + 1]?.nodeId;
          actor.animator.hopTo(nodeWorld(fromId), nodeWorld(toId), {
            prev: prevId ? nodeWorld(prevId) : undefined,
            next: nextId ? nodeWorld(nextId) : undefined,
            stepsRemaining: hops.length - i,
            forkArrival: i === hops.length - 1 && state.phase === "AWAITING_DIRECTION",
          });
          prevId = fromId;
          fromId = toId;
          const hopDx = nodeWorld(toId).x - nodeWorld(prevId).x;
          if (Math.abs(hopDx) > 1.5) actor.faceDx = hopDx;
        }
      } else if (events.some((event) => event.type === "WARP_TRAP" && event.playerId === player.id)) {
        actor.animator.warpTrap(dest);
      } else if (events.some((event) => event.type === "WARP_HEAVEN" && event.playerId === player.id)) {
        actor.animator.warpHeaven(dest);
      } else if (actor.nodeId !== player.nodeId) {
        actor.animator.teleport(dest);
      }
      actor.nodeId = player.nodeId;
      const mates = state.players.filter((other) => other.alive && other.nodeId === player.nodeId && other.zone === player.zone);
      actor.animator.setCrowd(mates.length, Math.max(0, mates.findIndex((other) => other.id === player.id)));
      this.syncRig(actor);
    }
    if (this.monk.nodeId !== state.saodisengNode) {
      this.monk.animator.hopTo(nodeWorld(this.monk.nodeId), nodeWorld(state.saodisengNode), { stepsRemaining: 1 });
      this.monk.nodeId = state.saodisengNode;
    }
    if (state.phase === "AWAITING_DIRECTION" && state.pending?.kind === "direction") {
      const actor = this.actors.get(String(state.currentPlayer));
      actor?.animator.beginForkWait(state.pending.choices.map((id) => nodeWorld(id)));
    } else {
      for (const actor of this.actors.values()) {
        if (actor.animator.isWaitingAtFork) actor.animator.confirmFork();
      }
    }
    this.ingestEvents(state, events);
  }

  // Turn engine events into pops, coins, and warps
  ingestEvents(state: GameState, events: GameEvent[]): void {
    for (const event of events) {
      const player = event.playerId !== undefined ? state.players[event.playerId] : undefined;
      const pos = player ? nodeWorld(player.nodeId) : event.nodeId ? nodeWorld(event.nodeId) : { x: this.camera.x, y: this.camera.y };
      if (event.amount && (event.type === "SILVER_TRANSFER" || event.type === "pay_toll" || event.type === "collect_gold" || event.type === "pass_start" || event.type === "wine" || event.type === "heaven_reward" || event.type === "valley_fine")) {
        const gain = event.amount > 0;
        this.fx.pops.push({ x: pos.x, y: pos.y - 36, text: (gain ? "+" : "") + event.amount + "两", color: gain ? "#ffd166" : "#ff595e", age: 0 });
        if (gain) this.spawnCoins(pos.x, pos.y, event.amount, player?.id ?? 0, (gain ? "+" : "") + event.amount + "两");
      }
      if (event.type === "wine") {
        this.fx.pops.push({ x: pos.x, y: pos.y - 48, text: "-20两 🍶", color: "#ff595e", age: 0 });
      }
      if (event.type === "WARP_TRAP") this.fx.shake = 0.14;
      if (event.type === "TILE_HOP") this.fx.dust.push({ x: pos.x, y: pos.y, age: 0 });
      this.noteGuojingReaction(state, event);
    }
  }

  // Flash 郭靖's comic pose for the review slice and live events
  flashGuojingReaction(pose: GuojingPose, durationMs = 1500): void {
    this.guojingPose = pose;
    this.guojingPoseMs = durationMs;
    this.guojingBubble = pose === "happy" ? "痛快！" : pose === "shocked" ? "不好！" : pose === "dizzy" ? "晕乎乎…" : "";
  }

  // Map a gameplay beat onto 郭靖's happy, shocked, or dizzy cell
  noteGuojingReaction(state: GameState, event: GameEvent): void {
    const guojing = state.players.find((seat) => seat.heroId === "guojing");
    if (!guojing) return;
    const mine = event.playerId === undefined || event.playerId === guojing.id;
    if (!mine && event.type !== "chest_good" && event.type !== "minigame_win") return;
    if (event.type === "buy_land" || event.type === "upgrade_build" || event.type === "collect_gold" || event.type === "pass_start" || event.type === "heaven_reward" || event.type === "chest_good" || event.type === "heaven_enter" || (event.type === "SILVER_TRANSFER" && (event.amount ?? 0) > 0 && event.playerId === guojing.id)) {
      this.flashGuojingReaction("happy");
    }
    if (event.type === "pay_toll" || event.type === "WARP_TRAP" || event.type === "valley_fine" || event.type === "wine" || event.type === "chest_curse" || event.type === "bomb_boom" || event.type === "debuff_trigger" || (event.type === "SILVER_TRANSFER" && (event.amount ?? 0) < 0 && event.playerId === guojing.id)) {
      this.flashGuojingReaction("shocked");
    }
    if (event.type === "ROADBLOCK_BONK" || event.type === "sleep_skip" || event.type === "bomb_pass" || guojing.sleepTurns > 0) {
      this.flashGuojingReaction("dizzy");
    }
  }

  // Fountain of yuanbao that later magnets toward a corner plaque
  spawnCoins(x: number, y: number, amount: number, playerId: number, label?: string): void {
    const corners = [
      { x: 80, y: 80 },
      { x: WORLD_W - 80, y: 80 },
      { x: 80, y: WORLD_H - 80 },
      { x: WORLD_W - 80, y: WORLD_H - 80 },
    ];
    const target = corners[playerId] ?? corners[0]!;
    this.coins.spawn({ x, y }, target, amount, label);
  }

  // Advance motion, camera, and juice by one frame
  tick(state: GameState, dtRaw: number, viewW: number, viewH: number): void {
    const raw = clampDt(dtRaw);
    const dt = raw * speedMult(this.speed);
    const dtMs = raw * 1000;
    const mult = speedMult(this.speed);
    this.time += dt;
    for (const player of state.players) {
      const actor = this.actors.get(String(player.id));
      if (!actor) continue;
      actor.animator.update(dtMs, mult);
      this.syncRig(actor);
    }
    this.monk.animator.update(dtMs, mult);
    this.syncRig(this.monk);
    this.coins.update(dtMs, mult);
    if (this.guojingPoseMs > 0) {
      this.guojingPoseMs = Math.max(0, this.guojingPoseMs - dtMs * mult);
      if (this.guojingPoseMs === 0) {
        this.guojingPose = "idle";
        this.guojingBubble = "";
      }
    }
    this.tickFx(dt);
    this.tickCamera(state, dt, viewW, viewH);
  }

  // Age pops, coins, dust, and screen shake
  tickFx(dt: number): void {
    for (const pop of this.fx.pops) pop.age += dt;
    this.fx.pops = this.fx.pops.filter((pop) => pop.age < 0.82);
    for (const coin of this.fx.coins) {
      coin.age += dt;
      coin.spin += dt * 16;
      if (coin.age < 0.38) {
        coin.vy += 760 * dt;
        coin.x += coin.vx * dt;
        coin.y += coin.vy * dt;
      } else if (coin.age < 0.54) {
        coin.vy *= -0.42;
        coin.x += coin.vx * dt * 0.3;
        coin.y += coin.vy * dt;
      } else {
        const u = Math.min(1, (coin.age - 0.54) / 0.36);
        const e = u * u * u;
        coin.x += (coin.tx - coin.x) * e;
        coin.y += (coin.ty - coin.y) * e;
      }
    }
    this.fx.coins = this.fx.coins.filter((coin) => coin.age < 0.92);
    for (const puff of this.fx.dust) puff.age += dt;
    this.fx.dust = this.fx.dust.filter((puff) => puff.age < 0.28);
    if (this.fx.shake > 0) this.fx.shake = Math.max(0, this.fx.shake - dt);
  }

  // Spring-follow the active hero unless overview or drag is active
  tickCamera(state: GameState, dt: number, viewW: number, viewH: number): void {
    if (this.camera.overview) {
      this.camera.x += (WORLD_W / 2 - this.camera.x) * Math.min(1, dt * 6);
      this.camera.y += (WORLD_H / 2 - this.camera.y) * Math.min(1, dt * 6);
      this.camera.zoom += (Math.max(viewW / WORLD_W, viewH / WORLD_H) - this.camera.zoom) * Math.min(1, dt * 6);
      this.clampCamera(viewW, viewH);
      return;
    }
    const actor = this.actors.get(String(state.currentPlayer));
    const tx = (actor?.rig.x ?? WORLD_W / 2) + this.camera.dragX;
    const ty = (actor?.rig.y ?? WORLD_H / 2) + this.camera.dragY;
    this.camera.x += (tx - this.camera.x) * Math.min(1, dt * 5);
    this.camera.y += (ty - this.camera.y) * Math.min(1, dt * 5);
    this.camera.zoom += (1.45 - this.camera.zoom) * Math.min(1, dt * 4);
    this.clampCamera(viewW, viewH);
  }

  // Keep the painted map covering the viewport with no dark void outside its edges
  clampCamera(viewW: number, viewH: number): void {
    const fill = Math.max(viewW / WORLD_W, viewH / WORLD_H);
    if (this.camera.zoom < fill) this.camera.zoom = fill;
    const halfW = viewW / (2 * this.camera.zoom);
    const halfH = viewH / (2 * this.camera.zoom);
    if (halfW * 2 >= WORLD_W) this.camera.x = WORLD_W / 2;
    else this.camera.x = Math.min(WORLD_W - halfW, Math.max(halfW, this.camera.x));
    if (halfH * 2 >= WORLD_H) this.camera.y = WORLD_H / 2;
    else this.camera.y = Math.min(WORLD_H - halfH, Math.max(halfH, this.camera.y));
  }

  // Draw the painted town, roads, buildings, and bouncing heroes
  draw(ctx: CanvasRenderingContext2D, state: GameState, viewW: number, viewH: number): void {
    ctx.clearRect(0, 0, viewW, viewH);
    ctx.save();
    const shakeX = this.fx.shake > 0 ? (Math.random() - 0.5) * 8 : 0;
    const shakeY = this.fx.shake > 0 ? (Math.random() - 0.5) * 8 : 0;
    ctx.translate(viewW / 2 + shakeX, viewH / 2 + shakeY);
    ctx.scale(this.camera.zoom, this.camera.zoom);
    ctx.translate(-this.camera.x, -this.camera.y);

    const map = getWorldMap();
    if (map) ctx.drawImage(map, 0, 0, WORLD_W, WORLD_H);
    else {
      ctx.fillStyle = "#d9c48a";
      ctx.fillRect(0, 0, WORLD_W, WORLD_H);
    }

    this.drawNodes(ctx, state);
    this.drawRoadItems(ctx, state);
    this.drawForkArrows(ctx, state);
    this.drawActor(ctx, this.monk, state, true);
    const drawOrder = state.players.filter((player) => player.alive).slice().sort((a, b) => Number(a.id === state.currentPlayer) - Number(b.id === state.currentPlayer));
    for (const player of drawOrder) {
      const actor = this.actors.get(String(player.id));
      if (actor) this.drawActor(ctx, actor, state, false);
      if (player.cloneTurns > 0 && actor) this.drawClone(ctx, actor);
    }
    this.drawGuojingBubble(ctx, state);
    this.drawFx(ctx);
    ctx.restore();
  }

  // Painted road ribbons between neighboring nodes
  drawRoads(ctx: CanvasRenderingContext2D): void {
    ctx.lineCap = "round";
    for (const node of MAP_V2) {
      const a = nodeWorld(node.id);
      for (const next of node.neighbors) {
        if (next < node.id && node.zone === "main") continue;
        const b = nodeWorld(next);
        ctx.strokeStyle = node.zone === "unlucky" ? "rgba(90,40,90,0.55)" : node.zone === "heaven" ? "rgba(242,184,48,0.55)" : "rgba(120,78,36,0.38)";
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }
  }

  // Node plaques, owner flags, and 2D buildings
  drawNodes(ctx: CanvasRenderingContext2D, state: GameState): void {
    for (const node of MAP_V2) {
      const pos = nodeWorld(node.id);
      const prop = state.properties.find((entry) => entry.nodeId === node.id);
      if (!hasBakedLandmark(node.id)) {
        const marker = getImage(tileMarkerUrl(markerKind(node.type, node.id)));
        if (marker) ctx.drawImage(marker, pos.x - 16, pos.y - 16, 32, 32);
      }
      if (prop && prop.owner !== null && prop.level > 0) {
        this.drawPlotBuilding(ctx, node.id, prop.level);
        this.drawOwnerBanner(ctx, node.id, state, prop.owner);
      }
      ctx.fillStyle = "#2b1e17";
      ctx.font = "bold 11px serif";
      ctx.textAlign = "center";
      ctx.strokeStyle = "#f7eed8";
      ctx.lineWidth = 3;
      ctx.strokeText(node.name, pos.x, pos.y + 28);
      ctx.fillText(node.name, pos.x, pos.y + 28);
      if (prop) {
        ctx.font = "10px serif";
        ctx.fillText(BUILDING_NAMES[prop.owner === null ? 0 : prop.level] ?? "", pos.x, pos.y + 40);
      }
    }
    if (state.roadblockNode) {
      const pos = nodeWorld(state.roadblockNode);
      const block = getImage("/assets/board/pickup-roadblock.webp");
      if (block) ctx.drawImage(block, pos.x - 18, pos.y - 28, 36, 36);
    }
  }

  // Bottom-center a building sprite on the node's stone plot pad
  drawPlotBuilding(ctx: CanvasRenderingContext2D, nodeId: string, level: number): void {
    const anchor = plotAnchorWorld(nodeId);
    const sprite = getBuilding(level);
    if (!anchor || !sprite) return;
    const size = 88;
    const footPad = buildingFootPad(level) * size;
    ctx.drawImage(sprite, anchor.x - size / 2, anchor.y - size + footPad, size, size);
  }

  // Hero-colored banner beside an owned plot
  drawOwnerBanner(ctx: CanvasRenderingContext2D, nodeId: string, state: GameState, ownerId: number): void {
    const anchor = plotAnchorWorld(nodeId);
    const owner = state.players[ownerId];
    if (!anchor || !owner) return;
    const color = heroById(owner.heroId).color;
    ctx.save();
    ctx.fillStyle = color;
    ctx.strokeStyle = "#2b1e17";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(anchor.x + 28, anchor.y - 46);
    ctx.lineTo(anchor.x + 28, anchor.y - 18);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(anchor.x + 28, anchor.y - 46);
    ctx.lineTo(anchor.x + 46, anchor.y - 40);
    ctx.lineTo(anchor.x + 28, anchor.y - 34);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Bobbing road 秘籍 and silver pouches
  drawRoadItems(ctx: CanvasRenderingContext2D, state: GameState): void {
    for (const drop of state.roadItems) {
      const pos = nodeWorld(drop.nodeId);
      const bob = Math.sin(this.time * 4 + pos.x) * 4;
      const pickup = getImage("/assets/board/pickup-scroll.webp") ?? getItemIcon(drop.itemId);
      ctx.save();
      ctx.shadowColor = "#f2b830";
      ctx.shadowBlur = 12;
      if (pickup) ctx.drawImage(pickup, pos.x - 16, pos.y - 46 + bob, 32, 32);
      ctx.restore();
    }
    for (const pouch of state.pouches) {
      const pos = nodeWorld(pouch.nodeId);
      const pouchImg = getImage("/assets/board/pickup-silver-pouch.webp");
      if (pouchImg) ctx.drawImage(pouchImg, pos.x + 4, pos.y - 34, 28, 28);
    }
  }

  // Glowing wooden arrows at a waiting fork
  drawForkArrows(ctx: CanvasRenderingContext2D, state: GameState): void {
    if (state.phase !== "AWAITING_DIRECTION" || state.pending?.kind !== "direction") return;
    const from = nodeWorld(state.players[state.currentPlayer]!.nodeId);
    for (const next of state.pending.choices) {
      const to = nodeWorld(next);
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const len = Math.hypot(dx, dy) || 1;
      const pulse = 1 + 0.1 * Math.sin(this.time * 7);
      const bob = 6 * Math.sin(this.time * 7);
      const x = from.x + (dx / len) * 44 + (dx / len) * bob;
      const y = from.y + (dy / len) * 44 + (dy / len) * bob;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.atan2(dy, dx));
      ctx.scale(pulse, pulse);
      const arrow = getImage(forkArrowUrl(this.forkHover === next));
      if (arrow) ctx.drawImage(arrow, -22, -22, 44, 44);
      ctx.restore();
    }
  }

  // Draw one foot-anchored standee with shadow and status overlays
  drawActor(ctx: CanvasRenderingContext2D, actor: ActorDraw, state: GameState, monk: boolean): void {
    const useSheet = !monk && actor.heroId === "guojing" && getGuojingSheet();
    const img = monk ? getSaodiseng() : useSheet ? null : getStandee(actor.heroId as HeroId);
    actor.animator.draw(ctx, img ?? undefined);
    if (useSheet) this.drawGuojingSheet(ctx, actor, state);
    const rig = actor.rig;
    if (monk) {
      ctx.strokeStyle = "rgba(242,184,48,0.55)";
      ctx.beginPath();
      ctx.arc(rig.x, rig.y - 46, 16 + 2 * Math.sin(this.time * 3), 0, Math.PI * 2);
      ctx.stroke();
      return;
    }
    const player = state.players[Number(actor.id)];
    if (!player) return;
    this.drawStatus(ctx, player, rig);
  }

  // Draw 郭靖 from the 4×2 spritesheet with left-facing walk cells
  drawGuojingSheet(ctx: CanvasRenderingContext2D, actor: ActorDraw, state: GameState): void {
    const sheet = getGuojingSheet();
    if (!sheet) return;
    const player = state.players[Number(actor.id)];
    const walking = actor.animator.busy;
    const row = walking ? 0 : 1;
    let col = 0;
    if (walking) col = Math.floor(this.time * 9) % 4;
    else if (this.guojingPose === "happy") col = 1;
    else if (this.guojingPose === "shocked") col = 2;
    else if (this.guojingPose === "dizzy" || (player && player.sleepTurns > 0) || actor.animator.isDizzy) col = 3;
    const size = 78;
    const flip = actor.faceDx > 0 ? -1 : 1;
    const rig = actor.rig;
    ctx.save();
    ctx.translate(rig.x + actor.animator.crowd.x, rig.y + actor.animator.crowd.y - rig.jumpZ);
    ctx.rotate(rig.rotation);
    ctx.scale(rig.scaleX * flip, rig.scaleY);
    ctx.globalAlpha = rig.alpha;
    ctx.drawImage(sheet, col * 256, row * 256, 256, 256, -size * 0.5, -size * 0.96, size, size);
    ctx.restore();
  }

  // Speech bubble above 郭靖 while a reaction pose is showing
  drawGuojingBubble(ctx: CanvasRenderingContext2D, state: GameState): void {
    if (!this.guojingBubble) return;
    const hero = state.players.find((seat) => seat.heroId === "guojing" && seat.alive);
    const actor = hero ? this.actors.get(String(hero.id)) : undefined;
    if (!actor) return;
    const x = actor.rig.x + actor.animator.crowd.x;
    const y = actor.rig.y + actor.animator.crowd.y - actor.rig.jumpZ - 92;
    ctx.save();
    ctx.font = "bold 14px serif";
    ctx.textAlign = "center";
    const w = Math.max(54, ctx.measureText(this.guojingBubble).width + 16);
    ctx.fillStyle = "#fff8ea";
    ctx.strokeStyle = "#7a4a22";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - 18, w, 24, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#2b1e17";
    ctx.fillText(this.guojingBubble, x, y);
    ctx.restore();
  }

  // Translucent 左右互搏 twin trailing the hero
  drawClone(ctx: CanvasRenderingContext2D, actor: ActorDraw): void {
    ctx.save();
    ctx.globalAlpha = 0.62;
    ctx.shadowColor = "#f2b830";
    ctx.shadowBlur = 10;
    const img = getStandee(actor.heroId as HeroId);
    if (img) ctx.drawImage(img, actor.rig.x + 14 - 18, actor.rig.y - 6 - 66, 36, 66);
    ctx.restore();
  }

  // Comic status badges above a hero
  drawStatus(ctx: CanvasRenderingContext2D, player: GameState["players"][number], rig: SpriteMotionState): void {
    const x = rig.x;
    const y = rig.y - rig.jumpZ - 82;
    if (player.sleepTurns > 0) {
      for (let i = 0; i < 3; i++) {
        const a = this.time * 4.5 + i * 2.1;
        ctx.fillStyle = "#f2b830";
        ctx.fillText("★", x + Math.cos(a) * 22, y + Math.sin(a) * 7);
      }
    }
    if (player.bombTurns > 0) {
      ctx.fillStyle = "#1a120c";
      ctx.beginPath();
      ctx.arc(x + 18, y, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.font = "bold 11px sans-serif";
      ctx.fillText(String(player.bombTurns), x + 18, y + 4);
    }
    if (player.reverseTurns > 0) {
      ctx.save();
      ctx.translate(x, rig.y);
      ctx.rotate(this.time * 2);
      ctx.strokeStyle = "#7ec8f0";
      ctx.beginPath();
      ctx.arc(0, 0, 20, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Floating numbers, coin shower, and landing dust
  drawFx(ctx: CanvasRenderingContext2D): void {
    const dust = getImage(dustStripUrl());
    for (const puff of this.fx.dust) {
      if (dust) {
        const frame = Math.min(5, Math.floor(puff.age * 20));
        ctx.drawImage(dust, frame * 64, 0, 64, 64, puff.x - 24, puff.y - 28, 48, 48);
      }
    }
    this.coins.draw(ctx);
    const yuanbao = getImage(yuanbaoStripUrl());
    for (const coin of this.fx.coins) {
      ctx.save();
      ctx.translate(coin.x, coin.y);
      if (yuanbao) {
        const frame = Math.floor(coin.age * 16) % 8;
        ctx.drawImage(yuanbao, frame * 64, 0, 64, 64, -16, -16, 32, 32);
      }
      ctx.restore();
    }
    for (const pop of this.fx.pops) {
      const t = pop.age;
      const scale = t < 0.12 ? 0.5 + (t / 0.12) * 0.75 : 1;
      ctx.save();
      ctx.translate(pop.x, pop.y - Math.min(42, t * 70));
      ctx.scale(scale, scale);
      ctx.font = "bold 20px serif";
      ctx.textAlign = "center";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#2b1e17";
      ctx.strokeText(pop.text, 0, 0);
      ctx.fillStyle = pop.color;
      ctx.globalAlpha = t > 0.57 ? 1 - (t - 0.57) / 0.25 : 1;
      ctx.fillText(pop.text, 0, 0);
      ctx.restore();
    }
  }

  // Hit-test a fork arrow in world space
  hitArrow(state: GameState, worldX: number, worldY: number): string | null {
    if (state.phase !== "AWAITING_DIRECTION" || state.pending?.kind !== "direction") return null;
    const from = nodeWorld(state.players[state.currentPlayer]!.nodeId);
    for (const next of state.pending.choices) {
      const to = nodeWorld(next);
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const len = Math.hypot(dx, dy) || 1;
      const x = from.x + (dx / len) * 44;
      const y = from.y + (dy / len) * 44;
      if (Math.hypot(worldX - x, worldY - y) < 22) return next;
    }
    return null;
  }

  // Convert a canvas click into world coordinates
  screenToWorld(sx: number, sy: number, viewW: number, viewH: number): { x: number; y: number } {
    return {
      x: (sx - viewW / 2) / this.camera.zoom + this.camera.x,
      y: (sy - viewH / 2) / this.camera.zoom + this.camera.y,
    };
  }
}
