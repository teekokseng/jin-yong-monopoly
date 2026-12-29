import { MAP_V2, nodeById } from "../data/mapV2.ts";
import type { Expression, GameEvent, GameState, HeroId } from "../engine/types.ts";
import { saodisengNodeId, startNodeId } from "../data/mapV2.ts";
import { WORLD_H, WORLD_W, nodeWorld, plotAnchorWorld, roofColor, xiangyangMapLqipUrl, xiangyangMapUrl } from "../world/tilemap.ts";
import { hopDurationMs, pathLength } from "../data/boardMotion.ts";
import { v4ViaPoints } from "../data/boardGraph.ts";
import {
  dustStripUrl,
  getImage,
  getItemIcon,
  getSaodiseng,
  getStandee,
  getWorldMap,
  yuanbaoStripUrl,
} from "./assetLoader.ts";
import { drawLandingGoldRing, drawOwnedBuilding, drawPathRoads, drawStepTrails, drawTileHighlights, drawTilePlates, propertyLots, type BuildFx, type StepTrail } from "./boardMarks.ts";
import {
  AnimationAssets,
  CharacterAnimator,
  YuanbaoShowerSystem,
  type HeroId as AnimHeroId,
} from "./animation-runtime-v2.ts";
import { cameraSafeInsets, deadzonePx, mapPx, mapSpriteScale, stopClearsHud, stopScreenRect, TILE_SPAN } from "../ui/layoutMode.ts";
import { beginCameraFly, cartoonScale, clampCamera, heroFocusBox, hudInsetsFromRects, makeFollowCamera, panCamera, pinchCamera, tickBoxCamera, type FollowCamera, type HudAvoidRect } from "./camera.ts";
import { drawHero4DirSprite, drawNameFlag, drawStandeeSprite, drawTileShadow, stackOffset } from "./heroSprite.ts";
import { clampDt, makeMotion, speedMult, type GameSpeed, type SpriteMotionState } from "./motionRig.ts";
import { TownAtmosphere } from "./atmosphere.ts";
import { wuxiaFont } from "./wuxiaFont.ts";

export { WORLD_H, WORLD_W, nodeWorld };

// Board font size that stays at least minScreenPx after the camera scale
function screenFontPx(scale: number, minScreenPx: number, preferredWorldPx: number): number {
  return Math.max(preferredWorldPx, Math.ceil(minScreenPx / Math.max(0.25, scale)));
}

// Plot anchor used when rent coins fly to a building
function plotAnchorOf(nodeId: string): { x: number; y: number } {
  return plotAnchorWorld(nodeId);
}

export type CameraState = FollowCamera & { zoom: number };

export interface BoardFx {
  pops: Array<{ x: number; y: number; text: string; color: string; age: number }>;
  coins: Array<{ x: number; y: number; vx: number; vy: number; age: number; tx: number; ty: number; spin: number }>;
  dust: Array<{ x: number; y: number; age: number }>;
  builds: BuildFx[];
  trails: StepTrail[];
  bursts: Array<{ x: number; y: number; kind: "dragon" | "ink" | "gold"; age: number; facing: number }>;
  shake: number;
}

interface ActorDraw {
  id: string;
  heroId: HeroId | "saodiseng";
  rig: SpriteMotionState;
  animator: CharacterAnimator;
  nodeId: string;
  faceDx: number;
  faceDy: number;
}

type GuojingPose = "idle" | "happy" | "shocked" | "dizzy";

// Fresh camera looking at 襄阳城门
export function makeCamera(): CameraState {
  const start = nodeWorld(startNodeId());
  const camera = makeFollowCamera(start.x, start.y) as CameraState;
  camera.zoom = camera.scale;
  return camera;
}

// Empty juice buffers
export function makeFx(): BoardFx {
  return { pops: [], coins: [], dust: [], bursts: [], builds: [], trails: [], shake: 0 };
}

// Living board renderer with hop queues and camera follow
export class WorldBoard {
  camera = makeCamera();
  fx = makeFx();
  actors = new Map<string, ActorDraw>();
  monk: ActorDraw;
  time = 0;
  speed: GameSpeed = 1;
  air = new TownAtmosphere();
  assets = new AnimationAssets("/assets/");
  coins = new YuanbaoShowerSystem(this.assets);
  heroPose = new Map<number, GuojingPose>();
  heroPoseMs = new Map<number, number>();
  heroBubble = new Map<number, string>();
  landPopup = "";
  landPopupMs = 0;
  hopPreview: string[] = [];
  followSeat = 0;
  walkLeft = 0;
  showTurnMark = false;
  tilesAcross = 0;
  followLock = 0;
  fps = 60;
  hudAvoid: HudAvoidRect[] = [];
  canvasRect: HudAvoidRect = { left: 0, top: 0, right: 1, bottom: 1 };
  viewW = 1;
  viewH = 1;
  camMovePx = 0;
  camScaleDelta = 0;

  constructor() {
    const monkId = saodisengNodeId();
    const monkPos = nodeWorld(monkId);
    this.monk = this.makeActor("monk", "saodiseng", monkPos.x, monkPos.y, monkId);
  }

  // Build a foot-anchored animator bound to the shared sprite sheets
  makeActor(id: string, heroId: HeroId | "saodiseng", x: number, y: number, nodeId: string): ActorDraw {
    const animator = new CharacterAnimator({
      heroId: heroId as AnimHeroId,
      x,
      y,
      heroHeight: heroId === "saodiseng" ? 64 : 78,
      assets: this.assets,
      seed: id.length * 97 + nodeId.length,
    });
    return { id, heroId, rig: makeMotion(x, y), animator, nodeId, faceDx: -1, faceDy: 1 };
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

  // Place new actors and, when idle, snap them to the opening tiles
  sync(state: GameState, events: GameEvent[]): void {
    this.ensureActors(state);
    if (events.length === 0) this.settlePresentation(state);
  }

  // Create missing hero actors without moving anyone who is already walking
  ensureActors(state: GameState): void {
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
      const offset = stackOffset(state, player.id);
      actor.animator.crowd.x = offset.x;
      actor.animator.crowd.y = offset.y;
    }
  }

