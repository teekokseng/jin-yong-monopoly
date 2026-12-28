import { MAP_V2, nodeById } from "../data/mapV2.ts";
import type { Expression, GameEvent, GameState, HeroId } from "../engine/types.ts";
import { soundEngine } from "../audio/soundEngine.ts";
import {
  GRID_COLS,
  GRID_ROWS,
  PALETTE,
  TILE_SIZE,
  WORLD_H,
  WORLD_W,
  cellFoot,
  hasTree,
  houseLots,
  houseUrl,
  landmarkUrl,
  nodeCell,
  nodeWorld,
  roofColor,
  tileGlyph,
  tileKind,
} from "../world/tilemap.ts";
import {
  dustStripUrl,
  forkArrowUrl,
  getImage,
  getItemIcon,
  getSaodiseng,
  getStandee,
  yuanbaoStripUrl,
} from "./assetLoader.ts";
import {
  AnimationAssets,
  CharacterAnimator,
  YuanbaoShowerSystem,
  type HeroId as AnimHeroId,
} from "./animation-runtime-v2.ts";
import { makeFollowCamera, tickFollowCamera, type FollowCamera } from "./camera.ts";
import { drawGuojingSprite, drawStandeeSprite, drawTileShadow, stackOffset } from "./heroSprite.ts";
import { clampDt, makeMotion, speedMult, type SpriteMotionState } from "./motionRig.ts";

export { WORLD_H, WORLD_W, nodeWorld };

export type CameraState = FollowCamera & { zoom: number };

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

