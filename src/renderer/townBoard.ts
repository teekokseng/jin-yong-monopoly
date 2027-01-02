import { V5_COLS, V5_DISTRICT_COLOR, V5_DISTRICT_NAMES, V5_HEIGHT, V5_ROWS, V5_UNIT, V5_WIDTH, v5Ground, v5PlotAnchor, v5Stops, v5WorldPoint } from "../data/boardV5.ts";
import { MAP_V2, nodeById, type DistrictId } from "../data/mapV2.ts";
import { buyCost, computeToll, propertyAt } from "../engine/characters.ts";
import type { GameEvent, GameState } from "../engine/types.ts";
import { mapPx } from "../ui/layoutMode.ts";
import { nodeWorld, roofColor } from "../world/tilemap.ts";
import { getImage, getItemIcon, yuanbaoStripUrl } from "./assetLoader.ts";
import { hudInsetsFromRects } from "./camera.ts";
import { clampDt } from "./motionRig.ts";
import { cornerYaw, projectTown, screenDir, turnBetween, unprojectTown, yawForWalk, type TownView } from "./town3d/projection.ts";
import type { CastLook, GroundRing, Silk } from "./town3d/cast.ts";
import type { Gesture } from "./town3d/hero3d.ts";
import type { PlotLook, RoadThing, Town3D } from "./town3d/scene.ts";
import { drawNameFlag } from "./heroSprite.ts";
import { WorldBoard } from "./worldBoard.ts";
import { wuxiaFont } from "./wuxiaFont.ts";

export type CameraTurn = "auto" | "fixed";

const TURN_KEY = "jy_camera_turn";
const PITCH_PLAY = 0.76;
const PITCH_OVERVIEW = 1.0;
const HERO_SIZE = 1.34;

// Places on a shared tile, in units across and toward the viewer: whoever acts stands in front
function standOn(state: GameState, seat: number): { across: number; toward: number } {
  const me = state.players[seat]!;
  const mates = state.players.filter((other) => other.alive && other.nodeId === me.nodeId && other.zone === me.zone);
  if (mates.length < 2) return { across: 0, toward: 0 };
  const lead = mates.find((other) => other.id === state.currentPlayer) ?? mates[0]!;
  if (lead.id === seat) return { across: 0, toward: 46 };
  const rest = mates.filter((other) => other.id !== lead.id);
  const i = rest.findIndex((other) => other.id === seat);
  if (rest.length === 1) return { across: 92, toward: -18 };
  // Three companions fan left, back, and right so four faces stay apart
  const slots = [
    { across: -128, toward: -10 },
    { across: 0, toward: -68 },
    { across: 128, toward: -10 },
  ];
  return slots[i] ?? { across: 0, toward: -40 };
}

interface Obstacle {
  id: string;
  x: number;
  y: number;
  half: number;
  height: number;
}

// Board on the street map: a 3D town behind the same heroes, effects and event timing
export class TownBoard extends WorldBoard {
  yaw = cornerYaw(1);
  yawWant = cornerYaw(1);
  pitch = PITCH_PLAY;
  turnMode: CameraTurn = "auto";
  town: Town3D | null = null;
  // True when this device cannot draw 3D; the same map is then drawn flat
  flat = false;
  shiftX = 0;
  // Panels floating over the map, in window pixels; signs keep clear of them
  // Seat whose prices the signs show: the person playing, never the computer on the move
  viewSeat = 0;
  // Tiles the player may end on while choosing a road
  forkEnds: string[] = [];
  signAvoid: Array<{ left: number; top: number; right: number; bottom: number }> = [];
  shiftY = 0;
  private shownPlots = new Map<string, PlotLook>();
  private closeUp = { x: 0, y: 0, left: 0 };
  private walkFaced = false;
  private wasOverview = false;
  private streetYaw = 0;
  private flips = new Map<string, number>();
  private windowStart = 0;
  private windowFrames = 0;
  private slowWindows = 0;
  private quality = 1;
  private obstacles: Obstacle[] = [];
  private sprites = new Map<string, HTMLCanvasElement>();
  private placed = false;
  // Where each walker is heading and how far it stands off a shared tile
  private strides = new Map<string, { x: number; y: number; heading: number; still: number; ox: number; oy: number; }>();
  private hoops: GroundRing[] = [];
  private heroSize = HERO_SIZE;

  constructor() {
    super();
    try {
      if (localStorage.getItem(TURN_KEY) === "fixed") this.turnMode = "fixed";
    } catch {
      // Storage can be blocked; the camera then keeps its default
    }
  }

  // Load the 3D town behind the overlay canvas; returns a cleanup
  attach(canvas: HTMLCanvasElement, onReady: () => void = () => undefined): () => void {
    let closed = false;
    void import("./town3d/scene.ts")
      .then(({ Town3D }) => {
        if (closed) return;
        this.town = new Town3D(canvas);
        this.obstacles = this.town.obstacles();
        this.placed = false;
        onReady();
      })
      .catch((error: unknown) => {
        console.warn("3D town unavailable, drawing the flat map", error);
        this.flat = true;
      });
    const lost = (event: Event) => {
      event.preventDefault();
      this.town = null;
      this.flat = true;
    };
    canvas.addEventListener("webglcontextlost", lost);
    return () => {
      closed = true;
      canvas.removeEventListener("webglcontextlost", lost);
      this.town?.dispose();
      this.town = null;
    };
  }

  // ---------------------------------------------------------------- camera

  view(viewW = this.viewW, viewH = this.viewH): TownView {
    return { x: this.camera.x, y: this.camera.y, scale: this.camera.scale, yaw: this.yaw, pitch: this.pitch, width: viewW, height: viewH, shiftX: this.shiftX, shiftY: this.shiftY };
  }

  // Quarter turn by button or key; the player's choice then stays put
  turnBy(quarters: number): void {
    if (this.camera.overview) {
      this.yawWant += (quarters * Math.PI) / 2;
      return;
    }
    const corner = Math.round((this.yawWant + Math.PI / 4) / (Math.PI / 2)) + quarters;
    this.yawWant = cornerYaw(corner);
    this.setTurnMode("fixed");
  }

  // Free turn from a twist or a right-button drag
  twistBy(radians: number): void {
    this.yaw += radians;
    this.yawWant = this.yaw;
    if (this.turnMode !== "fixed") this.setTurnMode("fixed");
  }

  setTurnMode(mode: CameraTurn): void {
    this.turnMode = mode;
    try {
      localStorage.setItem(TURN_KEY, mode);
    } catch {
      // Keep the choice for this match only
    }
  }