  // Walk one presented tile; the sprite stays on the drawn path until it lands
  presentWalk(playerId: number, nodeId: string, remaining: number, forkArrival: boolean, nextId?: string): void {
    const actor = this.actors.get(String(playerId));
    if (!actor) return;
    if (actor.animator.isWaitingAtFork) actor.animator.confirmFork();
    const fromId = actor.nodeId;
    const landAt = nodeWorld(nodeId);
    const from = nodeWorld(fromId);
    const path = [from, ...v4ViaPoints(fromId, nodeId), landAt];
    actor.animator.hopTo(from, landAt, {
      next: nextId ? nodeWorld(nextId) : undefined,
      stepsRemaining: remaining,
      forkArrival,
      path,
      durationMs: hopDurationMs(pathLength(path)),
      onLand: () => {
        actor.nodeId = nodeId;
        this.fx.dust.push({ x: landAt.x, y: landAt.y, age: 0 });
        if (playerId === this.followSeat) this.walkLeft = Math.max(0, remaining - 1);
      },
    });
    this.fx.trails.push({ x: from.x, y: from.y, age: 0 });
    const hopDx = landAt.x - from.x;
    const hopDy = landAt.y - from.y;
    if (Math.abs(hopDx) > 1.5 || Math.abs(hopDy) > 1.5) {
      actor.faceDx = hopDx;
      actor.faceDy = hopDy;
    }
    if (playerId === this.followSeat) this.walkLeft = remaining;
  }

  // Warp or teleport one hero when that event is presented
  presentWarp(playerId: number, nodeId: string, kind: "trap" | "heaven" | "snap"): void {
    const actor = this.actors.get(String(playerId));
    if (!actor) return;
    const dest = nodeWorld(nodeId);
    if (kind === "trap") actor.animator.warpTrap(dest);
    else if (kind === "heaven") actor.animator.warpHeaven(dest);
    else actor.animator.teleport(dest);
    actor.nodeId = nodeId;
  }

  // Show remaining walk tiles above the followed hero
  setWalkPreview(nodes: string[]): void {
    this.hopPreview = nodes.slice();
    this.walkLeft = nodes.length;
  }

  // After the presenter catches up, park sprites and open a fork wait
  settlePresentation(state: GameState): void {
    this.ensureActors(state);
    for (const player of state.players) {
      const actor = this.actors.get(String(player.id));
      if (!actor) continue;
      if (actor.nodeId !== player.nodeId && !actor.animator.busy) {
        actor.animator.teleport(nodeWorld(player.nodeId));
        actor.nodeId = player.nodeId;
      }
      this.syncRig(actor);
    }
    if (this.monk.nodeId !== state.saodisengNode) {
      const monkFrom = nodeWorld(this.monk.nodeId);
      const monkTo = nodeWorld(state.saodisengNode);
      this.monk.animator.hopTo(monkFrom, monkTo, { stepsRemaining: 1, durationMs: hopDurationMs(pathLength([monkFrom, monkTo])) });
      this.monk.nodeId = state.saodisengNode;
    }
    if (state.phase === "AWAITING_DIRECTION" && state.pending?.kind === "direction") {
      const actor = this.actors.get(String(state.currentPlayer));
      if (actor && !actor.animator.busy) actor.animator.beginForkWait(state.pending.choices.map((id) => nodeWorld(id)));
    } else {
      for (const actor of this.actors.values()) {
        if (actor.animator.isWaitingAtFork) actor.animator.confirmFork();
      }
    }
    this.hopPreview = [];
    this.walkLeft = 0;
  }

  // Present one engine event onto the board after the walk reaches it
  presentEvent(state: GameState, event: GameEvent): void {
    this.ensureActors(state);
    if (event.type === "TILE_HOP" && event.nodeId) {
      this.landPopup = nodeById(event.nodeId).name;
      this.landPopupMs = 900;
    }
    if (event.playerId !== undefined && event.nodeId) {
      if (event.type === "WARP_TRAP" || event.type === "valley_enter") this.presentWarp(event.playerId, event.nodeId, "trap");
      else if (event.type === "WARP_HEAVEN" || event.type === "heaven_enter") this.presentWarp(event.playerId, event.nodeId, "heaven");
      else if (event.type === "valley_exit" || event.type === "heaven_bounce" || event.type === "heaven_exit" || (event.type === "item_cast" && event.nodeId)) {
        this.presentWarp(event.playerId, event.nodeId, "snap");
      }
    }
    this.ingestEvents(state, [event]);
  }