// Fresh camera looking at 襄阳城门
export function makeCamera(): CameraState {
  const start = nodeWorld("M0");
  const camera = makeFollowCamera(start.x, start.y) as CameraState;
  camera.zoom = camera.scale;
  return camera;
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
  landPopup = "";
  landPopupMs = 0;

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
      heroHeight: heroId === "saodiseng" ? 64 : 88,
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
          const landAt = nodeWorld(toId);
          actor.animator.hopTo(nodeWorld(fromId), landAt, {
            prev: prevId ? nodeWorld(prevId) : undefined,
            next: nextId ? nodeWorld(nextId) : undefined,
            stepsRemaining: hops.length - i,
            forkArrival: i === hops.length - 1 && state.phase === "AWAITING_DIRECTION",
            onLand: () => {
              soundEngine.play("step_hop");
              this.fx.dust.push({ x: landAt.x, y: landAt.y, age: 0 });
            },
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
      const offset = stackOffset(state, player.id);
      actor.animator.crowd.x = offset.x;
      actor.animator.crowd.y = offset.y;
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
      if (event.type === "TILE_HOP" && event.nodeId) {
        this.landPopup = nodeById(event.nodeId).name;
        this.landPopupMs = 900;
      }
      this.noteGuojingReaction(state, event);
    }
  }

  // Flash 郭靖's comic pose for the review slice and live events
  flashGuojingReaction(pose: GuojingPose, durationMs = 1500): void {
    this.guojingPose = pose;
    this.guojingPoseMs = durationMs;
    this.guojingBubble = pose === "happy" ? "痛快！" : pose === "shocked" ? "不好！" : pose === "dizzy" ? "晕乎乎…" : "";
  }

  // Medallion expression for the active hero
  liveExpression(player: GameState["players"][number]): Expression {
    if (player.heroId === "guojing" && this.guojingPoseMs > 0) return this.guojingPose;
    if (player.sleepTurns > 0) return "dizzy";
    return player.expression;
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
      const offset = stackOffset(state, player.id);
      actor.animator.crowd.x = offset.x;
      actor.animator.crowd.y = offset.y;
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
    if (this.landPopupMs > 0) this.landPopupMs = Math.max(0, this.landPopupMs - dtMs);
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

  // Follow the active hero and clamp the window to the town
  tickCamera(state: GameState, dt: number, viewW: number, viewH: number): void {
    const actor = this.actors.get(String(state.currentPlayer));
    const tx = this.camera.overview ? WORLD_W / 2 : (actor?.rig.x ?? WORLD_W / 2);
    const ty = this.camera.overview ? WORLD_H / 2 : (actor?.rig.y ?? WORLD_H / 2);
    tickFollowCamera(this.camera, tx, ty, viewW, viewH, dt);
    this.camera.zoom = this.camera.scale;
  }

  // Draw the bright tile town, houses, and bouncing heroes
  draw(ctx: CanvasRenderingContext2D, state: GameState, viewW: number, viewH: number): void {
    ctx.clearRect(0, 0, viewW, viewH);
    ctx.fillStyle = PALETTE.grassBase;
    ctx.fillRect(0, 0, viewW, viewH);
    ctx.save();
    const shakeX = this.fx.shake > 0 ? (Math.random() - 0.5) * 8 : 0;
    const shakeY = this.fx.shake > 0 ? (Math.random() - 0.5) * 8 : 0;
    ctx.translate(viewW / 2 + shakeX, viewH / 2 + shakeY);
    ctx.scale(this.camera.scale, this.camera.scale);
    ctx.translate(-this.camera.x, -this.camera.y);

    this.drawTown(ctx, state);
    this.drawRoadItems(ctx, state);
    this.drawForkArrows(ctx, state);
    this.drawSortedCast(ctx, state);
    this.drawGuojingBubble(ctx, state);
    this.drawLandPopup(ctx, state);
    this.drawFx(ctx);
    ctx.restore();
  }

  // Paint every grass, road, and golden step cell
  drawTown(ctx: CanvasRenderingContext2D, state: GameState): void {
    for (let r = 0; r < GRID_ROWS; r++) {
      for (let c = 0; c < GRID_COLS; c++) {
        const kind = tileKind(c, r);
        const x = c * TILE_SIZE;
        const y = r * TILE_SIZE;
        if (kind === "valley") ctx.fillStyle = (c + r) % 2 === 0 ? "#6B4C7A" : "#7A5888";
        else if (kind === "heaven") ctx.fillStyle = (c + r) % 2 === 0 ? "#F6E7A8" : "#FFE9A0";
        else if (kind === "courtyard") ctx.fillStyle = "#D9C7A2";
        else if (kind === "cobble" || kind === "gold") ctx.fillStyle = PALETTE.flagstone;
        else ctx.fillStyle = (c + r) % 2 === 0 ? PALETTE.grassBase : PALETTE.grassHighlight;
        ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
        if (kind === "grass" || kind === "lot") {
          ctx.fillStyle = PALETTE.grassShadow;
          ctx.fillRect(x + 10, y + 18, 4, 4);
          ctx.fillRect(x + 62, y + 54, 3, 3);
        }
        if (kind === "cobble" || kind === "gold") this.drawFlagstone(ctx, c, r);
        if (hasTree(c, r)) this.drawTree(ctx, x + TILE_SIZE * 0.5, y + TILE_SIZE * 0.78);
      }
    }
    for (const node of MAP_V2) this.drawGoldStep(ctx, node.id, state);
    for (const lot of houseLots()) this.drawHouse(ctx, lot.nodeId, lot.c, lot.r, state);
    for (const node of MAP_V2) {
      if (node.type === "property") continue;
      const url = landmarkUrl(node.id);
      if (!url) continue;
      const img = getImage(url);
      const cell = nodeCell(node.id);
      const foot = cellFoot(cell.c, Math.max(0, cell.r - 1));
      if (img) ctx.drawImage(img, foot.x - 46, foot.y - 84, 92, 92);
    }
    if (state.roadblockNode) {
      const pos = nodeWorld(state.roadblockNode);
      const block = getImage("/assets/board/pickup-roadblock.webp");
      if (block) ctx.drawImage(block, pos.x - 18, pos.y - 28, 36, 36);
    }
  }

  // True when a neighbor cell continues the flagstone street
  streetNeighbor(c: number, r: number): boolean {
    if (c < 0 || r < 0 || c >= GRID_COLS || r >= GRID_ROWS) return false;
    const kind = tileKind(c, r);
    return kind === "cobble" || kind === "gold";
  }

  // Sunlit 青石板 slabs, mortar joints, and carved curbs on one street cell
  drawFlagstone(ctx: CanvasRenderingContext2D, c: number, r: number): void {
    const x = c * TILE_SIZE;
    const y = r * TILE_SIZE;
    const slabs = [
      { x: 3, y: 3, w: 44, h: 44 },
      { x: 49, y: 3, w: 44, h: 44 },
      { x: 3, y: 49, w: 44, h: 44 },
      { x: 49, y: 49, w: 44, h: 44 },
    ];
    ctx.fillStyle = PALETTE.flagstoneMortar;
    ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
    for (let i = 0; i < slabs.length; i++) {
      const slab = slabs[i]!;
      const tone = (c + r + i) % 3;
      ctx.fillStyle = tone === 0 ? PALETTE.flagstone : tone === 1 ? PALETTE.flagstoneAlt : PALETTE.flagstoneSlab;
      ctx.fillRect(x + slab.x, y + slab.y, slab.w, slab.h);
      ctx.fillStyle = "#EFE6D2";
      ctx.fillRect(x + slab.x, y + slab.y, slab.w, 3);
    }
    ctx.fillStyle = PALETTE.flagstoneCurb;
    if (!this.streetNeighbor(c, r - 1)) ctx.fillRect(x, y, TILE_SIZE, 5);
    if (!this.streetNeighbor(c, r + 1)) ctx.fillRect(x, y + TILE_SIZE - 5, TILE_SIZE, 5);
    if (!this.streetNeighbor(c - 1, r)) ctx.fillRect(x, y, 5, TILE_SIZE);
    if (!this.streetNeighbor(c + 1, r)) ctx.fillRect(x + TILE_SIZE - 5, y, 5, TILE_SIZE);
  }

  // Carved 金纹方砖 stepping slab with a golden border and corner marks
  drawGoldStep(ctx: CanvasRenderingContext2D, nodeId: string, state: GameState): void {
    const cell = nodeCell(nodeId);
    const x = cell.c * TILE_SIZE + 6;
    const y = cell.r * TILE_SIZE + 6;
    const size = TILE_SIZE - 12;
    ctx.fillStyle = PALETTE.flagstoneAlt;
    ctx.fillRect(x - 2, y - 2, size + 4, size + 4);
    ctx.fillStyle = PALETTE.stepTileFill;
    ctx.strokeStyle = PALETTE.stepTileInk;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(x, y, size, size, 6);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = PALETTE.stepTileBorder;
    ctx.lineWidth = 4;
    ctx.strokeRect(x + 6, y + 6, size - 12, size - 12);
    ctx.fillStyle = "#FFF3B0";
    ctx.fillRect(x + 10, y + 10, size - 20, 6);
    ctx.fillStyle = "#C97A16";
    ctx.fillRect(x + 10, y + size - 14, size - 20, 4);
    ctx.fillStyle = PALETTE.stepTileBorder;
    const corners = [
      [x + 12, y + 12],
      [x + size - 12, y + 12],
      [x + 12, y + size - 12],
      [x + size - 12, y + size - 12],
    ];
    for (const corner of corners) {
      ctx.beginPath();
      ctx.arc(corner[0]!, corner[1]!, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = PALETTE.stepTileCenterDot;
    ctx.beginPath();
    ctx.arc(x + size / 2, y + size / 2, 5, 0, Math.PI * 2);
    ctx.fill();
    const node = nodeById(nodeId);
    const glyph = tileGlyph(node);
    if (glyph) {
      ctx.fillStyle = PALETTE.stepTileInk;
      ctx.font = "bold 13px serif";
      ctx.textAlign = "center";
      ctx.fillText(glyph, x + size / 2, y + size - 12);
    }
    const pouch = state.pouches.some((entry) => entry.nodeId === nodeId);
    if (pouch) {
      const coin = getImage(yuanbaoStripUrl());
      const frame = Math.floor(this.time * 10) % 8;
      if (coin) ctx.drawImage(coin, frame * 64, 0, 64, 64, x + size / 2 - 16, y + 10, 32, 32);
    }
  }

  // Bright house sprite parked on the lot beside its tile
  drawHouse(ctx: CanvasRenderingContext2D, nodeId: string, c: number, r: number, state: GameState): void {
    const prop = state.properties.find((entry) => entry.nodeId === nodeId);
    const owner = prop?.owner ?? null;
    const img = getImage(houseUrl(owner, nodeId));
    const foot = cellFoot(c, r);
    const size = 118;
    if (img) ctx.drawImage(img, foot.x - size / 2, foot.y - size + 8, size, size);
    else {
      ctx.fillStyle = roofColor(owner);
      ctx.fillRect(foot.x - 28, foot.y - 52, 56, 48);
    }
    if (owner !== null) {
      ctx.fillStyle = roofColor(owner);
      ctx.strokeStyle = PALETTE.stepTileInk;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(foot.x + 28, foot.y - 78);
      ctx.lineTo(foot.x + 28, foot.y - 48);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(foot.x + 28, foot.y - 78);
      ctx.lineTo(foot.x + 48, foot.y - 70);
      ctx.lineTo(foot.x + 28, foot.y - 62);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  // Small cartoon tree on open grass
  drawTree(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    ctx.fillStyle = "#8A5A2A";
    ctx.fillRect(x - 4, y - 18, 8, 18);
    ctx.fillStyle = "#2E9E44";
    ctx.beginPath();
    ctx.arc(x, y - 28, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#3CB85A";
    ctx.beginPath();
    ctx.arc(x - 8, y - 22, 10, 0, Math.PI * 2);
    ctx.arc(x + 9, y - 24, 11, 0, Math.PI * 2);
    ctx.fill();
  }

  // Y-sort houses' neighbors with heroes, then draw the active walker last
  drawSortedCast(ctx: CanvasRenderingContext2D, state: GameState): void {
    this.drawMonk(ctx);
    const living = state.players.filter((player) => player.alive && player.id !== state.currentPlayer);
    living.sort((a, b) => {
      const ay = this.actors.get(String(a.id))?.rig.y ?? 0;
      const by = this.actors.get(String(b.id))?.rig.y ?? 0;
      return ay - by;
    });
    for (const player of living) {
      const actor = this.actors.get(String(player.id));
      if (actor) this.drawActor(ctx, actor, state, false);
      if (player.cloneTurns > 0 && actor) this.drawClone(ctx, actor);
    }
    const active = state.players[state.currentPlayer];
    const actor = active ? this.actors.get(String(active.id)) : undefined;
    if (active && actor) this.drawActor(ctx, actor, state, false);
    if (active && active.cloneTurns > 0 && actor) this.drawClone(ctx, actor);
  }

  // Draw 扫地僧 on the town tiles
  drawMonk(ctx: CanvasRenderingContext2D): void {
    const img = getSaodiseng();
    const rig = this.monk.rig;
    drawTileShadow(ctx, rig.x, rig.y, 1);
    if (img) ctx.drawImage(img, rig.x - 28, rig.y - 70, 56, 72);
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
      const x = from.x + (dx / len) * 52;
      const y = from.y + (dy / len) * 52;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.atan2(dy, dx));
      ctx.scale(pulse, pulse);
      const arrow = getImage(forkArrowUrl(this.forkHover === next));
      if (arrow) ctx.drawImage(arrow, -22, -22, 44, 44);
      ctx.restore();
    }
  }

  // Draw one foot-anchored hero on the golden tile
  drawActor(ctx: CanvasRenderingContext2D, actor: ActorDraw, state: GameState, monk: boolean): void {
    if (monk) return;
    const player = state.players[Number(actor.id)];
    if (!player) return;
    const offset = stackOffset(state, player.id);
    const walking = actor.animator.busy;
    let pose: Expression = player.expression;
    if (player.heroId === "guojing") {
      if (this.guojingPoseMs > 0) pose = this.guojingPose;
      else if (player.sleepTurns > 0 || actor.animator.isDizzy) pose = "dizzy";
      if (!drawGuojingSprite(ctx, actor.rig, actor.faceDx, walking, pose, this.time, offset)) {
        drawStandeeSprite(ctx, player.heroId, actor.rig, actor.faceDx, offset);
      }
    } else {
      drawStandeeSprite(ctx, player.heroId, actor.rig, actor.faceDx, offset);
    }
    this.drawStatus(ctx, player, { ...actor.rig, x: actor.rig.x + offset.x, y: actor.rig.y + offset.y });
  }

  // Speech bubble above 郭靖 while a reaction pose is showing
  drawGuojingBubble(ctx: CanvasRenderingContext2D, state: GameState): void {
    if (!this.guojingBubble) return;
    const hero = state.players.find((seat) => seat.heroId === "guojing" && seat.alive);
    const actor = hero ? this.actors.get(String(hero.id)) : undefined;
    if (!actor) return;
    const offset = hero ? stackOffset(state, hero.id) : { x: 0, y: 0 };
    const x = actor.rig.x + offset.x;
    const y = actor.rig.y + offset.y - actor.rig.jumpZ - 96;
    ctx.save();
    ctx.font = "bold 16px serif";
    ctx.textAlign = "center";
    const w = Math.max(64, ctx.measureText(this.guojingBubble).width + 18);
    ctx.fillStyle = "#fff8ea";
    ctx.strokeStyle = "#7a4a22";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - 18, w, 26, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#2b1e17";
    ctx.fillText(this.guojingBubble, x, y);
    ctx.restore();
  }

  // Chunky landing caption above the active hero
  drawLandPopup(ctx: CanvasRenderingContext2D, state: GameState): void {
    if (this.landPopupMs <= 0 || !this.landPopup) return;
    const actor = this.actors.get(String(state.currentPlayer));
    if (!actor) return;
    const x = actor.rig.x;
    const y = actor.rig.y - actor.rig.jumpZ - 118;
    ctx.save();
    ctx.font = "bold 18px serif";
    ctx.textAlign = "center";
    const w = Math.max(88, ctx.measureText(this.landPopup).width + 24);
    ctx.fillStyle = "#FFF8D6";
    ctx.strokeStyle = "#2B1E17";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - 22, w, 30, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#2B1E17";
    ctx.fillText(this.landPopup, x, y);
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
      const x = from.x + (dx / len) * 52;
      const y = from.y + (dy / len) * 52;
      if (Math.hypot(worldX - x, worldY - y) < 22) return next;
    }
    return null;
  }

  // Convert a canvas click into world coordinates
  screenToWorld(sx: number, sy: number, viewW: number, viewH: number): { x: number; y: number } {
    return {
      x: (sx - viewW / 2) / this.camera.scale + this.camera.x,
      y: (sy - viewH / 2) / this.camera.scale + this.camera.y,
    };
  }
}