  // Scale that shows ordinary play or the whole town
  private wantScale(viewW: number, viewH: number): number {
    if (this.camera.overview) {
      const c = Math.abs(Math.cos(this.yawWant));
      const s = Math.abs(Math.sin(this.yawWant));
      const w = V5_UNIT * 16.6;
      const h = V5_UNIT * 12.4;
      return Math.min((viewW * 0.97) / (w * c + h * s), (viewH * (viewW > viewH ? 0.84 : 0.9)) / ((w * s + h * c) * Math.sin(PITCH_OVERVIEW))) * this.camera.zoomMul;
    }
    const portrait = viewH > viewW;
    const base = portrait ? viewW / (4.9 * V5_UNIT) : Math.min(viewW / (8.6 * V5_UNIT), viewH / (5.1 * V5_UNIT));
    return Math.max(0.5, Math.min(1.35, base)) * this.camera.zoomMul;
  }

  override refitView(viewW: number, viewH: number): void {
    this.viewW = viewW;
    this.viewH = viewH;
    this.camera.scale = this.wantScale(viewW, viewH);
    this.camera.zoom = this.camera.scale;
  }

  // The whole town is seen square on, with its long side along the long side of the screen
  private frameOverview(viewW: number, viewH: number): void {
    const on = this.camera.overview;
    if (on === this.wasOverview) return;
    this.wasOverview = on;
    if (on) {
      this.streetYaw = this.yawWant;
      const tall = viewH > viewW;
      const quarter = Math.round((this.yawWant - (tall ? Math.PI / 2 : 0)) / Math.PI);
      this.yawWant = quarter * Math.PI + (tall ? Math.PI / 2 : 0);
    } else this.yawWant = this.streetYaw;
  }

  // Follow the hero, look a little ahead on a walk, and push in on a new building
  override tickCamera(state: GameState, dtRaw: number, viewW: number, viewH: number): void {
    const dt = Math.min(dtRaw, 0.05);
    this.frameOverview(viewW, viewH);
    const cam = this.camera;
    const actor = this.actors.get(String(this.followSeat)) ?? this.actors.get(String(state.currentPlayer));
    if (!cam.peeking && !cam.overview) {
      cam.idleSec += dt;
      if (cam.idleSec > 1.8) {
        const back = 1 - Math.exp(-dt / 0.25);
        cam.dragX -= cam.dragX * back;
        cam.dragY -= cam.dragY * back;
        cam.zoomMul += (1 - cam.zoomMul) * back;
        if (Math.hypot(cam.dragX, cam.dragY) < 0.5) cam.dragX = cam.dragY = 0;
        if (Math.abs(cam.zoomMul - 1) < 0.01) cam.zoomMul = 1;
      }
    } else cam.idleSec = 0;
    let x = actor?.rig.x ?? cam.x;
    let y = actor?.rig.y ?? cam.y;
    let scale = this.wantScale(viewW, viewH);
    if (cam.overview) {
      const mid = v5Ground(7.1, 4.6);
      x = mid.x;
      y = mid.y;
    } else {
      const ahead = this.hopPreview.length ? nodeWorld(this.hopPreview[Math.min(2, this.hopPreview.length - 1)]!) : null;
      if (ahead) {
        x += (ahead.x - x) * 0.35;
        y += (ahead.y - y) * 0.35;
      } else if (actor) {
        // At rest, lean toward the plot so its building and sign are in frame
        const lot = v5PlotAnchor(actor.nodeId);
        if (lot) {
          x += (lot.x - x) * 0.3;
          y += (lot.y - y) * 0.3;
        }
      }
      if (actor && nodeById(actor.nodeId).zone === "main") {
        // On the outer streets, look into town rather than over the wall
        const west = v5Ground(1.4, 1.6);
        const east = v5Ground(11.6, 7.4);
        x = Math.min(east.x, Math.max(west.x, x)) * 0.62 + x * 0.38;
        y = Math.min(east.y, Math.max(west.y, y)) * 0.62 + y * 0.38;
      }
      if (this.closeUp.left > 0) {
        this.closeUp.left -= dt * this.speed;
        x += (this.closeUp.x - x) * 0.7;
        y += (this.closeUp.y - y) * 0.7;
        scale *= 1.22;
      }
    }
    x = Math.min(V5_WIDTH + 40, Math.max(-60, x + cam.dragX));
    y = Math.min(V5_HEIGHT + 40, Math.max(-60, y + cam.dragY));
    const insets = cam.overview ? { left: 0, top: 0, right: 0, bottom: 60 } : hudInsetsFromRects(this.canvasRect, this.hudAvoid);
    const wantX = (Math.min(insets.left, viewW * 0.3) - Math.min(insets.right, viewW * 0.3)) / 2;
    const wantY = (Math.min(insets.top, viewH * 0.3) - Math.min(insets.bottom, viewH * 0.3)) / 2 + (cam.overview ? 0 : viewH * 0.03);
    const pitch = cam.overview ? PITCH_OVERVIEW : PITCH_PLAY;
    // First frame lands in place instead of flying across the map
    const ease = (rate: number) => (this.placed ? 1 - Math.exp(-dt * rate) : 1);
    const pan = ease(cam.peeking ? 18 : 5.5);
    cam.x += (x - cam.x) * pan;
    cam.y += (y - cam.y) * pan;
    cam.scale += (scale - cam.scale) * ease(cam.peeking ? 14 : 5);
    this.shiftX += (wantX - this.shiftX) * ease(5);
    this.shiftY += (wantY - this.shiftY) * ease(5);
    this.pitch += (pitch - this.pitch) * ease(5);
    const turn = this.yawWant - this.yaw;
    this.yaw = Math.abs(turn) < 0.003 ? this.yawWant : this.yaw + turn * ease(4.2);
    cam.flyT = Math.max(0, cam.flyT - dt);
    cam.zoom = cam.scale;
    this.placed = true;
  }

  override flyToSeat(seat: number): void {
    if (this.followSeat === seat && this.followLock === seat) return;
    this.followSeat = seat;
    this.followLock = seat;
    this.camera.flyT = 0.3;
  }

  override panBy(dx: number, dy: number): void {
    const cam = this.camera;
    const across = dx / cam.scale;
    const toward = dy / (cam.scale * Math.sin(this.pitch));
    const s = Math.sin(this.yaw);
    const c = Math.cos(this.yaw);
    cam.dragX = Math.max(-1800, Math.min(1800, cam.dragX - (across * c + toward * s)));
    cam.dragY = Math.max(-1800, Math.min(1800, cam.dragY - (-across * s + toward * c)));
    cam.idleSec = 0;
  }