  // Turn engine events into pops, coins, and warps
  ingestEvents(state: GameState, events: GameEvent[]): void {
    for (const event of events) {
      const player = event.playerId !== undefined ? state.players[event.playerId] : undefined;
      const drawn = player ? this.actors.get(String(player.id)) : undefined;
      const pos = drawn ? { x: drawn.rig.x, y: drawn.rig.y } : event.nodeId ? nodeWorld(event.nodeId) : { x: this.camera.x, y: this.camera.y };
      if (event.amount && (event.type === "SILVER_TRANSFER" || event.type === "pay_toll" || event.type === "collect_gold" || event.type === "pass_start" || event.type === "wine" || event.type === "heaven_reward" || event.type === "valley_fine" || event.type === "buy_land" || event.type === "upgrade_land")) {
        const gain = event.amount > 0;
        this.fx.pops.push({ x: pos.x, y: pos.y - 36, text: (gain ? "+" : "") + event.amount + "两", color: gain ? "#FFE7A0" : "#FF8A7A", age: 0 });
        if (gain) this.spawnCoins(pos.x, pos.y, event.amount, player?.id ?? 0, (gain ? "+" : "") + event.amount + "两");
      }
      this.noteBurst(state, event, pos);
      this.noteBuild(state, event);
      this.noteRentCoins(state, event, pos);
      if (event.type === "wine") {
        this.fx.pops.push({ x: pos.x, y: pos.y - 48, text: "-20两 🍶", color: "#ff595e", age: 0 });
      }
      if (event.type === "WARP_TRAP") this.fx.shake = 0.14;
      if (event.type === "TILE_HOP" && event.nodeId) {
        this.landPopup = nodeById(event.nodeId).name;
        this.landPopupMs = 900;
      }
      this.noteHeroReaction(state, event);
    }
  }

  // Fly rent coins from the landing tile up to the banner under the top strip
  noteRentCoins(state: GameState, event: GameEvent, pos: { x: number; y: number }): void {
    if (event.type !== "pay_toll" || !event.nodeId) return;
    const prop = state.properties.find((entry) => entry.nodeId === event.nodeId);
    if (!prop || prop.owner === null) return;
    const land = nodeWorld(event.nodeId);
    const scale = Math.max(0.4, this.camera.scale);
    const tx = this.camera.x;
    const ty = this.camera.y - (this.viewH / 2 - 68) / scale;
    for (let i = 0; i < 5; i++) {
      this.fx.coins.push({
        x: land.x,
        y: land.y - 12,
        vx: (Math.random() - 0.5) * 80,
        vy: -180 - Math.random() * 80,
        age: 0,
        tx,
        ty: ty - 18,
        spin: i,
      });
    }
  }

  // Start the buy pop or upgrade scaffold on the lot that just changed
  noteBuild(state: GameState, event: GameEvent): void {
    if ((event.type !== "buy_land" && event.type !== "upgrade_land") || !event.nodeId || event.playerId === undefined) return;
    const prop = state.properties.find((entry) => entry.nodeId === event.nodeId);
    const toLevel = prop?.level ?? 1;
    const fromLevel = event.type === "buy_land" ? 0 : Math.max(1, toLevel - 1);
    this.fx.builds = this.fx.builds.filter((entry) => entry.nodeId !== event.nodeId);
    this.fx.builds.push({
      nodeId: event.nodeId,
      owner: event.playerId,
      kind: event.type === "buy_land" ? "buy" : "upgrade",
      fromLevel,
      toLevel,
      age: 0,
    });
    const anchor = nodeWorld(event.nodeId);
    this.fx.dust.push({ x: anchor.x, y: anchor.y, age: 0 });
  }

  // Punchy ink or golden burst for skills, items, rolls, buys, and rent
  noteBurst(state: GameState, event: GameEvent, pos: { x: number; y: number }): void {
    const player = event.playerId !== undefined ? state.players[event.playerId] : state.players[state.currentPlayer];
    const facing = player ? (this.actors.get(String(player.id))?.faceDx ?? -1) : -1;
    const dragon = player?.heroId === "guojing" && (event.type === "SKILL_CUTIN" || event.type === "item_cast" || event.type === "dice_roll" || event.type === "buy_land" || event.type === "pay_toll");
    if (event.type === "SKILL_CUTIN" || event.type === "item_cast" || event.type === "dice_roll" || event.type === "buy_land" || event.type === "upgrade_land" || event.type === "pay_toll") {
      this.fx.bursts.push({
        x: pos.x,
        y: pos.y - 18,
        kind: dragon ? "dragon" : event.type === "item_cast" || event.type === "pay_toll" ? "ink" : "gold",
        age: 0,
        facing: facing >= 0 ? 1 : -1,
      });
    }
  }

  // Flash one hero's comic pose for live tile resolution
  flashHeroReaction(playerId: number, pose: GuojingPose, durationMs = 1500): void {
    this.heroPose.set(playerId, pose);
    this.heroPoseMs.set(playerId, durationMs);
    this.heroBubble.set(playerId, pose === "happy" ? "痛快！" : pose === "shocked" ? "不好！" : pose === "dizzy" ? "晕乎乎…" : "");
  }

  // Flash 郭靖's comic pose for the review slice and live events
  flashGuojingReaction(pose: GuojingPose, durationMs = 1500): void {
    this.flashHeroReaction(0, pose, durationMs);
  }

  // Medallion expression for the active hero
  liveExpression(player: GameState["players"][number]): Expression {
    if ((this.heroPoseMs.get(player.id) ?? 0) > 0) return this.heroPose.get(player.id) ?? player.expression;
    if (player.sleepTurns > 0) return "dizzy";
    return player.expression;
  }