  override pinchTo(mul: number): void {
    this.camera.zoomMul = Math.max(this.camera.overview ? 0.9 : 0.5, Math.min(this.camera.overview ? 3 : 1.9, mul));
    this.camera.idleSec = 0;
  }

  override worldToScreen(wx: number, wy: number, viewW: number, viewH: number): { x: number; y: number } {
    return projectTown(this.view(viewW, viewH), wx, wy);
  }

  override screenToWorld(sx: number, sy: number, viewW: number, viewH: number): { x: number; y: number } {
    return unprojectTown(this.view(viewW, viewH), sx, sy);
  }

  override heroScreenPoint(canvas: { left: number; top: number; width: number; height: number }, playerId: number): { x: number; y: number } | null {
    const actor = this.actors.get(String(playerId));
    if (!actor) return null;
    const p = projectTown(this.view(canvas.width, canvas.height), actor.rig.x, actor.rig.y, actor.rig.jumpZ);
    return { x: canvas.left + p.x, y: canvas.top + p.y };
  }

  override landingCameraReady(state: GameState): boolean {
    if (!this.heroOnLandingTile(state) || this.camera.flyT > 0 || this.camera.peeking || this.closeUp.left > 0) return false;
    if (Math.abs(this.yawWant - this.yaw) > 0.05 || this.camMovePx > 1.6 || this.camScaleDelta > 0.01) return false;
    const player = state.players[state.currentPlayer];
    if (!player) return false;
    const tile = nodeWorld(player.nodeId);
    const p = this.worldToScreen(tile.x, tile.y, this.viewW, this.viewH);
    return p.x > 12 && p.x < this.viewW - 12 && p.y > 44 && p.y < this.viewH - 12;
  }

  override forkSpot(nodeId: string, viewW: number, viewH: number): { x: number; y: number } {
    const p = nodeWorld(nodeId);
    return this.worldToScreen(p.x, p.y, viewW, viewH);
  }

  // Tile under a tap: the building itself, its plot, or the stone
  override tapNode(sx: number, sy: number, viewW: number, viewH: number): string | null {
    const view = this.view(viewW, viewH);
    const ground = unprojectTown(view, sx, sy);
    for (const node of MAP_V2) {
      const p = v5WorldPoint(node.id);
      if (p && Math.hypot(p.x - ground.x, p.y - ground.y) < V5_UNIT * 0.4) return node.id;
    }
    let best: string | null = null;
    let near = Infinity;
    for (const stop of v5Stops()) {
      const lot = v5PlotAnchor(stop.id);
      if (!lot) continue;
      const foot = projectTown(view, lot.x, lot.y);
      const top = projectTown(view, lot.x, lot.y, this.town?.heightAt(stop.id) ?? 40);
      if (Math.abs(sx - foot.x) > 52 * foot.k || sy > foot.y + 34 * foot.k || sy < top.y - 8) continue;
      if (foot.depth < near) {
        near = foot.depth;
        best = stop.id;
      }
    }
    return best;
  }

  // ---------------------------------------------------------------- presentation

  override setWalkPreview(nodes: string[]): void {
    super.setWalkPreview(nodes);
    if (!nodes.length) {
      this.walkFaced = false;
      return;
    }
    if (this.walkFaced) return;
    this.walkFaced = true;
    if (this.turnMode !== "auto" || this.camera.overview) return;
    const actor = this.actors.get(String(this.followSeat));
    if (!actor) return;
    const end = nodeWorld(nodes[nodes.length - 1]!);
    this.yawWant = yawForWalk(this.yawWant, end.x - actor.rig.x, end.y - actor.rig.y);
  }

  override settlePresentation(state: GameState): void {
    super.settlePresentation(state);
    for (const prop of state.properties) this.shownPlots.set(prop.nodeId, { nodeId: prop.nodeId, owner: prop.owner, level: prop.owner === null ? 0 : Math.max(1, prop.level) });
  }

  // Buildings change when their event plays, not the moment the rules decide
  override presentEvent(state: GameState, event: GameEvent): void {
    super.presentEvent(state, event);
    this.watchDamage(state, event);
    const move: Gesture | null = event.type === "dice_roll" ? "throw" : event.type === "item_cast" || event.type === "reverse_rent" || event.type === "parry_win" ? "strike" : event.type === "pay_toll" || event.type === "parry_miss" || event.type === "jail" ? "recoil" : null;
    // Lean in on the viewer's own trick while it is thrown
    const caster = event.type === "item_cast" && event.playerId === this.viewSeat && this.closeUp.left <= 0 ? this.actors.get(String(event.playerId)) : undefined;
    if (caster) this.closeUp = { x: caster.rig.x, y: caster.rig.y, left: 1 };
    if (move && event.playerId !== undefined) this.town?.cast.gesture(String(event.playerId), move);
    if (!event.nodeId) return;
    const prop = propertyAt(state, event.nodeId);
    if (prop) this.shownPlots.set(prop.nodeId, { nodeId: prop.nodeId, owner: prop.owner, level: prop.owner === null ? 0 : Math.max(1, prop.level) });
  }

  // A building knocked down by a trick is shown where it stands, not only written in the log
  private watchDamage(state: GameState, event: GameEvent): void {
    if (event.type !== "item_cast") return;
    for (const prop of state.properties) {
      const shown = this.shownPlots.get(prop.nodeId);
      const level = prop.owner === null ? 0 : Math.max(1, prop.level);
      if (!shown || shown.owner === null || (prop.owner !== null && level >= shown.level)) continue;
      const lot = v5PlotAnchor(prop.nodeId);
      if (!lot) continue;
      this.closeUp = { x: lot.x, y: lot.y, left: 1.5 };
      this.shownPlots.set(prop.nodeId, { nodeId: prop.nodeId, owner: prop.owner, level });
      this.fx.shake = 0.14;
      this.fx.pops.push({ x: lot.x, y: lot.y - 20, text: nodeById(prop.nodeId).name + (prop.owner === null ? " 被毁" : " 降到" + level + "级"), color: "#FF8A7A", age: 0 });
      for (const [ox, oy] of [[-40, 30], [40, 30], [0, 44], [-30, -20], [34, -14]] as const) this.fx.dust.push({ x: lot.x + ox, y: lot.y + oy, age: 0, size: 1.6 });
    }
  }

  // A close-up finishes before the next thing happens
  override isAnimating(): boolean {
    return super.isAnimating() || this.closeUp.left > 0.25;
  }

  override noteBuild(state: GameState, event: GameEvent): void {
    super.noteBuild(state, event);
    if ((event.type !== "buy_land" && event.type !== "upgrade_land" && event.type !== "build_day") || !event.nodeId) return;
    const lot = v5PlotAnchor(event.nodeId);
    if (!lot) return;
    // On building day the camera visits the player's own plot
    if (event.type !== "build_day" || event.playerId === this.viewSeat) this.closeUp = { x: lot.x, y: lot.y, left: event.type === "build_day" ? 1.6 : 0.95 };
    for (const [ox, oy] of [[-40, 30], [40, 30], [0, 44], [-30, -20], [34, -14]] as const) this.fx.dust.push({ x: lot.x + ox, y: lot.y + oy, age: -Math.random() * 0.12, size: 1.3 });
  }

  // Coins fly in screen space toward the purse in the top strip
  override spawnCoins(x: number, y: number, amount: number, playerId: number, label?: string): void {
    const from = this.pinned(x, y, 30);
    const s = this.camera.scale;
    this.coins.spawn(from, { x: (this.viewW * (0.1 + playerId * 0.14)) / s, y: 24 / s }, amount, label);
  }

  override noteRentCoins(state: GameState, event: GameEvent): void {
    if (event.type !== "pay_toll" || !event.nodeId) return;
    const prop = propertyAt(state, event.nodeId);
    if (!prop || prop.owner === null) return;
    const land = nodeWorld(event.nodeId);
    const lot = v5PlotAnchor(event.nodeId) ?? land;
    const from = this.pinned(land.x, land.y, 40);
    const to = this.pinned(lot.x, lot.y, 60);
    for (let i = 0; i < 9; i++) {
      this.fx.coins.push({ x: from.x, y: from.y, vx: (Math.random() - 0.5) * 120, vy: -190 - Math.random() * 110, age: -i * 0.03, tx: to.x, ty: to.y, spin: i });
    }
  }

  override tickAfterglow(actor: Parameters<WorldBoard["tickAfterglow"]>[0], dt: number): void {
    // Track the silk on the ground plus a height, so it bends correctly as the view turns
    super.tickAfterglow(actor, dt);
    const last = actor.ribbon[actor.ribbon.length - 1] as { x: number; y: number; age: number; up?: number } | undefined;
    if (last && last.up === undefined) {
      last.up = actor.rig.jumpZ + mapPx(24);
      last.y = actor.rig.y;
    }
  }

  // ---------------------------------------------------------------- drawing

  // Deed picture of the real building, or nothing before 3D has loaded
  deedPicture(nodeId: string, owner: number | null, level: number): string | null {
    if (!nodeById(nodeId).district) return null;
    return this.town?.picture({ nodeId, owner, level }) ?? null;
  }

  // Ground point in overlay units: screen pixels divided by the play scale
  private pinned(x: number, y: number, up = 0): { x: number; y: number } {
    const p = projectTown(this.view(), x, y, up);
    return { x: p.x / this.camera.scale, y: p.y / this.camera.scale };
  }

  override draw(ctx: CanvasRenderingContext2D, state: GameState, viewW: number, viewH: number): void {
    const view = this.view(viewW, viewH);
    ctx.clearRect(0, 0, viewW, viewH);
    // Rings go into the 3D scene first, so they lie under everybody's feet
    this.hoops = [];
    if (this.town) this.drawTileRings(ctx, state, view);
    this.drawGround(ctx, state, view);
    const s = this.camera.scale;
    ctx.save();
    const jolt = Math.min(1, this.fx.shake / 0.14) * 5;
    ctx.translate(jolt * Math.sin(this.time * 71), jolt * Math.sin(this.time * 97 + 1.3));
    if (!this.town) this.drawTileRings(ctx, state, view);
    if (this.camera.overview) this.drawStreetNames(ctx, view);
    else this.drawSigns(ctx, state, view);
    ctx.scale(s, s);
    this.onScreen(state, () => {
      if (!this.town) {
        this.drawTouchdownRings(ctx);
        this.drawRibbons(ctx, state);
      }
      this.drawCast(ctx, state);
      this.drawTurnMark(ctx, state);
      this.drawStepBadge(ctx, state);
      if (this.landPopupMs <= 0 && !this.fx.pops.length) this.drawGuojingBubble(ctx, state);
      this.drawLandPopup(ctx, state);
      this.drawFx(ctx);
    });
    ctx.restore();
  }

  // Send the live state to the 3D town, or draw the same map flat
  private drawGround(ctx: CanvasRenderingContext2D, state: GameState, view: TownView): void {
    if (!this.town) {
      this.drawFlatTown(ctx, state, view);
      return;
    }
    const moving = state.players[state.currentPlayer];
    if (moving && !moving.isAI) this.viewSeat = moving.id;
    else if (state.players[this.viewSeat]?.isAI) this.viewSeat = state.players.find((seat) => !seat.isAI)?.id ?? 0;
    const viewer = state.players[this.viewSeat]!;
    this.town.syncPlots([...this.shownPlots.values()].map((plot) => (plot.owner === null ? { ...plot, price: buyCost(viewer, nodeById(plot.nodeId).basePrice ?? 0) } : plot)), this.time, this.time < 0.5);
    this.town.syncCoins(this.shownCoins ?? state.coins ?? [], this.time);
    this.town.syncThings(this.roadThings(state), this.time);
    this.town.fade(this.hiddenBy(view));
    this.placeCast(state);
    this.town.render(view, this.time);
    this.watchSpeed();
  }

  // Count real frames in two-second windows: first lower the sharpness, then give up on 3D
  private watchSpeed(): void {
    const now = performance.now();
    this.windowFrames += 1;
    const span = now - this.windowStart;
    if (span < 2000) return;
    const rate = (this.windowFrames * 1000) / span;
    this.windowStart = now;
    this.windowFrames = 0;
    // A gap longer than the window means the page was hidden, not slow
    this.slowWindows = rate < 34 && span < 2600 && !document.hidden ? this.slowWindows + 1 : 0;
    if (this.slowWindows < 2) return;
    this.slowWindows = 0;
    if (this.quality > 0.5) {
      this.quality -= 0.25;
      this.town?.setQuality(this.quality);
    } else if (rate < 14) {
      this.town?.dispose();
      this.town = null;
      this.flat = true;
    }
  }