  // Map a gameplay beat onto happy, shocked, or dizzy for the acting hero
  noteHeroReaction(state: GameState, event: GameEvent): void {
    const actorId = event.playerId ?? state.currentPlayer;
    const hero = state.players[actorId];
    if (!hero) return;
    if (event.type === "buy_land" || event.type === "upgrade_land" || event.type === "collect_gold" || event.type === "pass_start" || event.type === "heaven_reward" || event.type === "chest_good" || event.type === "heaven_enter" || event.type === "reverse_rent" || event.type === "shop_sell" || event.type === "bank_withdraw" || (event.type === "SILVER_TRANSFER" && (event.amount ?? 0) > 0)) {
      this.flashHeroReaction(hero.id, "happy");
    }
    if (event.type === "pay_toll" || event.type === "WARP_TRAP" || event.type === "valley_fine" || event.type === "valley_enter" || event.type === "wine" || event.type === "chest_curse" || event.type === "bomb_boom" || (event.type === "SILVER_TRANSFER" && (event.amount ?? 0) < 0)) {
      this.flashHeroReaction(hero.id, "shocked");
    }
    if (event.type === "debuff_trigger" || event.type === "ROADBLOCK_BONK" || event.type === "sleep_skip" || event.type === "dongfang_skip" || event.type === "bomb_pass" || hero.sleepTurns > 0) {
      this.flashHeroReaction(hero.id, "dizzy");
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
    this.viewW = viewW;
    this.viewH = viewH;
    const raw = clampDt(dtRaw);
    this.fps = this.fps * 0.9 + (1 / Math.max(0.008, raw)) * 0.1;
    const dt = raw * speedMult(this.speed);
    const dtMs = raw * 1000;
    const mult = speedMult(this.speed);
    this.time += dt;
    this.air.tick(dt);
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
    for (const [playerId, left] of this.heroPoseMs) {
      const next = Math.max(0, left - dtMs * mult);
      this.heroPoseMs.set(playerId, next);
      if (next === 0) {
        this.heroPose.set(playerId, "idle");
        this.heroBubble.set(playerId, "");
      }
    }
    if (this.landPopupMs > 0) this.landPopupMs = Math.max(0, this.landPopupMs - dtMs);
    this.tickFx(dt);
    if (this.walkLeft <= 0 && !this.isAnimating()) this.hopPreview = [];
    const prevX = this.camera.x;
    const prevY = this.camera.y;
    const prevScale = this.camera.scale;
    this.tickCamera(state, raw, viewW, viewH);
    this.camMovePx = Math.hypot(this.camera.x - prevX, this.camera.y - prevY) * this.camera.scale;
    this.camScaleDelta = Math.abs(this.camera.scale - prevScale);
  }

  // True while any hero is still hopping, warping, or waiting on a queued step
  isAnimating(): boolean {
    for (const actor of this.actors.values()) {
      if (actor.animator.busy) return true;
    }
    return this.monk.animator.busy;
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
    this.fx.dust = this.fx.dust.filter((puff) => puff.age < 0.4);
    for (const trail of this.fx.trails) trail.age += dt;
    this.fx.trails = this.fx.trails.filter((trail) => trail.age < 0.4);
    for (const build of this.fx.builds) build.age += dt;
    this.fx.builds = this.fx.builds.filter((build) => build.age < 1.15);
    if (this.fx.shake > 0) this.fx.shake = Math.max(0, this.fx.shake - dt);
    for (const burst of this.fx.bursts) burst.age += dt;
    this.fx.bursts = this.fx.bursts.filter((burst) => burst.age < 0.42);
  }

  // Snap zoom and clamp after a canvas resize so the town does not jump
  refitView(viewW: number, viewH: number): void {
    this.camera.tilesAcross = this.tilesAcross;
    this.camera.deadzone = deadzonePx(viewW, viewH);
    this.camera.scale = cartoonScale(viewW, viewH, this.camera.overview, this.camera.tilesAcross, this.camera.zoomMul);
    this.camera.zoom = this.camera.scale;
    clampCamera(this.camera, viewW, viewH);
  }

  // Fly the camera onto a newly acting hero over 0.4s
  flyToSeat(seat: number): void {
    if (this.followSeat === seat && this.followLock === seat) return;
    this.followSeat = seat;
    this.followLock = seat;
    beginCameraFly(this.camera, 0.4);
  }

  // Turn the acting hero toward a chosen fork and crouch before the hop
  acknowledgeForkPick(nextNodeId: string): void {
    const actor = this.actors.get(String(this.followSeat));
    if (!actor) return;
    const from = nodeWorld(actor.nodeId);
    const to = nodeWorld(nextNodeId);
    actor.faceDx = to.x - from.x;
    actor.faceDy = to.y - from.y;
    actor.animator.hoverFork(to);
    actor.rig.scaleX = 1.12;
    actor.rig.scaleY = 0.86;
    actor.animator.state.scaleX = 1.12;
    actor.animator.state.scaleY = 0.86;
  }

  // Tile and world point each hero animation has currently reached
  presentedHeroes(): Array<{ id: number; tile: string; x: number; y: number }> {
    const rows: Array<{ id: number; tile: string; x: number; y: number }> = [];
    for (const actor of this.actors.values()) {
      rows.push({ id: Number(actor.id), tile: actor.nodeId, x: actor.rig.x, y: actor.rig.y - actor.rig.jumpZ });
    }
    return rows;
  }

  // True when the acting hero is drawn on the landing tile
  heroOnLandingTile(state: GameState): boolean {
    const player = state.players[state.currentPlayer];
    if (!player) return false;
    const actor = this.actors.get(String(player.id));
    if (!actor || actor.animator.busy) return false;
    const tile = nodeWorld(player.nodeId);
    return Math.hypot(actor.rig.x - tile.x, actor.rig.y - tile.y) <= TILE_SPAN * 0.35 + 2;
  }

  // Fit the camera to the hero sprite, head, and current fork destinations
  tickCamera(state: GameState, dt: number, viewW: number, viewH: number): void {
    const actor = this.actors.get(String(this.followSeat)) ?? this.actors.get(String(state.currentPlayer));
    this.camera.tilesAcross = this.tilesAcross;
    this.camera.deadzone = deadzonePx(viewW, viewH);
    this.camera.locked = false;
    const insets = this.camera.overview ? { left: 0, top: 0, right: 0, bottom: 0 } : cameraSafeInsets(hudInsetsFromRects(this.canvasRect, this.hudAvoid));
    const forks: Array<{ x: number; y: number }> = [];
    if (state.phase === "AWAITING_DIRECTION" && state.pending?.kind === "direction") {
      for (const id of state.pending.choices) forks.push(nodeWorld(id));
    }
    if (this.hopPreview.length > 0) forks.push(nodeWorld(this.hopPreview[this.hopPreview.length - 1]!));
    const bounce = actor ? Math.max(0, (actor.rig.scaleY - 1) * 1.1 * TILE_SPAN * mapSpriteScale()) : 0;
    const box = heroFocusBox(actor?.rig.x ?? this.camera.x, actor?.rig.y ?? this.camera.y, forks, {
      scaleY: actor?.rig.scaleY ?? 1,
      jumpZ: actor?.rig.jumpZ ?? 0,
      bounce,
    });
    tickBoxCamera(this.camera, box, viewW, viewH, insets, dt);
    if (!this.camera.overview && !this.camera.peeking && !this.isAnimating() && this.heroOnLandingTile(state)) this.keepLandingClear(state, viewW, viewH, insets);
    this.camera.zoom = this.camera.scale;
  }

  // Nudge the camera so the landing stop stays fully clear of the HUD, banner, and dock
  keepLandingClear(state: GameState, viewW: number, viewH: number, insets: { left: number; top: number; right: number; bottom: number }): void {
    const player = state.players[state.currentPlayer];
    if (!player) return;
    const tile = nodeWorld(player.nodeId);
    const rect = stopScreenRect(tile.x, tile.y, this.camera.x, this.camera.y, this.camera.scale, viewW, viewH);
    const scale = Math.max(0.4, this.camera.scale);
    if (rect.left < insets.left) this.camera.x += (rect.left - insets.left) / scale;
    else if (rect.right > viewW - insets.right) this.camera.x += (rect.right - (viewW - insets.right)) / scale;
    if (rect.top < insets.top) this.camera.y += (rect.top - insets.top) / scale;
    else if (rect.bottom > viewH - insets.bottom) this.camera.y += (rect.bottom - (viewH - insets.bottom)) / scale;
  }

  // True when the landing camera has settled and the stop is fully visible
  landingCameraReady(state: GameState): boolean {
    if (!this.heroOnLandingTile(state) || this.camera.flyT > 0 || this.camera.peeking) return false;
    if (this.camMovePx > 1.2 || this.camScaleDelta > 0.01) return false;
    const player = state.players[state.currentPlayer];
    if (!player) return false;
    const tile = nodeWorld(player.nodeId);
    const insets = cameraSafeInsets(hudInsetsFromRects(this.canvasRect, this.hudAvoid));
    const rect = stopScreenRect(tile.x, tile.y, this.camera.x, this.camera.y, this.camera.scale, this.viewW, this.viewH);
    return stopClearsHud(rect, this.viewW, this.viewH, insets);
  }

  // Viewport point of the acting hero, used to park prompts beside the token
  heroScreenPoint(canvas: { left: number; top: number; width: number; height: number }, playerId: number): { x: number; y: number } | null {
    const actor = this.actors.get(String(playerId));
    if (!actor) return null;
    const screen = this.worldToScreen(actor.rig.x, actor.rig.y - actor.rig.jumpZ, canvas.width, canvas.height);
    return { x: canvas.left + screen.x, y: canvas.top + screen.y };
  }

  // Drag the camera to peek around the town
  panBy(dx: number, dy: number): void {
    panCamera(this.camera, dx, dy);
  }

  // Pinch-zoom the town without leaving the painted map
  pinchTo(mul: number): void {
    pinchCamera(this.camera, mul);
  }

  // Mark the camera as being dragged or pinched
  setPeeking(on: boolean): void {
    this.camera.peeking = on;
    if (on) this.camera.idleSec = 0;
  }

  // Draw the painted 襄阳古镇, overlays, and bouncing heroes
  draw(ctx: CanvasRenderingContext2D, state: GameState, viewW: number, viewH: number): void {
    ctx.clearRect(0, 0, viewW, viewH);
    ctx.fillStyle = "#7EC8A0";
    ctx.fillRect(0, 0, viewW, viewH);
    ctx.save();
    const shakeX = this.fx.shake > 0 ? (Math.random() - 0.5) * 8 : 0;
    const shakeY = this.fx.shake > 0 ? (Math.random() - 0.5) * 8 : 0;
    ctx.translate(viewW / 2 + shakeX, viewH / 2 + shakeY);
    ctx.scale(this.camera.scale, this.camera.scale);
    ctx.translate(-this.camera.x, -this.camera.y);

    this.drawTown(ctx, state);
    if (this.fps >= 45) {
      this.air.drawCanal(ctx, this.time);
      this.air.drawLanterns(ctx, this.time);
    }
    this.drawRoadItems(ctx, state);
    this.drawSortedCast(ctx, state);
    if (this.fps >= 45) this.air.drawPetals(ctx);
    this.drawGuojingBubble(ctx, state);
    this.drawLandPopup(ctx, state);
    this.drawFx(ctx);
    ctx.restore();
  }

  // Draw the hand-painted town, then only light interactive overlays
  drawTown(ctx: CanvasRenderingContext2D, state: GameState): void {
    const lqipUrl = xiangyangMapLqipUrl();
    const map = getWorldMap() ?? getImage(xiangyangMapUrl()) ?? (lqipUrl ? getImage(lqipUrl) : null);
    if (map) ctx.drawImage(map, 0, 0, WORLD_W, WORLD_H);
    drawPathRoads(ctx);
    const active = state.players[this.followSeat] ?? state.players[state.currentPlayer];
    drawTilePlates(ctx, state, active?.nodeId ?? null, this.time);
    drawStepTrails(ctx, this.fx.trails);
    this.drawStepOverlays(ctx, state);
    if (state.roadblockNode) {
      const pos = nodeWorld(state.roadblockNode);
      const block = getImage("/assets/board/pickup-roadblock.webp");
      if (block) ctx.drawImage(block, pos.x - mapPx(14), pos.y - mapPx(22), mapPx(28), mapPx(28));
    }
  }

  // Golden pulse, numbered path, turn pointer, and remaining-step badge
  drawStepOverlays(ctx: CanvasRenderingContext2D, state: GameState): void {
    const active = state.players[this.followSeat] ?? state.players[state.currentPlayer];
    if (!active) return;
    const actor = this.actors.get(String(active.id));
    const pulse = 0.45 + 0.35 * Math.sin(this.time * 5);
    const land = actor ? { x: actor.rig.x, y: actor.rig.y } : nodeWorld(active.nodeId);
    const destId = this.hopPreview.length > 0 ? this.hopPreview[this.hopPreview.length - 1]! : null;
    drawTileHighlights(ctx, actor?.nodeId ?? active.nodeId, destId, roofColor(active.id), this.time);
    if (actor && !actor.animator.busy && this.hopPreview.length === 0) drawLandingGoldRing(ctx, active.nodeId, this.time);
    ctx.save();
    ctx.strokeStyle = roofColor(active.id);
    ctx.globalAlpha = pulse;
    ctx.lineWidth = mapPx(3);
    ctx.beginPath();
    ctx.ellipse(land.x, land.y + mapPx(2), mapPx(20), mapPx(11), 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    if (this.showTurnMark && actor && !actor.animator.busy) {
      const bob = mapPx(6) * Math.sin(this.time * 6);
      ctx.save();
      ctx.fillStyle = "#F2B830";
      ctx.strokeStyle = "#2B1E17";
      ctx.lineWidth = mapPx(2);
      ctx.beginPath();
      ctx.moveTo(land.x, land.y - mapPx(78) + bob);
      ctx.lineTo(land.x - mapPx(12), land.y - mapPx(98) + bob);
      ctx.lineTo(land.x + mapPx(12), land.y - mapPx(98) + bob);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    if (this.walkLeft > 0 && actor) {
      const label = "剩" + this.walkLeft;
      ctx.save();
      ctx.font = wuxiaFont(mapPx(18));
      ctx.textAlign = "center";
      const w = ctx.measureText(label).width + mapPx(18);
      const y = actor.rig.y - actor.rig.jumpZ - mapPx(78);
      const x = actor.rig.x + mapPx(28);
      ctx.fillStyle = "#2B1E17";
      ctx.strokeStyle = "#FFF4C2";
      ctx.lineWidth = mapPx(3);
      ctx.beginPath();
      ctx.roundRect(x - w / 2, y - mapPx(18), w, mapPx(26), mapPx(8));
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#FFF8D6";
      ctx.fillText(label, x, y + 1);
      ctx.restore();
    }
    this.hopPreview.forEach((nodeId, index) => {
      const pos = nodeWorld(nodeId);
      ctx.save();
      ctx.fillStyle = "rgba(255, 213, 79, 0.88)";
      ctx.strokeStyle = "#7a4a12";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(pos.x, pos.y + 2, 14, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#2B1E17";
      const hopPx = screenFontPx(this.camera.scale, 14, 14);
      ctx.font = wuxiaFont(hopPx);
      ctx.textAlign = "center";
      ctx.fillText(String(index + 1), pos.x, pos.y - Math.max(10, hopPx * 0.7));
      ctx.restore();
    });
  }

  // Layered qi ribbons beneath a hero while they leap between tiles
  drawHopArc(ctx: CanvasRenderingContext2D, actor: ActorDraw): void {
    const x = actor.rig.x;
    const y = actor.rig.y;
    const lift = Math.max(12, actor.rig.jumpZ + 10);
    const pulse = 0.72 + Math.sin(this.time * 18) * 0.12;
    ctx.save();
    ctx.globalAlpha = pulse;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // Warm outer aura gives the jump a readable silhouette against the map.
    ctx.strokeStyle = "rgba(242, 184, 48, .34)";
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.moveTo(x - 27, y + 2);
    ctx.quadraticCurveTo(x, y - lift - 8, x + 27, y + 2);
    ctx.stroke();

    // Main flowing ribbon with a moving dash pattern.
    ctx.strokeStyle = "rgba(255, 239, 177, .96)";
    ctx.lineWidth = 3.2;
    ctx.setLineDash([7, 5]);
    ctx.lineDashOffset = -this.time * 28;
    ctx.beginPath();
    ctx.moveTo(x - 27, y + 2);
    ctx.quadraticCurveTo(x, y - lift - 8, x + 27, y + 2);
    ctx.stroke();

    // Jade inner accent suggests wuxia qi rather than a generic jump marker.
    ctx.setLineDash([]);
    ctx.strokeStyle = "rgba(128, 205, 166, .8)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x - 17, y + 3);
    ctx.quadraticCurveTo(x, y - lift + 2, x + 17, y + 3);
    ctx.stroke();

    // Two small travelling sparks make the motion feel continuous.
    for (let i = 0; i < 2; i++) {
      const t = (this.time * 1.7 + i * .5) % 1;
      const px = x - 27 + 54 * t;
      const py = y + 2 - Math.sin(t * Math.PI) * (lift + 8);
      ctx.globalAlpha = pulse * (1 - Math.abs(t - .5) * .7);
      ctx.fillStyle = i === 0 ? "#fff1bd" : "#9ee2c1";
      ctx.beginPath();
      ctx.arc(px, py, 2.2 + Math.sin(this.time * 12 + i) * .6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Depth-sort buildings and tokens together by anchor y
  drawSortedCast(ctx: CanvasRenderingContext2D, state: GameState): void {
    this.drawMonk(ctx);
    const draws: Array<{ y: number; paint: () => void }> = [];
    for (const lot of propertyLots(state)) {
      const fx = this.fx.builds.find((entry) => entry.nodeId === lot.nodeId);
      draws.push({
        y: lot.y,
        paint: () => drawOwnedBuilding(ctx, lot.nodeId, lot.owner, lot.level, this.time, fx),
      });
    }
    for (const player of state.players) {
      if (!player.alive) continue;
      const actor = this.actors.get(String(player.id));
      if (!actor) continue;
      draws.push({
        y: actor.rig.y,
        paint: () => {
          this.drawActor(ctx, actor, state, false);
          if (player.cloneTurns > 0) this.drawClone(ctx, actor);
        },
      });
    }
    draws.sort((a, b) => a.y - b.y);
    for (const item of draws) item.paint();
  }

  // Draw 扫地僧 on the town tiles
  drawMonk(ctx: CanvasRenderingContext2D): void {
    const img = getSaodiseng();
    const rig = this.monk.rig;
    drawTileShadow(ctx, rig.x, rig.y, 1);
    if (img) ctx.drawImage(img, rig.x - mapPx(20), rig.y - mapPx(52), mapPx(40), mapPx(52));
  }

  // Bobbing road 秘籍 and silver pouches
  drawRoadItems(ctx: CanvasRenderingContext2D, state: GameState): void {
    for (const drop of state.roadItems) {
      const pos = nodeWorld(drop.nodeId);
      const bob = Math.sin(this.time * 4 + pos.x) * mapPx(4);
      const pickup = getImage("/assets/board/pickup-scroll.webp") ?? getItemIcon(drop.itemId);
      ctx.save();
      ctx.shadowColor = "#f2b830";
      ctx.shadowBlur = 12;
      if (pickup) ctx.drawImage(pickup, pos.x - mapPx(16), pos.y - mapPx(46) + bob, mapPx(32), mapPx(32));
      ctx.restore();
    }
    for (const pouch of state.pouches) {
      const pos = nodeWorld(pouch.nodeId);
      const coin = getImage(yuanbaoStripUrl());
      const frame = Math.floor(this.time * 10) % 8;
      if (coin) ctx.drawImage(coin, frame * 64, 0, 64, 64, pos.x - mapPx(14), pos.y - mapPx(28), mapPx(28), mapPx(28));
    }
  }

  // Draw one foot-anchored hero on the golden tile
  drawActor(ctx: CanvasRenderingContext2D, actor: ActorDraw, state: GameState, monk: boolean): void {
    if (monk) return;
    const player = state.players[Number(actor.id)];
    if (!player) return;
    const offset = stackOffset(state, player.id);
    const walking = actor.animator.busy;
    const active = player.id === state.currentPlayer;
    let pose: Expression = player.expression;
    if ((this.heroPoseMs.get(player.id) ?? 0) > 0) pose = this.heroPose.get(player.id) ?? pose;
    else if (player.sleepTurns > 0 || player.jailTurns > 0 || actor.animator.isDizzy) pose = "dizzy";
    if (actor.rig.jumpZ > 2) this.drawHopArc(ctx, actor);
    const ring = roofColor(player.id);
    if (!drawHero4DirSprite(ctx, player.heroId, actor.rig, actor.faceDx, actor.faceDy, walking, pose, this.time, offset, active, ring)) {
      drawStandeeSprite(ctx, player.heroId, actor.rig, actor.faceDx, offset, active, this.time, ring);
    }
    drawNameFlag(ctx, actor.rig.x + offset.x, actor.rig.y + offset.y, player.name, ring);
    this.drawStatus(ctx, player, { ...actor.rig, x: actor.rig.x + offset.x, y: actor.rig.y + offset.y });
  }

  // Speech bubble above a hero while a reaction pose is showing
  drawGuojingBubble(ctx: CanvasRenderingContext2D, state: GameState): void {
    for (const hero of state.players) {
      const bubble = this.heroBubble.get(hero.id);
      if (!bubble || !hero.alive) continue;
      const actor = this.actors.get(String(hero.id));
      if (!actor) continue;
      const offset = stackOffset(state, hero.id);
      const x = actor.rig.x + offset.x;
      const y = actor.rig.y + offset.y - actor.rig.jumpZ - 96;
      ctx.save();
      const bubblePx = screenFontPx(this.camera.scale, 14, 16);
      ctx.font = wuxiaFont(bubblePx);
      ctx.textAlign = "center";
      const w = Math.max(64, ctx.measureText(bubble).width + 18);
      const boxH = Math.max(26, bubblePx + 10);
      ctx.fillStyle = "#fff8ea";
      ctx.strokeStyle = "#7a4a22";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(x - w / 2, y - boxH + 8, w, boxH, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#2b1e17";
      ctx.fillText(bubble, x, y);
      ctx.restore();
    }
  }

  // Chunky landing caption above the active hero
  drawLandPopup(ctx: CanvasRenderingContext2D, state: GameState): void {
    if (this.landPopupMs <= 0 || !this.landPopup) return;
    const actor = this.actors.get(String(state.currentPlayer));
    if (!actor) return;
    const x = actor.rig.x;
    const y = actor.rig.y - actor.rig.jumpZ - 118;
    ctx.save();
    ctx.font = wuxiaFont(18);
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
    if (img) ctx.drawImage(img, actor.rig.x + mapPx(14) - mapPx(18), actor.rig.y - mapPx(6) - mapPx(66), mapPx(36), mapPx(66));
    ctx.restore();
  }

  // Comic status badges above a hero
  drawStatus(ctx: CanvasRenderingContext2D, player: GameState["players"][number], rig: SpriteMotionState): void {
    const x = rig.x;
    const y = rig.y - rig.jumpZ - 82;
    if (player.jailTurns > 0) {
      ctx.save();
      ctx.strokeStyle = "#2B1E17";
      ctx.lineWidth = mapPx(3);
      ctx.strokeRect(x - mapPx(22), rig.y - mapPx(70), mapPx(44), mapPx(78));
      for (let bar = -14; bar <= 14; bar += 9) {
        ctx.beginPath();
        ctx.moveTo(x + mapPx(bar), rig.y - mapPx(70));
        ctx.lineTo(x + mapPx(bar), rig.y + mapPx(8));
        ctx.stroke();
      }
      ctx.fillStyle = "#D94436";
      ctx.fillRect(x + mapPx(16), y - mapPx(8), mapPx(22), mapPx(22));
      ctx.fillStyle = "#FFF8D6";
      ctx.font = wuxiaFont(mapPx(14));
      ctx.fillText("牢", x + mapPx(27), y + mapPx(8));
      ctx.restore();
    } else if (player.sleepTurns > 0) {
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
      ctx.font = wuxiaFont(14);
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
        ctx.drawImage(dust, frame * 64, 0, 64, 64, puff.x - 28, puff.y - 32, 56, 56);
      } else {
        ctx.save();
        ctx.globalAlpha = 1 - puff.age / 0.4;
        ctx.fillStyle = "rgba(214, 186, 132, 0.85)";
        ctx.beginPath();
        ctx.ellipse(puff.x, puff.y - 4, 16 + puff.age * 20, 7, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
    this.drawBursts(ctx);
    this.coins.draw(ctx);
    const yuanbao = getImage("/assets/props/fx-coin-fly.webp") ?? getImage(yuanbaoStripUrl());
    for (const coin of this.fx.coins) {
      ctx.save();
      ctx.translate(coin.x, coin.y);
      if (yuanbao) {
        if (yuanbao.width > 64) {
          const frame = Math.floor(coin.age * 16) % 8;
          ctx.drawImage(yuanbao, frame * 64, 0, 64, 64, -16, -16, 32, 32);
        } else {
          ctx.drawImage(yuanbao, -16, -16, 32, 32);
        }
      }
      ctx.restore();
    }
    for (const pop of this.fx.pops) {
      const t = pop.age;
      const scale = t < 0.12 ? 0.5 + (t / 0.12) * 0.75 : 1;
      ctx.save();
      ctx.translate(pop.x, pop.y - Math.min(42, t * 70));
      ctx.scale(scale, scale);
      ctx.font = wuxiaFont(22);
      ctx.textAlign = "center";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#2b1e17";
      ctx.strokeText(pop.text, 0, 0);
      ctx.fillStyle = pop.color;
      ctx.globalAlpha = t > 0.57 ? 1 - (t - 0.57) / 0.25 : 1;
      ctx.fillText(pop.text, 0, 0);
      ctx.restore();
    }
  }

  // Golden dragon sweep, ink slash, or petal burst
  drawBursts(ctx: CanvasRenderingContext2D): void {
    for (const burst of this.fx.bursts) {
      const t = Math.min(1, burst.age / 0.42);
      ctx.save();
      ctx.translate(burst.x, burst.y);
      ctx.scale(burst.facing, 1);
      ctx.globalAlpha = 1 - t;
      if (burst.kind === "dragon") {
        ctx.strokeStyle = "#F2B830";
        ctx.lineWidth = 5 - t * 2;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(-28, 10);
        ctx.quadraticCurveTo(-4, -26 - t * 10, 34 + t * 18, -6);
        ctx.stroke();
        ctx.strokeStyle = "#FFF3B0";
        ctx.lineWidth = 2;
        ctx.stroke();
      } else if (burst.kind === "ink") {
        ctx.strokeStyle = "rgba(28, 18, 14, 0.88)";
        ctx.lineWidth = 6 - t * 3;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(-26, 8);
        ctx.quadraticCurveTo(0, -18, 30, 4);
        ctx.stroke();
        for (let i = 0; i < 6; i++) {
          const a = -0.8 + i * 0.32;
          ctx.fillStyle = "rgba(244, 164, 184, 0.85)";
          ctx.beginPath();
          ctx.ellipse(Math.cos(a) * (12 + t * 22), Math.sin(a) * (8 + t * 16), 3.4, 1.8, a, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        ctx.strokeStyle = "#FFD54F";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, 10 + t * 26, -0.4, 2.4);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  // Nearest painted tile under a tap, or null when the touch missed the road
  hitNode(worldX: number, worldY: number): string | null {
    let best: string | null = null;
    let bestD = 30;
    for (const node of MAP_V2) {
      const pos = nodeWorld(node.id);
      const dist = Math.hypot(worldX - pos.x, worldY - pos.y);
      if (dist < bestD) {
        bestD = dist;
        best = node.id;
      }
    }
    return best;
  }

  // Remember the floating HUD rectangles the camera should keep clear
  setHudAvoid(avoid: HudAvoidRect[], canvasRect: HudAvoidRect): void {
    this.hudAvoid = avoid;
    this.canvasRect = canvasRect;
  }

  // Project a world point onto the current camera view
  worldToScreen(wx: number, wy: number, viewW: number, viewH: number): { x: number; y: number } {
    return {
      x: (wx - this.camera.x) * this.camera.scale + viewW / 2,
      y: (wy - this.camera.y) * this.camera.scale + viewH / 2,
    };
  }

  // Convert a canvas click into world coordinates
  screenToWorld(sx: number, sy: number, viewW: number, viewH: number): { x: number; y: number } {
    return {
      x: (sx - viewW / 2) / this.camera.scale + this.camera.x,
      y: (sy - viewH / 2) / this.camera.scale + this.camera.y,
    };
  }
}