  // Pictures lying on the road: scrolls, pouches and the roadblock
  private roadThings(state: GameState): RoadThing[] {
    const list: RoadThing[] = [];
    for (const drop of state.roadItems) {
      const image = getImage("/assets/board/pickup-scroll.webp") ?? getItemIcon(drop.itemId);
      if (image) list.push({ key: "scroll" + drop.nodeId, nodeId: drop.nodeId, image, size: 54 });
    }
    if (state.pouches.length) {
      const strip = getImage(yuanbaoStripUrl());
      if (strip && !this.sprites.has("ingot")) {
        const cell = document.createElement("canvas");
        cell.width = cell.height = 64;
        cell.getContext("2d")!.drawImage(strip, 0, 0, 64, 64, 0, 0, 64, 64);
        this.sprites.set("ingot", cell);
      }
      const image = this.sprites.get("ingot");
      if (image) for (const pouch of state.pouches) list.push({ key: "pouch" + pouch.nodeId, nodeId: pouch.nodeId, image, size: 46 });
    }
    const block = state.roadblockNode ? getImage("/assets/board/pickup-roadblock.webp") : null;
    if (block) list.push({ key: "block" + state.roadblockNode, nodeId: state.roadblockNode!, image: block, size: 62 });
    return list;
  }

  // Buildings that currently cover a hero from this side
  private hiddenBy(view: TownView): Set<string> {
    const ids = new Set<string>();
    if (this.camera.overview) return ids;
    const heroes = [...this.actors.values()].map((actor) => projectTown(view, actor.rig.x, actor.rig.y));
    // The road being walked or chosen matters as much as the heroes on it
    for (const id of [...this.hopPreview, ...this.forkEnds]) {
      const at = nodeWorld(id);
      heroes.push(projectTown(view, at.x, at.y));
    }
    const seen = heroes.filter((p) => p.x > -40 && p.x < view.width + 40 && p.y > -40 && p.y < view.height + 90);
    for (const item of this.obstacles) {
      const height = item.id.startsWith("big:") ? item.height : this.town?.heightAt(item.id) ?? 0;
      if (height < 50) continue;
      const foot = projectTown(view, item.x, item.y);
      const top = projectTown(view, item.x, item.y, height);
      const half = item.half * foot.k;
      if (seen.some((hero) => hero.depth > foot.depth + 20 && Math.abs(hero.x - foot.x) < half + 18 * hero.k && hero.y - 78 * hero.k < foot.y && hero.y > top.y + 8)) ids.add(item.id);
    }
    return ids;
  }

  // Swap ground positions for overlay positions while the shared drawing code runs
  private onScreen(state: GameState, paint: () => void): void {
    const undo: Array<() => void> = [];
    const actors = [...this.actors.values(), this.monk];
    for (const actor of actors) {
      const keep = { rig: { ...actor.rig }, dx: actor.faceDx, dy: actor.faceDy, ribbon: actor.ribbon, ghosts: actor.ghosts };
      const face = screenDir(this.yaw, actor.faceDx, actor.faceDy);
      const want = face.x >= 0 ? 1 : -1;
      const now = this.flips.get(actor.id) ?? want;
      const flip = now + (want - now) * 0.25;
      this.flips.set(actor.id, flip);
      const at = this.pinned(actor.rig.x, actor.rig.y);
      if (actor.rig.facing !== want) actor.rig.bend = -actor.rig.bend;
      Object.assign(actor.rig, at, { facing: want, flipScaleX: flip });
      actor.faceDx = face.x;
      actor.faceDy = face.y;
      actor.ribbon = actor.ribbon.map((point) => ({ ...this.pinned(point.x, point.y, (point as { up?: number }).up ?? 0), age: point.age }));
      actor.ghosts = actor.ghosts.map((ghost) => ({ ...ghost, faceDx: face.x, faceDy: face.y, rig: { ...ghost.rig, ...this.pinned(ghost.rig.x, ghost.rig.y), facing: want, flipScaleX: flip } }));
      undo.push(() => {
        Object.assign(actor.rig, keep.rig);
        actor.faceDx = keep.dx;
        actor.faceDy = keep.dy;
        actor.ribbon = keep.ribbon;
        actor.ghosts = keep.ghosts;
      });
    }
    const fx = this.fx;
    this.fx = {
      ...fx,
      dust: fx.dust.filter((puff) => puff.age >= 0).map((puff) => ({ ...puff, ...this.pinned(puff.x, puff.y) })),
      rings: fx.rings.map((ring) => ({ ...ring, ...this.pinned(ring.x, ring.y) })),
      // Money waits above the tile name instead of printing over it
      pops: fx.pops.map((pop) => ({ ...pop, ...this.pinned(pop.x, pop.y + 36, this.landPopupMs > 0 ? 176 : 146) })),
      bursts: fx.bursts.map((burst) => ({ ...burst, ...this.pinned(burst.x, burst.y + 18, 30) })),
      sparks: fx.sparks.map((spark) => ({ ...spark, ...this.pinned(spark.x, spark.y, 42) })),
      coins: fx.coins.filter((coin) => coin.age >= 0),
    };
    try {
      paint();
    } finally {
      this.fx = fx;
      for (const back of undo) back();
    }
    void state;
  }

  // Send every walker to the 3D scene with its true direction of travel
  private placeCast(state: GameState): void {
    const looks: CastLook[] = [];
    const silks: Silk[] = [];
    this.heroSize += ((this.camera.overview ? HERO_SIZE * 1.9 : HERO_SIZE) - this.heroSize) * 0.12;
    for (const actor of [...this.actors.values(), this.monk]) {
      const monk = actor === this.monk;
      const player = monk ? undefined : state.players[Number(actor.id)];
      if (!monk && !player?.alive) continue;
      const { rig, animator } = actor;
      let stride = this.strides.get(actor.id);
      if (!stride) {
        stride = { x: rig.x, y: rig.y, heading: this.yaw + (Number(actor.id) % 2 ? -0.7 : 0.7), still: 1, ox: 0, oy: 0 };
        this.strides.set(actor.id, stride);
      }
      const dx = rig.x - stride.x;
      const dy = rig.y - stride.y;
      const moved = Math.hypot(dx, dy);
      if (moved > 0.25) {
        if (moved < 120 && animator.walking) stride.heading = Math.atan2(dx, dy);
        stride.x = rig.x;
        stride.y = rig.y;
      }
      const walking = animator.walking;
      stride.still = walking ? 0 : stride.still + 1 / Math.max(20, this.fps);
      // Everyone stops facing the way they were going; only the monk watches the player
      const heading = monk && stride.still > 0.16 ? this.yaw + 0.5 : stride.heading;
      const { across, toward } = player && !walking ? standOn(state, player.id) : { across: 0, toward: 0 };
      const s = Math.sin(this.yaw);
      const c = Math.cos(this.yaw);
      stride.ox += (across * c + toward * s - stride.ox) * 0.28;
      stride.oy += (-across * s + toward * c - stride.oy) * 0.28;
      const live = player ? ((this.heroPoseMs.get(player.id) ?? 0) > 0 ? this.heroPose.get(player.id) : undefined) : undefined;
      const mood = !player ? "idle" : live ?? (player.sleepTurns > 0 || player.jailTurns > 0 || animator.isDizzy ? "dizzy" : player.expression);
      const look: CastLook = {
        key: actor.id,
        id: (monk ? "saodiseng" : player!.heroId) as CastLook["id"],
        x: rig.x + stride.ox,
        y: rig.y + stride.oy,
        floor: 7.2,
        up: rig.jumpZ * 1.25,
        heading,
        walking,
        gait: rig.gait,
        leaping: animator.leaping,
        gliding: animator.flyCloud && walking,
        mood: mood ?? "idle",
        size: monk ? this.heroSize * 0.92 : this.heroSize,
        squashX: rig.scaleX,
        squashY: rig.scaleY,
        shown: rig.alpha,
        glow: monk ? "#8A6A3C" : roofColor(Number(actor.id)),
      };
      looks.push(look);
      if (player && player.cloneTurns > 0) {
        looks.push({ ...look, key: actor.id + "twin", x: look.x + 34 * c - 12 * s, y: look.y - 34 * s - 12 * c, ghost: true, glow: undefined });
      }
      if (player) {
        silks.push({
          key: actor.id,
          color: roofColor(player.id),
          points: actor.ribbon.map((point) => ({ x: point.x, y: point.y, up: ((point as { up?: number }).up ?? 24) * 1.25 + 10, fade: Math.max(0, 1 - point.age / 0.55) })),
        });
        if (!walking) this.hoops.push({ x: look.x, y: look.y, r: 20, width: 4.5, color: roofColor(player.id), alpha: player.id === state.currentPlayer ? 0.95 : 0.7 });
      }
    }
    for (const ring of this.fx.rings) {
      const t = ring.age / 0.5;
      const grow = 1 - Math.pow(1 - t, 3);
      this.hoops.push({ x: ring.x, y: ring.y, r: 18 + 44 * grow, width: 9 * (1 - t) + 1, color: ring.color, alpha: (1 - t) * 0.85 });
      this.hoops.push({ x: ring.x, y: ring.y, r: 13 + 34 * grow, width: 4 * (1 - t) + 0.5, color: "#FFF6D0", alpha: (1 - t) * 0.85 });
    }
    this.town!.cast.lens = { yaw: this.yaw, pitch: this.pitch };
    this.town!.cast.sync(looks, this.time);
    this.town!.cast.drawRings(this.hoops);
    this.town!.cast.drawSilks(silks, this.time);
  }

  // With 3D heroes the overlay only carries name flags and status marks
  override drawActor(ctx: CanvasRenderingContext2D, actor: Parameters<WorldBoard["drawActor"]>[1], state: GameState, monk: boolean): void {
    if (!this.town) {
      super.drawActor(ctx, actor, state, monk);
      return;
    }
    const player = state.players[Number(actor.id)];
    if (!player || monk || this.camera.overview) return;
    const stride = this.strides.get(actor.id);
    const base = this.strides.has(actor.id) ? this.pinned(stride!.x + stride!.ox, stride!.y + stride!.oy) : actor.rig;
    const active = player.id === state.currentPlayer;
    if (!actor.animator.walking && (active || Math.hypot(stride?.ox ?? 0, stride?.oy ?? 0) < 30)) drawNameFlag(ctx, base.x, base.y + mapPx(4), player.name, roofColor(player.id));
    this.drawStatus(ctx, player, { ...actor.rig, x: base.x, y: base.y });
  }

  // Places walked past stay silent; only where the walk ends is announced
  override drawLandPopup(ctx: CanvasRenderingContext2D, state: GameState): void {
    const end = this.hopPreview[this.hopPreview.length - 1];
    if (end && nodeById(end).name !== this.landPopup) return;
    super.drawLandPopup(ctx, state);
  }

  override drawMonk(ctx: CanvasRenderingContext2D): void {
    if (!this.town) super.drawMonk(ctx);
  }

  override drawClone(ctx: CanvasRenderingContext2D, actor: Parameters<WorldBoard["drawClone"]>[1]): void {
    if (!this.town) super.drawClone(ctx, actor);
  }

  // Heroes and the monk, far to near
  private drawCast(ctx: CanvasRenderingContext2D, state: GameState): void {
    const draws: Array<{ y: number; paint: () => void }> = [{ y: this.monk.rig.y, paint: () => this.drawMonk(ctx) }];
    for (const player of state.players) {
      const actor = this.actors.get(String(player.id));
      if (!player.alive || !actor) continue;
      draws.push({
        y: actor.rig.y + (actor.animator.walking ? mapPx(20) : 0),
        paint: () => {
          this.drawActor(ctx, actor, state, false);
          if (player.cloneTurns > 0) this.drawClone(ctx, actor);
        },
      });
    }
    draws.sort((a, b) => a.y - b.y);
    for (const item of draws) item.paint();
  }

  // Bobbing arrow over the hero whose turn it is
  private drawTurnMark(ctx: CanvasRenderingContext2D, state: GameState): void {
    const actor = this.actors.get(String(state.players[this.followSeat]?.id ?? state.currentPlayer));
    if (!this.showTurnMark || !actor || actor.animator.busy) return;
    const y = actor.rig.y - mapPx(92) + mapPx(5) * Math.sin(this.time * 6);
    ctx.save();
    ctx.fillStyle = "#F2B830";
    ctx.strokeStyle = "#2B1E17";
    ctx.lineWidth = mapPx(2);
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(actor.rig.x, y + mapPx(14));
    ctx.lineTo(actor.rig.x - mapPx(11), y - mapPx(3));
    ctx.lineTo(actor.rig.x + mapPx(11), y - mapPx(3));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Ring lying flat on a tile
  private ring(ctx: CanvasRenderingContext2D, view: TownView, nodeId: string, r: number, color: string, width: number, alpha = 1): void {
    const at = nodeWorld(nodeId);
    if (this.town) {
      this.hoops.push({ x: at.x, y: at.y, r, width, color, alpha });
      return;
    }
    const p = projectTown(view, at.x, at.y, 7);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = width * p.k;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, r * p.k, r * p.k * Math.sin(view.pitch), 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Route lights, the landing target and the current tile
  private drawTileRings(ctx: CanvasRenderingContext2D, state: GameState, view: TownView): void {
    const active = state.players[this.followSeat] ?? state.players[state.currentPlayer];
    const actor = active ? this.actors.get(String(active.id)) : undefined;
    if (!active || !actor) return;
    if (state.phase === "AWAITING_DIRECTION") {
      for (const id of this.forkEnds) this.ring(ctx, view, id, 45 + 5 * Math.sin(this.time * 6), "#FFD43B", 7);
    }
    if (this.aimNode) {
      this.ring(ctx, view, this.aimNode, 50, "#2B1E17", 13, 0.6);
      this.ring(ctx, view, this.aimNode, 50, "#FFE45C", 9);
    }
    const path = this.hopPreview;
    path.slice(0, -1).forEach((id, i) => {
      const wave = Math.max(0, Math.sin(this.time * 7 - i * 0.9));
      this.ring(ctx, view, id, 42 + wave * 4, "#FFF0A8", 4 + wave * 3, 0.45 + 0.5 * wave);
    });
    if (path.length) {
      const end = path[path.length - 1]!;
      const beat = 0.5 + 0.5 * Math.sin(this.time * 6);
      this.ring(ctx, view, end, 45 + beat * 7, "#2B1E17", 11, 0.55);
      this.ring(ctx, view, end, 45 + beat * 7, "#FFD43B", 7);
    } else if (!actor.animator.busy) {
      this.ring(ctx, view, actor.nodeId, 45 + 3 * Math.sin(this.time * 4), roofColor(active.id), 6, 0.9);
    }
  }

  // Words only where they matter now: where the hero stands or will land, the choices at a fork, and what rivals would charge nearby
  private drawSigns(ctx: CanvasRenderingContext2D, state: GameState, view: TownView): void {
    const compact = view.width < 700 || view.height < 500;
    const size = compact ? 12.5 : 15;
    const hero = this.actors.get(String(this.followSeat));
    const focus = { x: this.camera.x, y: this.camera.y };
    const me = state.players[this.viewSeat] ?? state.players[state.currentPlayer]!;
    const walking = !!hero?.animator.busy;
    const named = new Set<string>([...this.hopPreview.slice(-1), ...(state.phase === "AWAITING_DIRECTION" ? this.forkEnds : [])]);
    if (this.aimNode) named.add(this.aimNode);
    if (hero && !walking) named.add(hero.nodeId);
    const rival = (id: string) => {
      const owner = this.shownPlots.get(id)?.owner;
      return owner !== null && owner !== undefined && owner !== me.id;
    };
    const spots = v5Stops()
      .filter((stop) => named.has(stop.id) || rival(stop.id))
      .map((stop) => ({ stop, lot: v5PlotAnchor(stop.id) ?? (stop.type === "crossroads" ? null : v5WorldPoint(stop.id)) }))
      .filter((entry): entry is { stop: (typeof entry)["stop"]; lot: { x: number; y: number } } => !!entry.lot)
      .map((entry) => ({ ...entry, far: named.has(entry.stop.id) ? -1 : Math.hypot(entry.lot.x - focus.x, entry.lot.y - focus.y) }))
      .filter((entry) => entry.far < V5_UNIT * (compact ? 3.6 : 5))
      .sort((a, b) => a.far - b.far);
    const boxes: Array<{ l: number; t: number; r: number; b: number }> = [];
    // Heroes keep their own space
    for (const actor of this.actors.values()) {
      const p = projectTown(view, actor.rig.x, actor.rig.y);
      boxes.push({ l: p.x - 34 * p.k, r: p.x + 34 * p.k, t: p.y - 92 * p.k, b: p.y + 44 * p.k });
    }
    for (const panel of this.signAvoid) {
      boxes.push({ l: panel.left - this.canvasRect.left, r: panel.right - this.canvasRect.left, t: panel.top - this.canvasRect.top, b: panel.bottom - this.canvasRect.top });
    }
    ctx.save();
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    for (const { stop, lot, far } of spots) {
      const plot = this.shownPlots.get(stop.id);
      const top = projectTown(view, lot.x, lot.y, (this.town?.heightAt(stop.id) ?? 40) + 12);
      let second = "";
      let fill = "#FFF8E6";
      let text = "#2B1E17";
      let bar = "#8D7754";
      if (plot) {
        bar = V5_DISTRICT_COLOR[stop.district as DistrictId];
        if (plot.owner === null) second = buyCost(me, stop.price ?? 0) + "两 可买";
        else {
          const prop = propertyAt(state, stop.id);
          fill = roofColor(plot.owner);
          text = plot.owner === 3 ? "#2B1E17" : "#FFFDF2";
          bar = "#FFFDF2";
          const lander = plot.owner === me.id ? { ...me, heroId: "yangguo" as const } : me;
          second = prop && prop.owner !== null ? "过路 " + computeToll(state, lander, prop) + "两" : "";
        }
      }
      // Rival land shows its price alone
      const title = named.has(stop.id) ? stop.name : second;
      if (title === second) second = "";
      if (!title) continue;
      ctx.font = wuxiaFont(size);
      const w = Math.max(ctx.measureText(title).width, second ? ctx.measureText(second).width * 0.92 : 0) + 16;
      const h = second ? size * 2.85 : size * 1.85;
      const box = { l: top.x - w / 2, r: top.x + w / 2, t: top.y - h, b: top.y };
      if (box.r < 0 || box.l > view.width || box.b < 40 || box.t > view.height) continue;
      if (boxes.some((other) => box.l < other.r + 3 && box.r > other.l - 3 && box.t < other.b + 3 && box.b > other.t - 3)) continue;
      boxes.push(box);
      ctx.globalAlpha = far < 0 ? 1 : 0.94;
      ctx.fillStyle = "rgba(43, 30, 23, 0.32)";
      ctx.beginPath();
      ctx.roundRect(box.l + 1, box.t + 3, w, h, 6);
      ctx.fill();
      ctx.fillStyle = fill;
      ctx.strokeStyle = "#2B1E17";
      ctx.lineWidth = far < 0 ? 2.6 : 1.8;
      ctx.beginPath();
      ctx.roundRect(box.l, box.t, w, h, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = bar;
      ctx.fillRect(box.l + 6, box.b - 4.5, w - 12, 2.2);
      ctx.fillStyle = text;
      ctx.fillText(title, top.x, box.t + size * (second ? 0.86 : 0.8));
      if (second) {
        ctx.font = wuxiaFont(size * 0.92);
        ctx.fillText(second, top.x, box.t + size * 1.85);
      }
    }
    ctx.restore();
  }

  // Street names over the whole-town view
  private drawStreetNames(ctx: CanvasRenderingContext2D, view: TownView): void {
    const mids = new Map<string, { x: number; y: number; n: number }>();
    const owners = new Map<string, Array<number | null>>();
    for (const stop of v5Stops()) {
      const lot = v5PlotAnchor(stop.id);
      if (!stop.district || !lot) continue;
      owners.set(stop.district, [...(owners.get(stop.district) ?? []), this.shownPlots.get(stop.id)?.owner ?? null]);
      const sum = mids.get(stop.district) ?? { x: 0, y: 0, n: 0 };
      mids.set(stop.district, { x: sum.x + lot.x, y: sum.y + lot.y, n: sum.n + 1 });
    }
    const size = view.width < 700 ? 12 : 15;
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = wuxiaFont(size);
    for (const [district, sum] of mids) {
      const p = projectTown(view, sum.x / sum.n, sum.y / sum.n, 70);
      p.x = Math.min(view.width - 44, Math.max(44, p.x));
      const name = V5_DISTRICT_NAMES[district as DistrictId];
      const seats = owners.get(district) ?? [];
      const w = Math.max(ctx.measureText(name).width, seats.length * 12) + 14;
      // One square per plot in its owner's colour, white while it is for sale
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#2B1E17";
      seats.forEach((owner, i) => {
        ctx.fillStyle = owner === null ? "#FFFDF2" : roofColor(owner);
        ctx.beginPath();
        ctx.rect(p.x + (i - seats.length / 2) * 12 + 1, p.y + size * 0.8 + 3, 10, 10);
        ctx.fill();
        ctx.stroke();
      });
      ctx.fillStyle = V5_DISTRICT_COLOR[district as DistrictId];
      ctx.strokeStyle = "#2B1E17";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(p.x - w / 2, p.y - size * 0.8, w, size * 1.6, 7);
      ctx.fill();
      ctx.stroke();
      ctx.lineWidth = 3;
      ctx.strokeText(name, p.x, p.y);
      ctx.fillStyle = "#FFFDF2";
      ctx.fillText(name, p.x, p.y);
    }
    ctx.restore();
  }

  // Plain streets, plots and tiles for the moment before 3D loads, or a device without it
  private drawFlatTown(ctx: CanvasRenderingContext2D, state: GameState, view: TownView): void {
    ctx.save();
    ctx.fillStyle = "#93C464";
    ctx.fillRect(0, 0, view.width, view.height);
    const quad = (cx: number, cy: number, hw: number, hd: number, color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const p = projectTown(view, cx + sx * hw, cy + sy * hd);
        ctx.lineTo(p.x, p.y);
      }
      ctx.fill();
    };
    for (const gy of V5_ROWS) {
      const a = v5Ground(6.5, gy);
      quad(a.x, a.y, 6.9 * V5_UNIT, 48, "#A3ADB3");
    }
    for (const gx of V5_COLS) {
      const a = v5Ground(gx, 4.5);
      quad(a.x, a.y, 48, 4.9 * V5_UNIT, "#A3ADB3");
    }
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const node of MAP_V2) {
      const at = nodeWorld(node.id);
      const lot = v5PlotAnchor(node.id);
      const plot = this.shownPlots.get(node.id);
      const color = plot?.owner != null ? roofColor(plot.owner) : node.district ? V5_DISTRICT_COLOR[node.district] : "#A79A80";
      if (lot) {
        quad(lot.x, lot.y, 48, 48, color);
        if (plot?.owner == null) quad(lot.x, lot.y, 41, 41, "#D9BE8C");
      }
      const p = projectTown(view, at.x, at.y);
      ctx.fillStyle = "#FBF1DA";
      ctx.strokeStyle = color;
      ctx.lineWidth = 5 * p.k;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, 38 * p.k, 38 * p.k * Math.sin(view.pitch), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#2B1E17";
      ctx.font = wuxiaFont(20 * p.k);
      if (node.type !== "property" && node.type !== "crossroads") ctx.fillText(node.name.slice(-2), p.x, p.y);
    }
    ctx.restore();
    if (!this.flat) return;
    for (const id of this.shownCoins ?? state.coins ?? []) {
      const at = nodeWorld(id);
      const p = projectTown(view, at.x + 26, at.y - 20, 12);
      ctx.fillStyle = "#D9893B";
      ctx.beginPath();
      ctx.arc(p.x, p.y, 8 * p.k, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const thing of this.roadThings(state)) {
      const at = nodeWorld(thing.nodeId);
      const p = projectTown(view, at.x, at.y, thing.size);
      ctx.drawImage(thing.image, p.x - (thing.size * p.k) / 2, p.y, thing.size * p.k, thing.size * p.k);
    }
  }

  // Small town plan for the corner of the screen, turned to match the view
  drawPlan(ctx: CanvasRenderingContext2D, state: GameState, size: number): void {
    const mid = v5Ground(6.9, 4.5);
    const k = size / (V5_UNIT * 17.4);
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 1, 0, Math.PI * 2);
    ctx.fillStyle = "#A9CE7C";
    ctx.fill();
    ctx.clip();
    ctx.translate(size / 2, size / 2);
    ctx.rotate(this.yaw);
    ctx.scale(k, k);
    ctx.translate(-mid.x, -mid.y);
    ctx.fillStyle = "#4DA9B8";
    for (const [gx, gy, rx, ry] of [[2, 1.5, 1.45, 1], [6, 2, 1.4, 1.4]] as const) {
      const p = v5Ground(gx, gy);
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, rx * V5_UNIT, ry * V5_UNIT, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = "#FFF3D2";
    ctx.lineWidth = 78;
    ctx.lineCap = "round";
    ctx.beginPath();
    const line = (ax: number, ay: number, bx: number, by: number) => {
      const a = v5Ground(ax, ay);
      const b = v5Ground(bx, by);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    };
    for (const gy of V5_ROWS) line(0, gy, 13, gy);
    for (const gx of V5_COLS) line(gx, 0, gx, 9);
    ctx.stroke();
    for (const plot of this.shownPlots.values()) {
      const lot = v5PlotAnchor(plot.nodeId);
      if (!lot) continue;
      ctx.fillStyle = plot.owner === null ? "#C9A878" : roofColor(plot.owner);
      const half = plot.owner === null ? 34 : 50;
      ctx.fillRect(lot.x - half, lot.y - half, half * 2, half * 2);
    }
    for (const player of state.players) {
      const actor = this.actors.get(String(player.id));
      if (!player.alive || !actor) continue;
      const on = player.id === this.followSeat;
      ctx.beginPath();
      ctx.arc(actor.rig.x, actor.rig.y, on ? 96 : 66, 0, Math.PI * 2);
      ctx.fillStyle = roofColor(player.id);
      ctx.strokeStyle = on ? "#FFFDF2" : "#2B1E17";
      ctx.lineWidth = on ? 34 : 22;
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  override tick(state: GameState, dtRaw: number, viewW: number, viewH: number): void {
    super.tick(state, clampDt(dtRaw), viewW, viewH);
  }
}

// Name kept for callers that only need the node lookup
export { nodeById, turnBetween };
