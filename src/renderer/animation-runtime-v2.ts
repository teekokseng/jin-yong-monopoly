/**
 * 《金庸大富翁》 v2 — Character Movement & Game-Feel Animation Runtime
 * ------------------------------------------------------------------
 * Zero-dependency Canvas 2D runtime (browser DOM types only). Implements the
 * canonical timings in motion-choreography-v2.md and the machine-readable
 * values in animation-config-v2.json.
 *
 * Exports:
 *   - SpriteMotionState rig helpers (shadow, crowd offsets, draw transform)
 *   - CharacterAnimator        hop locomotion, corner/fork smoothing, facing, idle antics, warps
 *   - StatusOverlayRenderer    dizzy / sweat / chicken / peach / bomb / reverse / sleep / cloud
 *   - SkillCutInController     0.8s (48-frame) cut-in choreography
 *   - YuanbaoShowerSystem      parabolic 元宝 pool + HUD magnet + floating delta text
 *   - ThreeChestChoreographer  3-chest drop / shuffle / pick / flip / peek
 *   - MiniGameMotion           catch_gold / flag_reflex / qinggong_sprint juice helpers
 *   - AnimationQueue           consumes engine VisualEvents without blocking logic
 *   - AnimationAssets          loader for assets-webp/animations/*.webp
 *
 * The engine (src/engine/) stays pure: it emits VisualEvents; the renderer
 * feeds them to AnimationQueue. Headless verify-fast never touches this file.
 */

import { queueDecodedImage } from "./assetLoader.ts";
import { gaitProfile, hopDurationMs, pathLength, pointAlongPath, smoothRoute } from "../data/boardMotion.ts";

// ============================================================================
// Types
// ============================================================================

export type HeroId =
  | 'guojing' | 'huangrong' | 'yangguo' | 'linghuchong'
  | 'weixiaobao' | 'zhangwuji' | 'dongfang' | 'saodiseng';

export interface Vec2 { x: number; y: number }

/** Unified 2D transform rig (motion-choreography-v2.md §1). */
export interface SpriteMotionState {
  x: number;
  y: number;
  jumpZ: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  facing: 1 | -1;
  flipScaleX: number;
  shadowScale: number;
  alpha: number;
  /** Walk-cycle position in sprite frames, driven by distance covered. */
  gait: number;
  /** Horizontal lag of the head behind the feet, in unscaled sprite px (world x). */
  bend: number;
  /** Per-hero time offset so idle heroes never sway in unison. */
  phase: number;
}

export type StatusKind =
  | 'dizzy' | 'sweat' | 'chicken' | 'peach' | 'bomb' | 'reverse' | 'sleep' | 'cloud';

export type VisualEvent =
  | { type: 'TILE_HOP'; playerId: string; from: Vec2; to: Vec2; prev?: Vec2; next?: Vec2; stepsRemaining?: number; flyCloud?: boolean; cloneSplit?: boolean; wineStep?: boolean; forkArrival?: boolean; boost?: boolean }
  | { type: 'FORK_WAIT'; playerId: string; candidates: Vec2[] }
  | { type: 'FORK_HOVER'; playerId: string; toward: Vec2 }
  | { type: 'FORK_CHOSEN'; playerId: string }
  | { type: 'ROADBLOCK_BONK'; playerId: string; from: Vec2; blocker: Vec2 }
  | { type: 'WARP_TRAP'; playerId: string; to: Vec2 }
  | { type: 'WARP_HEAVEN'; playerId: string; to: Vec2 }
  | { type: 'SWAP_POS'; playerId: string; to: Vec2 }
  | { type: 'SILVER_TRANSFER'; from: Vec2; toHud: Vec2; amount: number; label?: string }
  | { type: 'SKILL_CUTIN'; heroId: HeroId; title: string; side?: 'left' | 'right' }
  | { type: 'CHEST_OPEN'; index: 0 | 1 | 2; good: boolean; label?: string; missedLabels?: [string, string] }
  | { type: 'CHEST_SHOW' }
  | { type: 'STATUS_APPLIED'; playerId: string; status: StatusKind; durationMs?: number; countdown?: number }
  | { type: 'IDLE_ANTIC'; playerId: string };

export interface SheetMeta {
  frameWidth: number;
  frameHeight: number;
  frameCount?: number;
  columns?: number;
  fps?: number;
  loop?: boolean;
  anchor: [number, number];
}

// ============================================================================
// Constants (mirror animation-config-v2.json)
// ============================================================================

export const ANIM = {
  fps: 60,
  dtClampSec: 0.05,
  speedNormal: 1.0,
  speedFast: 1.85,
  anchor: { x: 0.5, y: 0.92 },
  hop: {
    durationMs: 350,
    briskDurationMs: 350,
    briskSteps: 5,
    apex: 34,
    anticipationEnd: 0.14,
    landingStart: 0.86,
    cornerPull: 0.14,
    tileDepressionPx: 2,
    tileDepressionMs: 90,
  },
  facing: { thresholdDx: 1.5, flipMs: 150 },
  gait: {
    framePx: 17.5,          // ground covered per walk frame, before the board scale
    bobPx: 1,               // body rise between footfalls; feet stay on the ground
    leapPx: 30,           // apex of the qinggong leap onto the landing tile
    leanPx: 7,            // head lead at cruising speed
    airLean: 0.09,
  },
  spring: { squashHz: 21, squashDamp: 0.42, bendHz: 13, bendDamp: 0.34, substepMs: 6 },
  fork: { lookIntervalMs: 650, tiltRad: 0.07, arrowDistancePx: 44, boost: 1.2 },
  idle: { breathMs: 2200, anticMinMs: 3500, anticMaxMs: 6000 },
  roadblock: { bonkT: 0.45, hitStopMs: 60, dizzyMs: 800 },
  cutIn: { durationMs: 800, frames: 48 },
  crowd: {
    springMs: 140,
    2: [[-16, -4], [16, 4]],
    3: [[-18, 6], [18, 6], [0, -14]],
    4: [[-18, -10], [18, -10], [-18, 10], [18, 10]],
  } as { springMs: number } & Record<number, number[][]>,
} as const;

export const SHEETS: Record<string, SheetMeta> = {
  'yuanbao-spin-strip': { frameWidth: 64, frameHeight: 64, frameCount: 8, columns: 8, fps: 16, loop: true, anchor: [0.5, 0.5] },
  'status-overlays-sheet': { frameWidth: 64, frameHeight: 64, columns: 8, anchor: [0.5, 0.5] },
  'chest-choreography-strip': { frameWidth: 128, frameHeight: 128, frameCount: 6, columns: 6, fps: 10, loop: false, anchor: [0.5, 0.92] },
  'dust-impact-strip': { frameWidth: 64, frameHeight: 64, frameCount: 6, columns: 6, fps: 20, loop: false, anchor: [0.5, 0.72] },
  'skill-slash-fx-strip': { frameWidth: 128, frameHeight: 128, frameCount: 6, columns: 6, fps: 15, loop: false, anchor: [0.5, 0.5] },
  'idle-props-sheet': { frameWidth: 64, frameHeight: 64, columns: 8, anchor: [0.5, 0.5] },
};

/** Row index inside status-overlays-sheet. */
export const STATUS_ROW: Record<StatusKind, { row: number; frames: number; fps: number; loop: boolean }> = {
  dizzy: { row: 0, frames: 8, fps: 12, loop: true },
  sweat: { row: 1, frames: 6, fps: 10, loop: false },
  chicken: { row: 2, frames: 6, fps: 10, loop: true },
  peach: { row: 3, frames: 6, fps: 8, loop: true },
  bomb: { row: 4, frames: 6, fps: 12, loop: true },
  reverse: { row: 5, frames: 6, fps: 8, loop: true },
  sleep: { row: 6, frames: 6, fps: 8, loop: true },
  cloud: { row: 7, frames: 6, fps: 10, loop: false },
};

export const CHEST_FRAME = { idle: 0, squash: 1, bounce: 2, crack: 3, open: 4, peek: 5 } as const;

/** Named cells in idle-props-sheet as [col, row]. */
export const PROP_CELL: Record<string, [number, number]> = {
  gourd_upright: [0, 0], gourd_tilt_sip: [1, 0], hiccup_bubble: [2, 0], rosy_cheeks: [3, 0],
  palm_qi_small: [4, 0], palm_qi_mid: [5, 0], palm_qi_large: [6, 0], grin_sparkle: [7, 0],
  crimson_needle: [0, 1], needle_thread_swirl: [1, 1], silk_ribbon_swirl: [2, 1], red_silk_petals: [3, 1],
  die_five: [4, 1], die_tumble_a: [5, 1], die_tumble_b: [6, 1], loaded_dice_pair: [7, 1],
  bamboo_staff: [0, 2], bamboo_staff_sparkle: [1, 2], chicken_thought_bubble: [2, 2], sword_flash_glint: [3, 2],
  eagle_feather: [4, 2], taiji_aura: [5, 2], qinghua_thorn_petals: [6, 2], comic_heart: [7, 2],
  broom: [0, 3], golden_leaves: [1, 3], zen_halo: [2, 3], cloud_puff: [3, 3],
  red_flag: [4, 3], blue_flag: [5, 3], check_mark: [6, 3], cross_mark: [7, 3],
};

export const HERO_CUTIN_TITLE: Record<HeroId, string> = {
  linghuchong: '「酒瘾发作！」', guojing: '「降龙十八掌！」', huangrong: '「打狗棒法！」',
  weixiaobao: '「赌神附体！」', yangguo: '「神雕掠阵！」', zhangwuji: '「乾坤大挪移！」',
  dongfang: '「葵花宝典！」', saodiseng: '「仙人指路！」',
};

export const HERO_ACCENT: Record<HeroId, string> = {
  linghuchong: '#e8872b', guojing: '#3f8f4a', huangrong: '#f29ac0', weixiaobao: '#3b6fd8',
  yangguo: '#8a6a4a', zhangwuji: '#7fb3e6', dongfang: '#d62828', saodiseng: '#c9a24a',
};

// ============================================================================
// Math helpers
// ============================================================================

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export const Ease = {
  linear: (t: number) => t,
  inOutQuad: (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  outCubic: (t: number) => 1 - Math.pow(1 - t, 3),
  inCubic: (t: number) => t * t * t,
  inQuart: (t: number) => t * t * t * t,
  outQuart: (t: number) => 1 - Math.pow(1 - t, 4),
  outExpo: (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
  inOutSine: (t: number) => -(Math.cos(Math.PI * t) - 1) / 2,
  outBack: (t: number, s = 1.70158) => 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2),
  outBounce: (t: number) => {
    const n1 = 7.5625, d1 = 2.75;
    if (t < 1 / d1) return n1 * t * t;
    if (t < 2 / d1) { t -= 1.5 / d1; return n1 * t * t + 0.75; }
    if (t < 2.5 / d1) { t -= 2.25 / d1; return n1 * t * t + 0.9375; }
    t -= 2.625 / d1; return n1 * t * t + 0.984375;
  },
};

export function quadBezier(a: Vec2, c: Vec2, b: Vec2, t: number): Vec2 {
  const m = 1 - t;
  return { x: m * m * a.x + 2 * m * t * c.x + t * t * b.x, y: m * m * a.y + 2 * m * t * c.y + t * t * b.y };
}

export function cubicBezier(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, t: number): Vec2 {
  const m = 1 - t;
  return {
    x: m * m * m * p0.x + 3 * m * m * t * p1.x + 3 * m * t * t * p2.x + t * t * t * p3.x,
    y: m * m * m * p0.y + 3 * m * m * t * p1.y + 3 * m * t * t * p2.y + t * t * t * p3.y,
  };
}

/** Deterministic tiny PRNG so visual jitter is reproducible in replays. */
export class Rng {
  private s: number;
  constructor(seed = 0x9e3779b9) { this.s = seed >>> 0 || 1; }
  next(): number {
    let x = this.s;
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    this.s = x;
    return x / 4294967296;
  }
  range(lo: number, hi: number): number { return lo + (hi - lo) * this.next(); }
}

export function createMotionState(x = 0, y = 0): SpriteMotionState {
  return { x, y, jumpZ: 0, scaleX: 1, scaleY: 1, rotation: 0, facing: 1, flipScaleX: 1, shadowScale: 1, alpha: 1, gait: 0, bend: 0, phase: 0 };
}

export function updateShadow(s: SpriteMotionState): void {
  s.shadowScale = clamp(1 - s.jumpZ / 95, 0.45, 1.0);
}

/** Soft warm-ink ground ellipse, drawn BEFORE the hero. */
export function drawGroundShadow(ctx: CanvasRenderingContext2D, s: SpriteMotionState, ox = 0, oy = 0): void {
  const k = s.shadowScale;
  ctx.save();
  ctx.globalAlpha = 0.28 * k * s.alpha;
  ctx.fillStyle = 'rgb(45, 28, 16)';
  ctx.beginPath();
  ctx.ellipse(s.x + ox, s.y + oy, 22 * k, 8 * k, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Apply the rig transform so the hero image is drawn with its foot-center at (x, y - jumpZ).
 * Caller draws the standee at (-w * anchorX, -h * anchorY).
 */
export function applyRigTransform(ctx: CanvasRenderingContext2D, s: SpriteMotionState, ox = 0, oy = 0): void {
  ctx.translate(s.x + ox, s.y + oy - s.jumpZ);
  ctx.rotate(s.rotation);
  ctx.scale(s.scaleX * s.flipScaleX, s.scaleY);
  ctx.globalAlpha *= s.alpha;
}

/** Crowd fan offsets for 2–4 heroes sharing a node. */
export function crowdOffset(count: number, index: number): Vec2 {
  if (count <= 1) return { x: 0, y: 0 };
  const table = ANIM.crowd[clamp(count, 2, 4)] ?? ANIM.crowd[4];
  const o = table[index % table.length];
  return { x: o[0], y: o[1] };
}

/** Frame-rate independent smoothing factor for a given time constant. */
export function smoothFactor(dtMs: number, timeConstantMs: number): number {
  return 1 - Math.exp(-dtMs / Math.max(1, timeConstantMs / 3));
}

// ============================================================================
// Assets
// ============================================================================

export type SheetName =
  | 'yuanbao-spin-strip' | 'status-overlays-sheet' | 'chest-choreography-strip'
  | 'dust-impact-strip' | 'skill-slash-fx-strip' | 'idle-props-sheet';

export const ALL_HERO_IDS: HeroId[] = ['guojing', 'huangrong', 'yangguo', 'linghuchong', 'weixiaobao', 'zhangwuji', 'dongfang', 'saodiseng'];

export class AnimationAssets {
  readonly images: Partial<Record<SheetName, HTMLImageElement>> = {};
  readonly portraits: Partial<Record<HeroId, HTMLImageElement>> = {};
  readonly standees: Partial<Record<HeroId, HTMLImageElement>> = {};
  private readonly pending = new Set<string>();

  constructor(public basePath = 'assets/') {}

  // Decode one sheet through the shared four-wide image queue
  private load(src: string): Promise<HTMLImageElement> {
    return queueDecodedImage('/' + src.replace(/^\//, '')).then((img) => {
      if (!img) throw new Error('Failed to load ' + src);
      return img;
    });
  }

  // Start a lazy decode once, without opening a startup burst
  private ensure(src: string, assign: (img: HTMLImageElement) => void): void {
    if (this.pending.has(src)) return;
    this.pending.add(src);
    void this.load(src).then((img) => {
      this.pending.delete(src);
      assign(img);
    }).catch(() => {
      this.pending.delete(src);
    });
  }

  // Load only the requested sheets and heroes, still through the shared queue
  async loadAll(heroIds: HeroId[] = ALL_HERO_IDS): Promise<void> {
    const names = Object.keys(SHEETS) as SheetName[];
    await Promise.all([
      ...names.map(async (n) => { this.images[n] = await this.load(this.basePath + 'animations/' + n + '.webp'); }),
      ...heroIds.map(async (id) => {
        const dir = id === 'saodiseng' ? 'npcs/' : 'heroes/';
        this.standees[id] = await this.load(this.basePath + dir + id + '.webp');
        if (id !== 'saodiseng') this.portraits[id] = await this.load(this.basePath + 'heroes/' + id + '-portrait.webp');
      }),
    ]);
  }

  /** Draw a strip frame by index (row selects the animation row in grid sheets). */
  drawFrame(ctx: CanvasRenderingContext2D, sheet: SheetName, index: number, x: number, y: number, scale = 1, alpha = 1, row = 0): void {
    const img = this.images[sheet];
    if (!img) {
      this.ensure(this.basePath + 'animations/' + sheet + '.webp', (loaded) => {
        this.images[sheet] = loaded;
      });
      return;
    }
    const meta = SHEETS[sheet];
    const sx = index * meta.frameWidth;
    const sy = row * meta.frameHeight;
    const w = meta.frameWidth * scale, h = meta.frameHeight * scale;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.drawImage(img, sx, sy, meta.frameWidth, meta.frameHeight, x - w * meta.anchor[0], y - h * meta.anchor[1], w, h);
    ctx.restore();
  }

  drawStatus(ctx: CanvasRenderingContext2D, kind: StatusKind, timeMs: number, x: number, y: number, scale = 1, alpha = 1): void {
    const r = STATUS_ROW[kind];
    let f = Math.floor((timeMs / 1000) * r.fps);
    f = r.loop ? ((f % r.frames) + r.frames) % r.frames : Math.min(f, r.frames - 1);
    this.drawFrame(ctx, 'status-overlays-sheet', f, x, y, scale, alpha, r.row);
  }

  // Return a decoded sheet, or start its lazy load and return nothing yet
  sheetImage(sheet: SheetName): HTMLImageElement | undefined {
    const img = this.images[sheet];
    if (img) return img;
    this.ensure(this.basePath + 'animations/' + sheet + '.webp', (loaded) => {
      this.images[sheet] = loaded;
    });
    return undefined;
  }

  drawProp(ctx: CanvasRenderingContext2D, name: string, x: number, y: number, scale = 1, rotation = 0, alpha = 1): void {
    const img = this.sheetImage('idle-props-sheet');
    const cell = PROP_CELL[name];
    if (!img || !cell) return;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.translate(x, y);
    ctx.rotate(rotation);
    ctx.drawImage(img, cell[0] * 64, cell[1] * 64, 64, 64, -32 * scale, -32 * scale, 64 * scale, 64 * scale);
    ctx.restore();
  }
}

// ============================================================================
// CharacterAnimator
// ============================================================================

type CharMode =
  | 'idle' | 'hop' | 'glide' | 'fork' | 'bonk' | 'warpOut' | 'warpDrop' | 'heavenUp' | 'heavenDown';

interface HopPlan {
  from: Vec2; to: Vec2;
  route: Vec2[];
  startsHere: boolean;
  stopsHere: boolean;
  length: number;
  liftZ: number;
  duration: number;
  elapsed: number;
  boost: number;
  forkArrival: boolean;
  wineStep: boolean;
  landed: boolean;
  onLand?: () => void;
}

interface FxParticle {
  kind: 'dust' | 'cloud';
  x: number; y: number;
  age: number; life: number;
  scale: number;
  vx: number; vy: number;
}

interface CloneSample { x: number; y: number; jumpZ: number; flip: number; sx: number; sy: number; rot: number }

export interface CharacterAnimatorOptions {
  heroId: HeroId;
  x: number;
  y: number;
  /** Rendered standee height in px, used to place head overlays & props. */
  heroHeight?: number;
  assets?: AnimationAssets;
  seed?: number;
  /** Board sprite scale: jump heights and strides grow with the drawn hero. */
  unit?: number;
}

export class CharacterAnimator {
  readonly heroId: HeroId;
  readonly state: SpriteMotionState;
  heroHeight: number;
  assets?: AnimationAssets;

  mode: CharMode = 'idle';
  speedMult = 1;
  flyCloud = false;
  cloneSplit = false;
  qinghuaActive = false;

  /** Crowd offset (lerped over ~140ms). */
  crowd: Vec2 = { x: 0, y: 0 };
  private crowdTarget: Vec2 = { x: 0, y: 0 };

  /** 0..1 strength of the 2px / 90ms tile depression under the landing feet. */
  tileDepression = 0;
  /** Screen shake request (px) for trap landings; renderer may read & apply. */
  shakeePx = 0;

  /** Board sprite scale. */
  unit = 1;
  /** Direction of travel, updated along the curve while moving. */
  heading: Vec2 = { x: -1, y: 1 };
  /** Fired on every footfall while running. */
  onStep?: (x: number, y: number) => void;
  /** Fired when the closing leap touches down. */
  onTouchdown?: (x: number, y: number) => void;

  private squash = 0;
  private squashVel = 0;
  private bendVel = 0;
  private bendTarget = 0;
  /** Time left over from the last tile, spent on the next so the run never hitches. */
  private carryMs = 0;
  private flowMs = 0;
  private lastFrom: Vec2 | null = null;
  private reactMs = -1;
  private reactKind: 'happy' | 'shocked' | 'dizzy' = 'happy';
  private hop: HopPlan | null = null;
  private queue: HopPlan[] = [];
  private time = 0;
  private idleMs = 0;
  private nextAnticMs: number;
  private anticMs = -1;
  private anticDuration = 1600;
  private flipFrom = 1;
  private flipT = 1;
  private forkMs = 0;
  private forkCandidates: Vec2[] = [];
  private pendingBoost = false;
  private modeMs = 0;
  private modeDur = 0;
  private warpTarget: Vec2 = { x: 0, y: 0 };
  private bonkFrom: Vec2 = { x: 0, y: 0 };
  private bonkBlocker: Vec2 = { x: 0, y: 0 };
  private dizzyMs = 0;
  private cloudTimer = 0;
  private cloneHistory: { t: number; s: CloneSample }[] = [];
  private fx: FxParticle[] = [];
  private winePops: { age: number; x: number; y: number }[] = [];
  private rng: Rng;
  private landListeners: (() => void)[] = [];

  constructor(opts: CharacterAnimatorOptions) {
    this.heroId = opts.heroId;
    this.state = createMotionState(opts.x, opts.y);
    this.state.facing = -1;
    this.state.flipScaleX = -1;
    this.state.phase = ((opts.seed ?? 0) * 1.618) % 6.283;
    this.unit = opts.unit ?? 1;
    this.heroHeight = opts.heroHeight ?? 96;
    this.assets = opts.assets;
    this.rng = new Rng(opts.seed ?? 12345);
    this.nextAnticMs = this.rollAnticDelay();
  }

  onLand(cb: () => void): void { this.landListeners.push(cb); }

  get busy(): boolean { return this.mode !== 'idle' && this.mode !== 'fork'; }
  /** True while running or gliding, including the instant between two tiles. */
  get walking(): boolean { return this.mode === 'hop' || this.mode === 'glide' || this.flowMs > 0; }
  /** True while a multi-tile run is between tiles and expects another. */
  get flowing(): boolean { return this.mode === 'idle' && this.flowMs > 0; }
  /** True during the airborne part of the closing leap. */
  get leaping(): boolean { return this.mode === 'hop' && !!this.hop?.stopsHere && this.hop.boost > 1 && this.state.jumpZ > 3 * this.unit; }
  get isWaitingAtFork(): boolean { return this.mode === 'fork'; }
  get isDizzy(): boolean { return this.dizzyMs > 0; }

  setCrowd(count: number, index: number): void { this.crowdTarget = crowdOffset(count, index); }

  teleport(p: Vec2): void {
    this.state.x = p.x; this.state.y = p.y;
    this.state.alpha = 1; this.state.rotation = 0; this.state.scaleX = 1; this.state.scaleY = 1;
    this.hop = null; this.queue.length = 0;
    this.mode = 'idle';
    this.state.jumpZ = 0;
    this.flowMs = 0; this.carryMs = 0; this.lastFrom = null; this.reactMs = -1;
    this.squash = 0; this.squashVel = 0; this.bendVel = 0; this.state.bend = 0;
  }

  /** Body language for a tile result: hop for joy, recoil, or wobble. */
  react(kind: 'happy' | 'shocked' | 'dizzy'): void {
    this.reactKind = kind;
    this.reactMs = 0;
    this.squashVel += kind === 'happy' ? -3 : 4.2;
    if (kind !== 'happy') this.bendVel -= this.state.facing * (kind === 'shocked' ? 190 : 120);
  }

  // ---------------------------------------------------------------- hops
  // Queue a tile hop, walking any via polyline for the path-length duration
  hopTo(from: Vec2, to: Vec2, opts: { prev?: Vec2; next?: Vec2; stepsRemaining?: number; forkArrival?: boolean; boost?: boolean; wineStep?: boolean; path?: Vec2[]; durationMs?: number; onLand?: () => void } = {}): void {
    const boost = opts.boost || this.pendingBoost ? ANIM.fork.boost : 1;
    this.pendingBoost = false;
    const chained = this.flowMs > 0 || !!this.hop;
    const prev = opts.prev ?? (chained ? this.lastFrom ?? undefined : undefined);
    const raw = opts.path && opts.path.length > 1 ? opts.path : [from, to];
    const route = smoothRoute(raw, prev, opts.next);
    this.lastFrom = raw[raw.length - 2] ?? from;
    const startsHere = !chained;
    const stopsHere = !opts.next || !!opts.forkArrival;
    const plan: HopPlan = {
      from: { x: from.x, y: from.y }, to: { x: to.x, y: to.y },
      route, startsHere, stopsHere, length: pathLength(route), liftZ: 0,
      duration: (opts.durationMs ?? hopDurationMs(pathLength(raw))) * gaitProfile(0, startsHere, stopsHere).stretch,
      elapsed: 0, boost, forkArrival: !!opts.forkArrival, landed: false,
      wineStep: opts.wineStep ?? this.heroId === 'linghuchong',
      onLand: opts.onLand,
    };
    if (this.hop) this.queue.push(plan);
    else this.startHop(plan);
  }

  private startHop(plan: HopPlan): void {
    this.hop = plan;
    this.mode = this.flyCloud ? 'glide' : 'hop';
    plan.elapsed = plan.startsHere ? 0 : this.carryMs;
    this.carryMs = 0;
    this.flowMs = 0;
    this.idleMs = 0; this.anticMs = -1; this.reactMs = -1;
    if (plan.startsHere) {
      // Dip into the push-off while already moving, so a tap answers on the next frame.
      this.squashVel -= 3.4;
      this.state.gait = 0.5;
      if (!this.flyCloud) this.spawnDust(plan.from.x, plan.from.y, 0.55);
    }
    this.moveAlong(plan);
  }

  /** Place the feet on the curve for the elapsed time and turn into the direction of travel. */
  private moveAlong(h: HopPlan): number {
    const s = this.state;
    const t = clamp(h.elapsed / h.duration, 0, 1);
    const { along } = gaitProfile(t, h.startsHere, h.stopsHere);
    const p = pointAlongPath(h.route, along);
    const a = pointAlongPath(h.route, Math.max(0, along - 0.04));
    const b = pointAlongPath(h.route, Math.min(1, along + 0.04));
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len > 1e-3) {
      // Hysteresis keeps near-vertical and near-horizontal stretches from flickering.
      this.heading.x = Math.abs(dx) > len * 0.22 ? dx / len : this.heading.x;
      // Front and back views only swap on a clear change of course, and never in mid-air.
      if (Math.abs(dy) > len * 0.4 && !this.leaping) this.heading.y = dy / len;
      if (Math.abs(dx) > len * 0.22) this.updateFacing(Math.sign(dx) * 2);
    }
    s.x = p.x; s.y = p.y;
    return along;
  }

  /** Close out a tile and hand spare time to the next one. */
  private finishHop(h: HopPlan): void {
    this.carryMs = h.stopsHere ? 0 : Math.max(0, h.elapsed - h.duration);
    this.flowMs = h.stopsHere ? 0 : 70;
    this.hop = null;
    this.mode = 'idle';
    if (h.onLand) h.onLand();
    for (const cb of this.landListeners) cb();
    const nextHop = this.queue.shift();
    if (nextHop) this.startHop(nextHop);
    else if (h.forkArrival) { this.mode = 'fork'; this.forkMs = 0; }
  }

  /** Damped springs give landings, stops and turns their follow-through. */
  private updateSprings(dt: number, applyScale: boolean): void {
    const s = this.state;
    const cfg = ANIM.spring;
    const steps = Math.max(1, Math.ceil(dt / cfg.substepMs));
    const h = dt / steps / 1000;
    for (let i = 0; i < steps; i++) {
      this.squashVel += (-cfg.squashHz * cfg.squashHz * this.squash - 2 * cfg.squashDamp * cfg.squashHz * this.squashVel) * h;
      this.squash += this.squashVel * h;
      this.bendVel += (cfg.bendHz * cfg.bendHz * (this.bendTarget - s.bend) - 2 * cfg.bendDamp * cfg.bendHz * this.bendVel) * h;
      s.bend += this.bendVel * h;
    }
    this.squash = clamp(this.squash, -0.26, 0.2);
    s.bend = clamp(s.bend, -16, 16);
    if (applyScale) {
      s.scaleY = 1 + this.squash;
      s.scaleX = 1 - this.squash * 0.75;
    }
  }

  // ---------------------------------------------------------------- forks
  beginForkWait(candidates: Vec2[]): void {
    this.mode = 'fork';
    this.forkMs = 0;
    this.forkCandidates = candidates.slice();
    this.anticMs = -1;
  }

  /** Hovering/selecting an arrow snaps facing toward that arrow immediately. */
  hoverFork(toward: Vec2): void {
    const dx = toward.x - this.state.x;
    if (Math.abs(dx) > ANIM.facing.thresholdDx) {
      this.updateFacing(dx);
      this.squashVel -= 2.2;
    }
  }

  /** Confirming launches the next hop with a +20% boost arc. */
  confirmFork(): void {
    this.pendingBoost = true;
    if (this.mode === 'fork') this.mode = 'idle';
  }

  /** Glowing crossroad arrow placement: 44px along each candidate vector, pulse + 6px bob. */
  arrowPositions(): { x: number; y: number; angle: number; scale: number; bob: number }[] {
    const t = this.forkMs / 1000;
    return this.forkCandidates.map((c) => {
      const dx = c.x - this.state.x, dy = c.y - this.state.y;
      const L = Math.hypot(dx, dy) || 1;
      const pulse = Math.sin(t * 7);
      return {
        x: this.state.x + (dx / L) * ANIM.fork.arrowDistancePx,
        y: this.state.y + (dy / L) * ANIM.fork.arrowDistancePx,
        angle: Math.atan2(dy, dx),
        scale: 1 + 0.1 * pulse,
        bob: 6 * Math.max(0, pulse),
      };
    });
  }

  // ---------------------------------------------------------------- reactions
  roadblockBonk(from: Vec2, blocker: Vec2): void {
    this.mode = 'bonk';
    this.modeMs = 0;
    this.bonkFrom = { x: from.x, y: from.y };
    this.bonkBlocker = { x: blocker.x, y: blocker.y };
    this.hop = null; this.queue.length = 0;
    this.updateFacing(blocker.x - from.x);
  }

  warpTrap(to: Vec2): void { this.beginWarp('warpOut', to, 280); }
  swapPos(to: Vec2): void { this.beginWarp('warpOut', to, 280); }
  warpHeaven(to: Vec2): void { this.beginWarp('heavenUp', to, 620); }

  private beginWarp(mode: CharMode, to: Vec2, dur: number): void {
    this.mode = mode;
    this.modeMs = 0;
    this.modeDur = dur;
    this.warpTarget = { x: to.x, y: to.y };
    this.hop = null; this.queue.length = 0;
    this.anticMs = -1;
  }

  playAntic(): void {
    this.anticMs = 0;
    this.anticDuration = this.heroId === 'saodiseng' ? 1800 : this.heroId === 'dongfang' ? 1500 : this.heroId === 'linghuchong' || this.heroId === 'weixiaobao' ? 1700 : 1600;
  }

  triggerDizzy(ms = 800): void { this.dizzyMs = Math.max(this.dizzyMs, ms); }

  // ---------------------------------------------------------------- facing
  private updateFacing(dx: number): void {
    if (Math.abs(dx) <= ANIM.facing.thresholdDx) return;
    const f: 1 | -1 = dx > 0 ? 1 : -1;
    if (f !== this.state.facing) {
      this.state.facing = f;
      this.flipFrom = this.state.flipScaleX;
      this.flipT = 0;
    }
  }

  private rollAnticDelay(): number {
    return this.rng.range(ANIM.idle.anticMinMs, ANIM.idle.anticMaxMs);
  }

  // ---------------------------------------------------------------- update
  update(dtMsRaw: number, speedMult = this.speedMult): void {
    const dt = Math.min(dtMsRaw, ANIM.dtClampSec * 1000) * speedMult;
    this.speedMult = speedMult;
    this.time += dt;
    const s = this.state;
    const beforeX = s.x;
    const springy = this.mode === 'hop' || this.mode === 'idle' || this.mode === 'fork' || this.mode === 'glide';

    const k = smoothFactor(dt, ANIM.crowd.springMs);
    this.crowd.x = lerp(this.crowd.x, this.crowdTarget.x, k);
    this.crowd.y = lerp(this.crowd.y, this.crowdTarget.y, k);

    if (this.flipT < 1) {
      this.flipT = Math.min(1, this.flipT + dt / ANIM.facing.flipMs);
      s.flipScaleX = lerp(this.flipFrom, s.facing, Ease.inOutSine(this.flipT));
      if (Math.abs(s.flipScaleX) < 0.08) s.flipScaleX = s.flipScaleX < 0 ? -0.08 : 0.08;
    }

    if (this.tileDepression > 0) this.tileDepression = Math.max(0, this.tileDepression - dt / ANIM.hop.tileDepressionMs);
    if (this.dizzyMs > 0) this.dizzyMs -= dt;
    if (this.shakeePx > 0) this.shakeePx = Math.max(0, this.shakeePx - (4 * dt) / 140);

    // Springs first: each mode then layers breathing and antics on top.
    this.updateSprings(dt, springy);
    if (this.flowing) this.flowMs -= dt;
    switch (this.mode) {
      case 'hop': this.updateHop(dt); break;
      case 'glide': this.updateGlide(dt); break;
      case 'fork': this.updateFork(dt); break;
      case 'bonk': this.updateBonk(dt); break;
      case 'warpOut': this.updateWarpOut(dt); break;
      case 'warpDrop': this.updateWarpDrop(dt); break;
      case 'heavenUp': this.updateHeavenUp(dt); break;
      case 'heavenDown': this.updateHeavenDown(dt); break;
      default: this.updateIdle(dt); break;
    }

    // Lean into the run; stopping releases the spring and the body swings through.
    const cruise = 58 / 350;
    const vx = dt > 0 && this.walking ? (s.x - beforeX) / dt : 0;
    this.bendTarget = clamp(vx / cruise, -1, 1) * ANIM.gait.leanPx;

    updateShadow(s);
    this.updateFx(dt);
    if (this.cloneSplit) {
      this.cloneHistory.push({ t: this.time, s: { x: s.x, y: s.y, jumpZ: s.jumpZ, flip: s.flipScaleX, sx: s.scaleX, sy: s.scaleY, rot: s.rotation } });
      while (this.cloneHistory.length > 2 && this.time - this.cloneHistory[0].t > 400) this.cloneHistory.shift();
    } else if (this.cloneHistory.length) {
      this.cloneHistory.length = 0;
    }
  }

  private updateHop(dt: number): void {
    const h = this.hop;
    const s = this.state;
    if (!h) { this.mode = 'idle'; return; }
    h.elapsed += dt;
    const before = { x: s.x, y: s.y };
    const along = this.moveAlong(h);
    const travelled = Math.hypot(s.x - before.x, s.y - before.y);
    const g = ANIM.gait;

    if (h.stopsHere && h.boost > 1) {
      // Qinggong leap that carries the run onto the landing tile.
      const u = clamp(h.elapsed / h.duration, 0, 1);
      const lift = 0.14;
      if (u < lift) {
        this.stride(travelled);
      } else {
        const v = (u - lift) / (1 - lift);
        if (!h.landed) {
          h.landed = true;
          h.liftZ = s.jumpZ;
          this.squashVel += 2.6;
          this.spawnDust(s.x, s.y, 0.7);
        }
        const reach = clamp(h.length / (90 * this.unit), 0.7, 1.15);
        s.jumpZ = h.liftZ * (1 - v) * (1 - v) + g.leapPx * this.unit * h.boost * reach * 4 * v * (1 - v);
        s.rotation = s.facing * g.airLean * Math.cos(Math.PI * v);
        // Hold the long stride in the air, gather the feet just before touchdown.
        s.gait = v < 0.8 ? 0.5 : 1.5;
      }
    } else {
      this.stride(travelled);
      s.rotation = lerp(s.rotation, 0, smoothFactor(dt, 160));
    }

    if (along >= 1 || h.elapsed >= h.duration) {
      s.x = h.to.x; s.y = h.to.y;
      this.tileDepression = 1;
      if (h.stopsHere) {
        s.jumpZ = 0; s.rotation = 0;
        this.squashVel -= h.boost > 1 ? 6.2 : 2.2;
        this.spawnDust(h.to.x, h.to.y, 1);
        this.onTouchdown?.(h.to.x, h.to.y);
      }
      if (h.wineStep && this.heroId === 'linghuchong') {
        this.winePops.push({ age: 0, x: h.to.x + 16, y: h.to.y - this.heroHeight * 0.6 });
      }
      this.finishHop(h);
    }
  }

  /** Advance the walk cycle by ground covered, so feet never skate, and bob between footfalls. */
  private stride(travelled: number): void {
    const s = this.state;
    const g = ANIM.gait;
    const was = s.gait;
    s.gait += travelled / (g.framePx * this.unit);
    s.jumpZ = g.bobPx * this.unit * (0.5 - 0.5 * Math.cos(Math.PI * (s.gait - 0.5)));
    // Contact poses sit at gait 0.5, 2.5, 4.5 …
    if (Math.floor((s.gait - 0.5) / 2) > Math.floor((was - 0.5) / 2)) {
      this.onStep?.(s.x, s.y);
    }
  }

  private updateGlide(dt: number): void {
    const h = this.hop;
    const s = this.state;
    if (!h) { this.mode = 'idle'; return; }
    h.elapsed += dt;
    const along = this.moveAlong(h);
    const wob = Math.sin((this.time / 1000) * 6);
    s.gait = 0.5;
    s.jumpZ = lerp(s.jumpZ, (28 + 5 * wob) * this.unit, smoothFactor(dt, 260));
    s.rotation = lerp(s.rotation, s.facing * 0.1, smoothFactor(dt, 260));
    this.emitCloud(dt);
    if (along >= 1 || h.elapsed >= h.duration) {
      s.x = h.to.x; s.y = h.to.y;
      this.finishHop(h);
    }
  }

  private emitCloud(dt: number): void {
    this.cloudTimer += dt;
    if (this.cloudTimer >= 90) {
      this.cloudTimer = 0;
      const s = this.state;
      this.fx.push({ kind: 'cloud', x: s.x - s.facing * 14, y: s.y + 2, age: 0, life: 600, scale: 0.75, vx: -s.facing * 10, vy: 4 });
    }
  }

  private updateFork(dt: number): void {
    const s = this.state;
    this.forkMs += dt;
    s.jumpZ = this.flyCloud ? (28 + 5 * Math.sin((this.time / 1000) * 6)) * this.unit : 0;
    this.breathe();
    // Glance down each road in turn: lean first, then turn the body.
    const slotMs = ANIM.fork.lookIntervalMs * 1.6;
    const slot = Math.floor(this.forkMs / slotMs);
    const swing = Math.sin(Math.PI * ((this.forkMs % slotMs) / slotMs));
    const c = this.forkCandidates[slot % Math.max(1, this.forkCandidates.length)];
    const dx = c ? c.x - s.x : 0;
    if (Math.abs(dx) > ANIM.facing.thresholdDx) this.updateFacing(dx);
    s.rotation = Math.sign(dx) * ANIM.fork.tiltRad * 0.6 * swing;
  }

  /** Slow chest rise on top of whatever the springs are doing. */
  private breathe(): void {
    const s = this.state;
    const w = (this.time / ANIM.idle.breathMs) * Math.PI * 2 + s.phase;
    s.scaleY += 0.016 * Math.sin(w);
    s.scaleX -= 0.009 * Math.sin(w);
  }

  private updateIdle(dt: number): void {
    const s = this.state;
    // Between two tiles of one run: keep the running pose exactly as it was.
    if (this.flowMs > 0) return;
    this.idleMs += dt;
    s.jumpZ = this.flyCloud ? lerp(s.jumpZ, (28 + 5 * Math.sin((this.time / 1000) * 6)) * this.unit, smoothFactor(dt, 260)) : 0;
    s.rotation = 0;
    this.breathe();
    if (this.flipT >= 1) s.flipScaleX = s.facing;
    this.applyReaction(dt);

    if (this.anticMs < 0 && this.idleMs >= this.nextAnticMs) this.playAntic();
    if (this.anticMs >= 0) {
      this.anticMs += dt;
      this.applyAntic(clamp(this.anticMs / this.anticDuration, 0, 1));
      if (this.anticMs >= this.anticDuration) {
        this.anticMs = -1;
        this.idleMs = 0;
        this.nextAnticMs = this.rollAnticDelay();
      }
    }
    if (this.flyCloud) this.emitCloud(dt);
  }

  /** Short acting beats after a tile resolves. */
  private applyReaction(dt: number): void {
    if (this.reactMs < 0) return;
    this.reactMs += dt;
    const s = this.state;
    const ms = this.reactMs;
    if (this.reactKind === 'happy') {
      // Two bounces, the second smaller.
      const first = 360, second = 260;
      const u = ms < first ? ms / first : (ms - first) / second;
      if (ms < first + second) s.jumpZ += (ms < first ? 20 : 9) * this.unit * 4 * u * (1 - u);
      if (ms >= first && ms - dt < first) this.squashVel -= 4;
      if (ms >= first + second && ms - dt < first + second) this.squashVel -= 2.4;
    } else if (this.reactKind === 'shocked') {
      s.rotation += -s.facing * 0.12 * Math.exp(-ms / 260) * Math.cos(ms / 45);
    } else {
      s.rotation += 0.09 * Math.sin(ms / 170) * Math.min(1, (1500 - ms) / 500);
    }
    if (ms > 1500) this.reactMs = -1;
  }

  /** Per-hero signature idle antic transforms (props are drawn in draw()). */
  private applyAntic(p: number): void {
    const s = this.state;
    const face = s.facing;
    switch (this.heroId) {
      case 'linghuchong': {
        const tiltEnd = 400 / 1700;
        if (p < tiltEnd) s.rotation = -0.14 * face * Ease.inOutSine(p / tiltEnd);
        else if (p < 0.8) s.rotation = -0.14 * face + 0.03 * face * Math.sin(((p - tiltEnd) / (0.8 - tiltEnd)) * Math.PI * 2 * 3);
        else {
          const hp = (p - 0.8) / 0.2;
          s.rotation = -0.14 * face * (1 - hp);
          s.jumpZ = 10 * Math.sin(Math.PI * hp);
        }
        break;
      }
      case 'guojing': {
        const inEnd = 350 / 1600;
        let k = 0;
        if (p < inEnd) k = Ease.outCubic(p / inEnd);
        else if (p < 0.8) k = 1;
        else k = 1 - Ease.inOutSine((p - 0.8) / 0.2);
        s.scaleX = lerp(s.scaleX, 1.14, k);
        s.scaleY = lerp(s.scaleY, 0.86, k);
        break;
      }
      case 'huangrong':
        s.jumpZ = 12 * Math.abs(Math.sin(p * Math.PI * 2));
        s.rotation = 0.05 * face * Math.sin(p * Math.PI * 4);
        break;
      case 'weixiaobao':
        if (p < 0.15) s.scaleY *= lerp(1, 0.88, p / 0.15);
        else if (p < 0.25) s.scaleY *= lerp(0.88, 1.04, (p - 0.15) / 0.1);
        if (p > 0.8) s.rotation = 0.10 * face * Math.sin(Math.PI * (p - 0.8) / 0.2);
        break;
      case 'yangguo':
        s.rotation = 0.06 * Math.sin(p * Math.PI * 2) * Math.sin(Math.PI * p);
        break;
      case 'zhangwuji':
        s.rotation = 0.03 * Math.sin(p * Math.PI * 4);
        break;
      case 'dongfang':
        s.rotation = 0.015 * Math.sin(p * Math.PI * 2);
        break;
      case 'saodiseng':
        s.rotation = 0.08 * Math.sin((this.anticMs / 1200) * Math.PI * 2) * Math.sin(Math.PI * p);
        break;
    }
  }

  private updateBonk(dt: number): void {
    const s = this.state;
    this.modeMs += dt;
    const approach = ANIM.hop.durationMs * ANIM.roadblock.bonkT;
    const mid = { x: lerp(this.bonkFrom.x, this.bonkBlocker.x, 0.5), y: lerp(this.bonkFrom.y, this.bonkBlocker.y, 0.5) };
    if (this.modeMs < approach) {
      const t = this.modeMs / approach;
      s.x = lerp(this.bonkFrom.x, mid.x, t);
      s.y = lerp(this.bonkFrom.y, mid.y, t);
      s.jumpZ = 20 * Math.sin(Math.PI * t);
      s.scaleX = 0.92; s.scaleY = 1.08;
    } else if (this.modeMs < approach + ANIM.roadblock.hitStopMs) {
      s.x = mid.x; s.y = mid.y; s.jumpZ = 0;
      s.scaleX = 0.72; s.scaleY = 1.25;
    } else {
      const t = clamp((this.modeMs - approach - ANIM.roadblock.hitStopMs) / 220, 0, 1);
      s.x = lerp(mid.x, this.bonkFrom.x, Ease.outCubic(t));
      s.y = lerp(mid.y, this.bonkFrom.y, Ease.outCubic(t));
      s.jumpZ = 18 * Math.sin(Math.PI * t);
      const e = Ease.outBack(t);
      s.scaleX = lerp(0.72, 1, e);
      s.scaleY = lerp(1.25, 1, e);
      if (t >= 1) {
        this.mode = 'idle';
        this.dizzyMs = ANIM.roadblock.dizzyMs;
        s.facing = s.facing === 1 ? -1 : 1;
        this.flipFrom = s.flipScaleX;
        this.flipT = 0;
        this.spawnDust(s.x, s.y, 0.8);
      }
    }
  }

  private updateWarpOut(dt: number): void {
    const s = this.state;
    this.modeMs += dt;
    const t = clamp(this.modeMs / 280, 0, 1);
    s.rotation = 4 * Math.PI * Ease.inCubic(t) * s.facing;
    const k = lerp(1, 0.1, t);
    s.scaleX = k; s.scaleY = k;
    s.alpha = lerp(1, 0.2, t);
    s.jumpZ = 0;
    if (t >= 1) {
      // 220ms camera pan happens while relocated; drop starts after it.
      s.x = this.warpTarget.x; s.y = this.warpTarget.y;
      s.rotation = 0;
      this.mode = 'warpDrop';
      this.modeMs = -220;
    }
  }

  private updateWarpDrop(dt: number): void {
    const s = this.state;
    this.modeMs += dt;
    if (this.modeMs < 0) {
      s.alpha = 0; s.jumpZ = 140; s.scaleX = 0.1; s.scaleY = 0.1;
      return;
    }
    const fall = 260, settle = 180;
    if (this.modeMs <= fall) {
      const t = this.modeMs / fall;
      s.jumpZ = 140 * (1 - t * t);
      s.scaleX = lerp(0.1, 0.9, t); s.scaleY = lerp(0.1, 1.1, t);
      s.alpha = lerp(0.2, 1, Math.min(1, t * 2));
    } else {
      const t = clamp((this.modeMs - fall) / settle, 0, 1);
      if (this.modeMs - dt < fall) {
        this.shakeePx = 4;
        this.spawnDust(s.x, s.y, 1.4);
        this.tileDepression = 1;
      }
      s.jumpZ = 0;
      const e = Ease.outBack(t);
      s.scaleX = lerp(1.38, 1, e);
      s.scaleY = lerp(0.62, 1, e);
      s.alpha = 1;
      if (t >= 1) this.mode = 'idle';
    }
  }

  private updateHeavenUp(dt: number): void {
    const s = this.state;
    this.modeMs += dt;
    const t = clamp(this.modeMs / this.modeDur, 0, 1);
    s.jumpZ = 120 * Ease.inOutSine(t);
    s.alpha = 1 - 0.85 * Ease.inCubic(t);
    s.rotation = 0.05 * Math.sin(t * Math.PI * 2);
    if (t >= 1) {
      s.x = this.warpTarget.x; s.y = this.warpTarget.y;
      this.mode = 'heavenDown';
      this.modeMs = 0;
    }
  }

  private updateHeavenDown(dt: number): void {
    const s = this.state;
    this.modeMs += dt;
    const t = clamp(this.modeMs / 420, 0, 1);
    s.jumpZ = 120 * (1 - Ease.outCubic(t)) + 4 * Math.sin(t * Math.PI * 3) * (1 - t);
    s.alpha = Math.min(1, t * 2);
    s.scaleX = 1 + 0.04 * Math.sin(t * Math.PI * 2);
    s.scaleY = 1 - 0.04 * Math.sin(t * Math.PI * 2);
    s.rotation = 0;
    if (t >= 1) {
      s.jumpZ = 0; s.alpha = 1; s.scaleX = 1; s.scaleY = 1;
      this.mode = 'idle';
    }
  }

  private spawnDust(x: number, y: number, scale: number): void {
    this.fx.push({ kind: 'dust', x, y, age: 0, life: 300, scale, vx: 0, vy: 0 });
  }

  private updateFx(dt: number): void {
    for (const p of this.fx) {
      p.age += dt;
      p.x += (p.vx * dt) / 1000;
      p.y += (p.vy * dt) / 1000;
    }
    this.fx = this.fx.filter((p) => p.age < p.life);
    for (const wp of this.winePops) wp.age += dt;
    this.winePops = this.winePops.filter((wp) => wp.age < 450);
  }

  // ---------------------------------------------------------------- draw
  /** Draw FX behind, ground shadow, clone twin, hero standee and idle props. */
  draw(ctx: CanvasRenderingContext2D, standee?: CanvasImageSource): void {
    const s = this.state;
    const img = standee ?? this.assets?.standees[this.heroId];
    const ox = this.crowd.x, oy = this.crowd.y;

    if (this.assets) {
      for (const p of this.fx) {
        const t = p.age / p.life;
        if (p.kind === 'dust') {
          const f = Math.min(5, 1 + Math.floor(t * 5));
          this.assets.drawFrame(ctx, 'dust-impact-strip', f, p.x + ox, p.y + oy, p.scale, 1 - t * 0.3);
        } else {
          const f = Math.min(5, Math.floor(t * 6));
          this.assets.drawFrame(ctx, 'status-overlays-sheet', f, p.x + ox, p.y + oy, p.scale, 1 - t, STATUS_ROW.cloud.row);
        }
      }
    }

    drawGroundShadow(ctx, s, ox, oy);

    if (this.cloneSplit && this.cloneHistory.length && img) {
      const target = this.time - 110;
      let c = this.cloneHistory[0].s;
      for (const h of this.cloneHistory) { if (h.t <= target) c = h.s; else break; }
      const parked = this.mode === 'idle' || this.mode === 'fork';
      ctx.save();
      ctx.translate(c.x + ox + (parked ? 14 : 0), c.y + oy - c.jumpZ + (parked ? -6 : 0));
      ctx.rotate(c.rot);
      ctx.scale(c.sx * c.flip, c.sy);
      ctx.globalAlpha = 0.62;
      ctx.shadowColor = 'rgba(255, 210, 80, 0.9)';
      ctx.shadowBlur = 10;
      this.drawStandee(ctx, img);
      ctx.restore();
    }

    if (img) {
      ctx.save();
      const wobble = this.dizzyMs > 0 ? 0.08 * Math.sin((this.time / 1000) * 10) : 0;
      const swayX = this.heroId === 'zhangwuji' && this.anticMs >= 0
        ? 4 * Math.sin((this.anticMs / this.anticDuration) * Math.PI * 4) : 0;
      ctx.translate(s.x + ox + swayX, s.y + oy - s.jumpZ);
      ctx.rotate(s.rotation + wobble);
      ctx.scale(s.scaleX * s.flipScaleX, s.scaleY);
      ctx.globalAlpha *= s.alpha;
      this.drawStandee(ctx, img);
      ctx.restore();
    }

    this.drawIdleProps(ctx, ox, oy);
    this.drawWinePops(ctx);
  }

  private drawStandee(ctx: CanvasRenderingContext2D, img: CanvasImageSource): void {
    const src = img as { width: number; height: number };
    const k = this.heroHeight / src.height;
    const w = src.width * k, h = src.height * k;
    ctx.drawImage(img, -w * ANIM.anchor.x, -h * ANIM.anchor.y, w, h);
  }

  private drawWinePops(ctx: CanvasRenderingContext2D): void {
    for (const wp of this.winePops) {
      const t = wp.age / 450;
      ctx.save();
      ctx.globalAlpha = 1 - t * t;
      ctx.font = 'bold 14px "Noto Sans CJK SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#3a2214';
      ctx.fillStyle = '#ffb347';
      const y = wp.y - 26 * Ease.outCubic(t);
      ctx.strokeText('-3两 🍶', wp.x, y);
      ctx.fillText('-3两 🍶', wp.x, y);
      ctx.restore();
    }
  }

  private drawIdleProps(ctx: CanvasRenderingContext2D, ox: number, oy: number): void {
    const a = this.assets;
    if (!a) return;
    const s = this.state;
    const cx = s.x + ox, feet = s.y + oy - s.jumpZ;
    const head = feet - this.heroHeight;
    const face = s.flipScaleX >= 0 ? 1 : -1;

    if (this.heroId === 'saodiseng') {
      a.drawProp(ctx, 'zen_halo', cx, head + this.heroHeight * 0.22, 1.1, 0, 0.55 + 0.25 * Math.sin(this.time / 400));
    }
    if (this.qinghuaActive && this.heroId === 'yangguo') {
      const t = this.time / 1000;
      a.drawProp(ctx, 'qinghua_thorn_petals', cx + 18 * Math.sin(t), head + ((t * 20) % (this.heroHeight + 20)), 0.7, t, 0.7);
    }

    if (this.anticMs < 0) return;
    const p = clamp(this.anticMs / this.anticDuration, 0, 1);
    const fade = Math.max(0, Math.min(1, p * 6, (1 - p) * 6));

    switch (this.heroId) {
      case 'linghuchong': {
        const lift = Math.min(1, p / 0.25);
        const gx = cx + face * lerp(20, 8, lift);
        const gy = lerp(feet - this.heroHeight * 0.45, head + this.heroHeight * 0.28, lift) - 2 * Math.sin(p * Math.PI * 6);
        a.drawProp(ctx, p < 0.2 ? 'gourd_upright' : 'gourd_tilt_sip', gx, gy, 0.7, face * -0.3 * lift, fade);
        if (p > 0.25 && p < 0.8) a.drawProp(ctx, 'rosy_cheeks', cx, head + this.heroHeight * 0.3, 0.8, 0, fade * (0.7 + 0.3 * Math.sin(p * 30)));
        if (p >= 0.8) a.drawProp(ctx, 'hiccup_bubble', cx + face * 26, head - 6 - 10 * (p - 0.8) * 5, 0.8, 0, fade);
        break;
      }
      case 'guojing': {
        const q = clamp((p - 0.2) / 0.6, 0, 1);
        if (q > 0 && q < 1) {
          const name = q < 0.33 ? 'palm_qi_small' : q < 0.66 ? 'palm_qi_mid' : 'palm_qi_large';
          a.drawProp(ctx, name, cx + face * 22, feet - this.heroHeight * 0.5, 0.8 + q * 0.5, 0, fade * (1 - q * 0.6));
          a.drawProp(ctx, 'palm_qi_large', cx, s.y + oy + 2, 0.6 + q * 1.2, 0, fade * 0.8 * (1 - q));
        }
        break;
      }
      case 'huangrong':
        a.drawProp(ctx, 'bamboo_staff_sparkle', cx, head - 6, 0.9, p * Math.PI * 4, fade);
        if (p > 0.55) a.drawProp(ctx, 'chicken_thought_bubble', cx + face * 30, head - 14, 0.85, 0, fade);
        break;
      case 'weixiaobao': {
        const t0 = 0.15, t1 = 0.15 + 700 / 1700;
        if (p >= t0 && p <= t1) {
          const u = (p - t0) / (t1 - t0);
          const dy = 55 * 4 * u * (1 - u);
          const frame = u < 0.33 ? 'die_five' : u < 0.66 ? 'die_tumble_a' : 'die_tumble_b';
          a.drawProp(ctx, frame, cx + face * 18, feet - this.heroHeight * 0.5 - dy, 0.55, u * Math.PI * 4, fade);
        } else if (p > t1) {
          a.drawProp(ctx, 'loaded_dice_pair', cx + face * 18, feet - this.heroHeight * 0.5, 0.6, 0, fade);
          a.drawProp(ctx, 'grin_sparkle', cx + face * 10, head + 14, 0.5 + 0.2 * Math.sin(p * 20), p * 3, fade);
        }
        break;
      }
      case 'yangguo': {
        const g = Math.sin(Math.PI * p);
        a.drawProp(ctx, 'sword_flash_glint', cx + lerp(-30, 30, p) * face, feet - this.heroHeight * 0.55, 0.9, 0, fade * g);
        if (p > 0.3 && p < 0.8) a.drawProp(ctx, 'eagle_feather', cx - face * 30, head + 10 + 20 * p, 0.7, p * 2, fade * 0.8);
        break;
      }
      case 'zhangwuji':
        a.drawProp(ctx, 'taiji_aura', cx, s.y + oy + 2, 1.3, (this.anticMs / 1600) * (Math.PI / 2), 0.35 * fade + 0.1);
        break;
      case 'dongfang': {
        const u = clamp(this.anticMs / 1200, 0, 1) * Math.PI * 2;
        const rx = 34, ry = this.heroHeight * 0.32;
        const nx = cx + rx * Math.sin(u);
        const ny = feet - this.heroHeight * 0.5 + ry * Math.sin(2 * u) * 0.5;
        a.drawProp(ctx, 'needle_thread_swirl', nx, ny, 0.7, u, fade);
        a.drawProp(ctx, 'red_silk_petals', cx - face * 26, head + 20 + 30 * p, 0.7, p * 3, fade * 0.85);
        break;
      }
      case 'saodiseng':
        a.drawProp(ctx, 'broom', cx + face * 22, feet - 18, 0.9, 0.08 * Math.sin((this.anticMs / 1200) * Math.PI * 2) * face, fade);
        a.drawProp(ctx, 'golden_leaves', cx + face * 30, feet - 6 - 8 * Math.sin(p * Math.PI), 0.6, p * 4, fade);
        break;
    }
  }
}

// ============================================================================
// StatusOverlayRenderer
// ============================================================================

export interface StatusInstance {
  kind: StatusKind;
  age: number;
  duration: number; // Infinity for persistent
  countdown?: number;
  seed: number;
}

export class StatusOverlayRenderer {
  private map = new Map<string, StatusInstance[]>();
  private rng = new Rng(777);

  constructor(public assets?: AnimationAssets) {}

  add(ownerId: string, kind: StatusKind, durationMs = Infinity, countdown?: number): void {
    const list = this.map.get(ownerId) ?? [];
    const existing = list.find((s) => s.kind === kind);
    if (existing) {
      existing.duration = durationMs;
      existing.countdown = countdown;
      if (kind === 'sweat') existing.age = 0;
    } else {
      list.push({ kind, age: 0, duration: durationMs, countdown, seed: this.rng.next() * 100 });
    }
    this.map.set(ownerId, list);
  }

  remove(ownerId: string, kind: StatusKind): void {
    const list = this.map.get(ownerId);
    if (list) this.map.set(ownerId, list.filter((s) => s.kind !== kind));
  }

  setBombCountdown(ownerId: string, countdown: number): void {
    const s = this.map.get(ownerId)?.find((i) => i.kind === 'bomb');
    if (s) s.countdown = countdown;
  }

  has(ownerId: string, kind: StatusKind): boolean {
    return !!this.map.get(ownerId)?.some((s) => s.kind === kind);
  }

  update(dtMs: number, speedMult = 1): void {
    const dt = Math.min(dtMs, ANIM.dtClampSec * 1000) * speedMult;
    for (const [id, list] of this.map) {
      for (const s of list) s.age += dt;
      this.map.set(id, list.filter((s) => s.age < s.duration));
    }
  }

  /**
   * Draw overlays for one owner. (hx, hy) is the hero foot position;
   * heroHeight positions the head anchor at hy - heroHeight - 10.
   */
  draw(ctx: CanvasRenderingContext2D, ownerId: string, hx: number, hy: number, heroHeight: number): void {
    const list = this.map.get(ownerId);
    if (!list) return;
    const headY = hy - heroHeight - 10;
    for (const s of list) {
      switch (s.kind) {
        case 'dizzy': this.drawDizzy(ctx, hx, headY - 6, s); break;
        case 'sleep':
          this.drawDizzy(ctx, hx, headY - 6, s);
          this.assets?.drawStatus(ctx, 'sleep', s.age, hx + 26, headY - 18, 0.8);
          break;
        case 'sweat': this.drawSweat(ctx, hx + 18, headY + heroHeight * 0.22, s); break;
        case 'chicken': this.drawChicken(ctx, hx, headY - 8, s); break;
        case 'peach': this.drawPeach(ctx, hx, headY, heroHeight, s); break;
        case 'bomb': this.drawBomb(ctx, hx + 24, headY - 4, s); break;
        case 'reverse': this.drawReverse(ctx, hx, hy, headY, s); break;
        case 'cloud': this.assets?.drawStatus(ctx, 'cloud', s.age, hx, hy + 2, 1); break;
      }
    }
  }

  private drawDizzy(ctx: CanvasRenderingContext2D, x: number, y: number, s: StatusInstance): void {
    const t = s.age / 1000;
    const img = this.assets?.sheetImage('status-overlays-sheet');
    const stars: { depth: number; x: number; y: number; k: number }[] = [];
    for (let k = 0; k < 3; k++) {
      const a = t * 4.5 + (k * Math.PI * 2) / 3 + s.seed;
      stars.push({ depth: Math.sin(a), x: x + 22 * Math.cos(a), y: y + 7 * Math.sin(a), k });
    }
    stars.sort((p, q) => p.depth - q.depth);
    for (const st of stars) {
      const sc = 0.28 + 0.08 * (st.depth + 1) / 2;
      if (img && this.assets) {
        // use star from frame 0 of dizzy row (contains 3 stars) -> draw single star procedurally for exact orbit
      }
      this.drawStar(ctx, st.x, st.y, 9 * (sc / 0.32), t * 2 + st.k);
    }
  }

  private drawStar(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rot: number): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 4;
      const rr = i % 2 === 0 ? r : r * 0.4;
      const px = Math.cos(a) * rr, py = Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = '#ffd23f';
    ctx.strokeStyle = '#5a3414';
    ctx.lineWidth = 1.4;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private drawSweat(ctx: CanvasRenderingContext2D, x: number, y: number, s: StatusInstance): void {
    const a = this.assets;
    if (!a) return;
    const t = s.age;
    let frame = 0, dy = 0, scale = 1, alpha = 1;
    if (t < 100) { frame = t < 50 ? 0 : 1; scale = lerp(0, 1.15, t / 100); }
    else if (t < 520) { const u = (t - 100) / 420; frame = 2 + Math.min(2, Math.floor(u * 3)); dy = 14 * u; scale = 1.15 - 0.15 * u; }
    else { frame = 5; dy = 14; alpha = clamp(1 - (t - 520) / 80, 0, 1); }
    if (s.duration !== Infinity && s.age > 600 && s.duration > 600) {
      // repeat cycle for long-lived sweat
    }
    const cycle = s.age % 1400;
    if (s.duration > 700 && s.age >= 600) {
      return this.drawSweat(ctx, x, y, { ...s, age: cycle, duration: Infinity });
    }
    a.drawFrame(ctx, 'status-overlays-sheet', frame, x, y + dy, 0.7 * scale, alpha, STATUS_ROW.sweat.row);
  }

  private drawChicken(ctx: CanvasRenderingContext2D, x: number, y: number, s: StatusInstance): void {
    const t = s.age / 1000;
    const bounce = 14 * Math.abs(Math.sin(t * 6));
    const fadeIn = clamp(s.age / 120, 0, 1);
    const fadeOut = s.duration === Infinity ? 1 : clamp((s.duration - s.age) / 200, 0, 1);
    this.assets?.drawStatus(ctx, 'chicken', s.age, x, y - bounce, 0.9, Math.min(fadeIn, fadeOut));
  }

  private drawPeach(ctx: CanvasRenderingContext2D, x: number, y: number, heroHeight: number, s: StatusInstance): void {
    const a = this.assets;
    if (!a) return;
    const count = 6;
    const t = s.age / 1000;
    for (let i = 0; i < count; i++) {
      const ph = s.seed + i * 1.7;
      const life = 2.2;
      const local = (t + i * 0.37) % life;
      const prog = local / life;
      const px = x - 30 + ((i * 13) % 60) + (-18 * local) / 3 + 4 * Math.sin(local * 3 + ph);
      const py = y - 20 + 22 * local + prog * heroHeight * 0.6;
      const alpha = Math.sin(Math.PI * prog);
      a.drawFrame(ctx, 'status-overlays-sheet', (i + Math.floor(t * 8)) % 6, px, py, 0.32, alpha * 0.95, STATUS_ROW.peach.row);
    }
  }

  private drawBomb(ctx: CanvasRenderingContext2D, x: number, y: number, s: StatusInstance): void {
    const cd = s.countdown ?? 3;
    const hz = cd >= 3 ? 2 : cd === 2 ? 4 : 8;
    const pulse = 1 + 0.08 * Math.sin((s.age / 1000) * hz * Math.PI * 2);
    this.assets?.drawStatus(ctx, 'bomb', s.age, x, y, 0.85 * pulse);
    if (cd === 1 && Math.sin((s.age / 1000) * 8 * Math.PI * 2) > 0) {
      ctx.save();
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = '#ff3030';
      ctx.beginPath();
      ctx.arc(x - 2, y + 6, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.save();
    ctx.font = 'bold 15px "Noto Sans CJK SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#3a2214';
    ctx.fillStyle = cd === 1 ? '#ff595e' : '#fff4dc';
    ctx.strokeText(String(cd), x - 2, y + 7);
    ctx.fillText(String(cd), x - 2, y + 7);
    ctx.restore();
  }

  private drawReverse(ctx: CanvasRenderingContext2D, x: number, feetY: number, headY: number, s: StatusInstance): void {
    const t = s.age / 1000;
    // orbit ring around feet
    ctx.save();
    ctx.strokeStyle = 'rgba(127, 211, 216, 0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(x, feetY + 2, 28, 9, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    this.assets?.drawStatus(ctx, 'reverse', s.age, x + 26, headY - 2, 0.7);
    void t;
  }
}

// ============================================================================
// SkillCutInController — 0.8s / 48 frames
// ============================================================================

export interface CutInRequest {
  heroId: HeroId;
  title: string;
  side?: 'left' | 'right';
  portrait?: CanvasImageSource;
}

export class SkillCutInController {
  private req: CutInRequest | null = null;
  private ms = 0;
  private queue: CutInRequest[] = [];
  active = false;

  constructor(public assets?: AnimationAssets) {}

  play(req: CutInRequest): void {
    if (this.active) { this.queue.push(req); return; }
    this.req = { ...req, portrait: req.portrait ?? this.assets?.portraits[req.heroId] };
    this.ms = 0;
    this.active = true;
  }

  update(dtMs: number, speedMult = 1): void {
    if (!this.active) return;
    // 2x speed compresses 800ms to ~450ms (spec §5)
    const rate = speedMult > 1 ? 800 / 450 : 1;
    this.ms += Math.min(dtMs, ANIM.dtClampSec * 1000) * rate;
    if (this.ms >= ANIM.cutIn.durationMs) {
      this.active = false;
      this.req = null;
      const n = this.queue.shift();
      if (n) this.play(n);
    }
  }

  /** Screen-space overlay. Call after world rendering. */
  draw(ctx: CanvasRenderingContext2D, viewW: number, viewH: number): void {
    if (!this.active || !this.req) return;
    const t = this.ms; // 0..800
    const frame = (t / 800) * 48;
    const side = this.req.side ?? 'left';
    const dir = side === 'left' ? 1 : -1;
    const cy = viewH * 0.5;
    const tilt = (-6 * Math.PI) / 180;
    const accent = HERO_ACCENT[this.req.heroId];

    // exit progress
    const exit = clamp((t - 600) / 200, 0, 1);

    ctx.save();
    // background dim
    const dimIn = clamp(t / 120, 0, 1);
    ctx.fillStyle = 'rgba(15, 10, 6, ' + (0.25 * dimIn * (1 - exit)).toFixed(3) + ')';
    ctx.fillRect(0, 0, viewW, viewH);

    // diagonal banner wipe (frames 0–7): scaleX 0 -> 1 easeOutExpo
    const wipe = Ease.outExpo(clamp(t / 120, 0, 1));
    const bannerH = 118 * (1 - Ease.inCubic(exit));
    ctx.save();
    ctx.translate(viewW / 2, cy);
    ctx.rotate(tilt);
    ctx.scale(wipe, 1);
    const bw = viewW * 1.2;
    const grad = ctx.createLinearGradient(0, -bannerH / 2, 0, bannerH / 2);
    grad.addColorStop(0, '#8f1d1a');
    grad.addColorStop(0.5, '#c8281f');
    grad.addColorStop(1, '#7a1714');
    ctx.fillStyle = grad;
    ctx.fillRect(-bw / 2, -bannerH / 2, bw, bannerH);
    ctx.fillStyle = '#e8b84a';
    ctx.fillRect(-bw / 2, -bannerH / 2, bw, Math.min(5, bannerH / 2));
    ctx.fillRect(-bw / 2, bannerH / 2 - Math.min(5, bannerH / 2), bw, Math.min(5, bannerH / 2));
    // accent stripe in hero color
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = accent;
    ctx.fillRect(-bw / 2, bannerH / 2 - 14, bw, 6);
    ctx.restore();

    // speedlines (frames 5–14) vx = 1800 px/s
    if (frame >= 5 && frame <= 30) {
      const sl = clamp((t - 80) / 150, 0, 1);
      ctx.save();
      ctx.translate(viewW / 2, cy);
      ctx.rotate(tilt);
      ctx.globalAlpha = 0.55 * (1 - exit) * (frame > 14 ? 1 - (frame - 14) / 16 : 1);
      ctx.strokeStyle = '#fff1cf';
      for (let i = 0; i < 12; i++) {
        const yy = -52 + i * 9.5;
        const len = 80 + ((i * 37) % 90);
        const x = dir * (((t - 80) / 1000) * 1800 - i * 60) % (viewW + 200);
        ctx.lineWidth = 1 + (i % 3);
        ctx.beginPath();
        ctx.moveTo(x - dir * len, yy);
        ctx.lineTo(x, yy);
        ctx.stroke();
      }
      ctx.restore();
      void sl;
    }

    // portrait slide-in (frames 5–14): offsetX -260 -> 0 easeOutBack(1.35)
    const pin = Ease.outBack(clamp((t - 80) / 150, 0, 1), 1.35 * 1.7);
    let px = lerp(-260, 0, pin) * dir;
    const drift = 12 * clamp((t - 200) / 400, 0, 1) * dir;
    px += drift;
    if (exit > 0) px += 320 * Ease.inQuart(exit) * dir;
    const portraitX = side === 'left' ? viewW * 0.28 + px : viewW * 0.72 + px;
    const pSize = 150;
    if (this.req.portrait && frame >= 5) {
      ctx.save();
      ctx.translate(portraitX, cy - 6);
      ctx.rotate(tilt * 0.5);
      ctx.beginPath();
      ctx.arc(0, 0, pSize / 2 + 5, 0, Math.PI * 2);
      ctx.fillStyle = '#e8b84a';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#3a2214';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, pSize / 2, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(this.req.portrait, -pSize / 2, -pSize / 2, pSize, pSize);
      ctx.restore();
    }

    // ink-gold slash gleam across hold (frames 12–36)
    if (this.assets && frame >= 12 && frame <= 40) {
      const f = Math.min(5, Math.floor(((frame - 12) / 28) * 6));
      const gx = side === 'left' ? viewW * 0.62 : viewW * 0.38;
      this.assets.drawFrame(ctx, 'skill-slash-fx-strip', f, gx, cy, 1.6, 0.55 * (1 - exit));
    }

    // calligraphy title slam (frames 12–36): scale 1.7 -> 1.0 in 90ms, 3px micro-shake
    if (frame >= 12 && exit < 1) {
      const slam = clamp((t - 200) / 90, 0, 1);
      const sc = lerp(1.7, 1.0, Ease.outCubic(slam)) * (1 - 0.3 * exit);
      const shake = slam < 1 ? 0 : 3 * Math.sin(t * 0.9) * Math.max(0, 1 - (t - 290) / 120);
      const tx = (side === 'left' ? viewW * 0.62 : viewW * 0.38) + shake;
      ctx.save();
      ctx.translate(tx, cy + shake * 0.5);
      ctx.rotate(tilt);
      ctx.scale(sc, sc);
      ctx.globalAlpha = (1 - exit) * clamp(slam * 2, 0, 1);
      ctx.font = 'bold 54px "Noto Serif CJK SC", "Noto Serif CJK TC", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 10;
      ctx.strokeStyle = '#3a2214';
      ctx.strokeText(this.req.title, 0, 0);
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#e8b84a';
      ctx.strokeText(this.req.title, 0, 0);
      const tg = ctx.createLinearGradient(0, -30, 0, 30);
      tg.addColorStop(0, '#fff6d0');
      tg.addColorStop(1, '#ffd166');
      ctx.fillStyle = tg;
      ctx.fillText(this.req.title, 0, 0);
      ctx.restore();
    }
    ctx.restore();
  }
}

// ============================================================================
// YuanbaoShowerSystem
// ============================================================================

type CoinPhase = 'fountain' | 'magnet' | 'done';

interface Coin {
  active: boolean;
  x: number; y: number;
  vx: number; vy: number;
  groundY: number;
  bounced: boolean;
  phase: CoinPhase;
  age: number;
  magnetT: number;
  p0: Vec2; p1: Vec2; p2: Vec2; p3: Vec2;
  target: Vec2;
  spinPhase: number;
  delay: number;
  trail: Vec2[];
}

interface DeltaText {
  x: number; y: number;
  text: string;
  positive: boolean;
  age: number;
}

interface Sparkle { x: number; y: number; age: number; life: number; r: number }

export class YuanbaoShowerSystem {
  private coins: Coin[] = [];
  private texts: DeltaText[] = [];
  private sparkles: Sparkle[] = [];
  private rng = new Rng(20261228);
  /** Recipient counter bump scale (1.0 -> 1.22 -> 1.0 over 110ms). Read by HUD. */
  counterBump = 1;
  private bumpMs = -1;
  onArrive?: () => void;

  constructor(public assets?: AnimationAssets, poolSize = 64) {
    for (let i = 0; i < poolSize; i++) {
      this.coins.push({
        active: false, x: 0, y: 0, vx: 0, vy: 0, groundY: 0, bounced: false, phase: 'done', age: 0, magnetT: 0,
        p0: { x: 0, y: 0 }, p1: { x: 0, y: 0 }, p2: { x: 0, y: 0 }, p3: { x: 0, y: 0 }, target: { x: 0, y: 0 },
        spinPhase: 0, delay: 0, trail: [],
      });
    }
  }

  static coinCount(amount: number): number {
    return clamp(Math.ceil(Math.abs(amount) / 80), 4, 18);
  }

  /**
   * Launch a shower from world source (sx, sy) toward the recipient plaque coin icon (screen coords).
   * If the camera transforms world->screen, pass screen coordinates for both.
   */
  spawn(source: Vec2, hudTarget: Vec2, amount: number, label?: string): void {
    const n = YuanbaoShowerSystem.coinCount(amount);
    let spawned = 0;
    for (const c of this.coins) {
      if (spawned >= n) break;
      if (c.active) continue;
      c.active = true;
      c.x = source.x; c.y = source.y - 20;
      c.vx = this.rng.range(-140, 140);
      c.vy = this.rng.range(-280, -170);
      c.groundY = source.y + this.rng.range(-8, 8);
      c.bounced = false;
      c.phase = 'fountain';
      c.age = 0;
      c.magnetT = 0;
      c.target = { x: hudTarget.x, y: hudTarget.y };
      c.spinPhase = this.rng.range(0, 8);
      c.delay = spawned * 12;
      c.trail = [];
      spawned++;
    }
    const positive = amount >= 0;
    this.texts.push({
      x: source.x, y: source.y - 40,
      text: label ?? (positive ? '+' : '-') + Math.abs(amount) + '两',
      positive, age: 0,
    });
  }

  /** Floating delta text without coins (e.g. small quirk costs). */
  popText(x: number, y: number, text: string, positive: boolean): void {
    this.texts.push({ x, y, text, positive, age: 0 });
  }

  get activeCoins(): number { return this.coins.filter((c) => c.active).length; }

  update(dtMs: number, speedMult = 1): void {
    const dt = Math.min(dtMs, ANIM.dtClampSec * 1000) * speedMult;
    const dts = dt / 1000;
    for (const c of this.coins) {
      if (!c.active) continue;
      if (c.delay > 0) { c.delay -= dt; continue; }
      c.age += dt;
      if (c.phase === 'fountain') {
        c.vy += 760 * dts;
        c.x += c.vx * dts;
        c.y += c.vy * dts;
        if (c.vy > 0 && c.y >= c.groundY) {
          if (!c.bounced) {
            c.y = c.groundY;
            c.vy *= -0.42;
            c.bounced = true;
            this.sparkles.push({ x: c.x, y: c.y, age: 0, life: 220, r: 6 });
          }
        }
        if (c.age >= 540) {
          c.phase = 'magnet';
          c.magnetT = 0;
          c.p0 = { x: c.x, y: c.y };
          c.p3 = { x: c.target.x, y: c.target.y };
          c.p1 = { x: c.x + c.vx * 0.15, y: c.y - 60 };
          c.p2 = { x: lerp(c.x, c.target.x, 0.7), y: lerp(c.y, c.target.y, 0.5) - 40 };
        }
      } else if (c.phase === 'magnet') {
        c.magnetT += dt / 360;
        const e = Ease.inCubic(clamp(c.magnetT, 0, 1)) * 0.6 + clamp(c.magnetT, 0, 1) * 0.4;
        const p = cubicBezier(c.p0, c.p1, c.p2, c.p3, e);
        c.trail.push({ x: c.x, y: c.y });
        if (c.trail.length > 5) c.trail.shift();
        c.x = p.x; c.y = p.y;
        if (c.magnetT >= 1) {
          c.active = false;
          this.bumpMs = 0;
          this.sparkles.push({ x: c.x, y: c.y, age: 0, life: 200, r: 8 });
          if (this.onArrive) this.onArrive();
        }
      }
      c.spinPhase += (dt / 1000) * 16;
    }
    for (const s of this.sparkles) s.age += dt;
    this.sparkles = this.sparkles.filter((s) => s.age < s.life);
    for (const t of this.texts) t.age += dt;
    this.texts = this.texts.filter((t) => t.age < 820);

    if (this.bumpMs >= 0) {
      this.bumpMs += dt;
      const u = this.bumpMs / 110;
      this.counterBump = u >= 1 ? 1 : 1 + 0.22 * Math.sin(Math.PI * u);
      if (u >= 1) this.bumpMs = -1;
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    for (const c of this.coins) {
      if (!c.active || c.delay > 0) continue;
      if (c.phase === 'magnet') {
        for (let i = 0; i < c.trail.length; i++) {
          const p = c.trail[i];
          ctx.save();
          ctx.globalAlpha = 0.15 + 0.5 * (i / c.trail.length);
          ctx.fillStyle = '#ffe08a';
          ctx.beginPath();
          ctx.arc(p.x, p.y, 2 + i * 0.6, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
      const frame = Math.floor(c.spinPhase) % 8;
      const scale = c.phase === 'magnet' ? lerp(1, 0.6, clamp(c.magnetT, 0, 1)) : 1;
      if (this.assets?.sheetImage('yuanbao-spin-strip')) {
        this.assets.drawFrame(ctx, 'yuanbao-spin-strip', frame, c.x, c.y, 0.55 * scale);
      } else {
        ctx.save();
        ctx.fillStyle = '#f4b52a';
        ctx.beginPath();
        ctx.ellipse(c.x, c.y, 12 * scale, 7 * scale, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
    for (const s of this.sparkles) {
      const t = s.age / s.life;
      ctx.save();
      ctx.globalAlpha = 1 - t;
      ctx.fillStyle = '#fff6c8';
      ctx.translate(s.x, s.y);
      ctx.rotate(t * 2);
      const r = s.r * (1 + t);
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        const rr = i % 2 === 0 ? r : r * 0.35;
        if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    for (const t of this.texts) this.drawDelta(ctx, t);
  }

  private drawDelta(ctx: CanvasRenderingContext2D, d: DeltaText): void {
    const a = d.age;
    let scale = 1;
    if (a < 120) {
      const u = a / 120;
      scale = u < 0.6 ? lerp(0.5, 1.25, Ease.outCubic(u / 0.6)) : lerp(1.25, 1.0, (u - 0.6) / 0.4);
    }
    const rise = 42 * Ease.outCubic(clamp(a / 570, 0, 1));
    const alpha = a < 570 ? 1 : clamp(1 - (a - 570) / 250, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(d.x, d.y - rise);
    ctx.scale(scale, scale);
    ctx.font = 'bold 26px "Noto Sans CJK SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3 * 2;
    ctx.strokeStyle = '#3a2214';
    ctx.strokeText(d.text, 0, 0);
    ctx.fillStyle = d.positive ? '#ffd166' : '#ff595e';
    ctx.fillText(d.text, 0, 0);
    ctx.restore();
  }
}

// ============================================================================
// ThreeChestChoreographer
// ============================================================================

type ChestPhase = 'hidden' | 'drop' | 'shuffle' | 'idle' | 'reveal' | 'done';

interface ChestState {
  slot: number;        // current slot 0..2
  x: number;
  content: 'good' | 'curse';
  label: string;
}

export interface ChestLayout {
  centerX: number;
  centerY: number;
  spacing: number;
}

export class ThreeChestChoreographer {
  phase: ChestPhase = 'hidden';
  private ms = 0;
  private chests: ChestState[] = [];
  private swaps: [number, number][] = [];
  private swapIndex = 0;
  hovered = -1;
  picked = -1;
  pickedGood = false;
  pickedLabel = '';
  missedLabels: string[] = [];
  layout: ChestLayout;
  onRevealDone?: () => void;

  constructor(public assets?: AnimationAssets, layout: ChestLayout = { centerX: 640, centerY: 380, spacing: 190 }, private rng = new Rng(31415)) {
    this.layout = layout;
  }

  get waitingForPick(): boolean { return this.phase === 'idle'; }

  /** Drop in 3 chests (1 blessing, 2 curses) and start shuffle. */
  show(goodSlot = Math.floor(this.rng.next() * 3)): void {
    this.chests = [0, 1, 2].map((i) => ({ slot: i, x: this.slotX(i), content: i === goodSlot ? 'good' : 'curse', label: '' }));
    this.phase = 'drop';
    this.ms = 0;
    this.picked = -1;
    this.hovered = -1;
    this.swaps = [];
    for (let i = 0; i < 4; i++) {
      const a = Math.floor(this.rng.next() * 3);
      let b = Math.floor(this.rng.next() * 2);
      if (b >= a) b++;
      this.swaps.push([a, b]);
    }
    this.swapIndex = 0;
  }

  private slotX(slot: number): number {
    return this.layout.centerX + (slot - 1) * this.layout.spacing;
  }

  /** Hit test in screen coords; returns chest index or -1. */
  hitTest(x: number, y: number): number {
    if (this.phase !== 'idle') return -1;
    for (let i = 0; i < this.chests.length; i++) {
      const cx = this.chests[i].x;
      if (Math.abs(x - cx) < 64 && y > this.layout.centerY - 120 && y < this.layout.centerY + 10) return i;
    }
    return -1;
  }

  setHover(index: number): void { this.hovered = index; }

  /** Player picks a chest. Result comes from the engine (CHEST_PICK). */
  pick(index: 0 | 1 | 2, good: boolean, label = '', missedLabels: string[] = []): void {
    if (this.phase !== 'idle') return;
    this.picked = index;
    this.pickedGood = good;
    this.pickedLabel = label;
    this.missedLabels = missedLabels;
    this.chests[index].content = good ? 'good' : 'curse';
    this.phase = 'reveal';
    this.ms = 0;
  }

  update(dtMs: number, speedMult = 1): void {
    if (this.phase === 'hidden' || this.phase === 'done') return;
    const dt = Math.min(dtMs, ANIM.dtClampSec * 1000) * speedMult;
    this.ms += dt;
    if (this.phase === 'drop') {
      if (this.ms >= 320 + 70 * 2) { this.phase = 'shuffle'; this.ms = 0; }
    } else if (this.phase === 'shuffle') {
      const idx = Math.floor(this.ms / 200);
      if (idx > this.swapIndex && this.swapIndex < this.swaps.length) {
        // commit completed swaps
        while (this.swapIndex < Math.min(idx, this.swaps.length)) {
          const [a, b] = this.swaps[this.swapIndex];
          const ca = this.chests.find((c) => c.slot === a);
          const cb = this.chests.find((c) => c.slot === b);
          if (ca && cb) { ca.slot = b; cb.slot = a; }
          this.swapIndex++;
        }
      }
      if (this.ms >= 800) {
        for (const c of this.chests) c.x = this.slotX(c.slot);
        this.phase = 'idle';
        this.ms = 0;
      }
    } else if (this.phase === 'reveal') {
      if (this.ms >= 1200) {
        this.phase = 'done';
        if (this.onRevealDone) this.onRevealDone();
      }
    }
  }

  hide(): void { this.phase = 'hidden'; }

  draw(ctx: CanvasRenderingContext2D): void {
    if (this.phase === 'hidden') return;
    const L = this.layout;
    for (let i = 0; i < this.chests.length; i++) {
      const c = this.chests[i];
      let x = this.slotX(c.slot);
      let y = L.centerY;
      let jump = 0;
      let sx = 1, sy = 1;
      let rot = 0;
      let frame: number = CHEST_FRAME.idle;
      let alpha = 1;
      let scale = 1;

      if (this.phase === 'drop') {
        const local = this.ms - i * 70;
        if (local < 0) continue;
        const t = clamp(local / 320, 0, 1);
        y = L.centerY + -160 * (1 - Ease.outBounce(t));
        if (t >= 1) {
          const s = clamp((local - 320) / 120, 0, 1);
          if (s < 1) { sx = lerp(1.28, 1, Ease.outBack(s)); sy = lerp(0.72, 1, Ease.outBack(s)); frame = s < 0.5 ? CHEST_FRAME.squash : CHEST_FRAME.idle; }
        }
      } else if (this.phase === 'shuffle') {
        const idx = Math.min(3, Math.floor(this.ms / 200));
        const u = clamp((this.ms % 200) / 200, 0, 1);
        const sw = this.swaps[idx];
        if (sw && (c.slot === sw[0] || c.slot === sw[1])) {
          const target = c.slot === sw[0] ? sw[1] : sw[0];
          x = lerp(this.slotX(c.slot), this.slotX(target), Ease.inOutSine(u));
          const upper = c.slot < target ? -1 : 1;
          jump = 38 * Math.sin(Math.PI * u) * -upper;
          frame = u > 0.2 && u < 0.8 ? CHEST_FRAME.bounce : CHEST_FRAME.idle;
          sx = 1 - 0.06 * Math.sin(Math.PI * u);
          sy = 1 + 0.08 * Math.sin(Math.PI * u);
        } else {
          x = this.slotX(c.slot);
        }
      } else if (this.phase === 'idle') {
        x = this.slotX(c.slot);
        rot = 0.05 * Math.sin((this.ms / 1100) * Math.PI * 2 + i);
        if (this.hovered === i) {
          jump = -10;
          scale = 1.1;
          rot = 0.09 * Math.sin((this.ms / 220) * Math.PI * 2);
        }
      } else if (this.phase === 'reveal' || this.phase === 'done') {
        x = this.slotX(c.slot);
        const t = this.ms;
        if (i === this.picked) {
          if (t < 100) { const u = t / 100; sx = lerp(1, 1.25, u); sy = lerp(1, 0.75, u); frame = CHEST_FRAME.squash; }
          else if (t < 220) { const u = (t - 100) / 120; jump = -36 * Math.sin(Math.PI * u * 0.5); sx = 0.92; sy = 1.12; frame = CHEST_FRAME.bounce; }
          else if (t < 340) { frame = CHEST_FRAME.crack; jump = -6; }
          else { frame = CHEST_FRAME.open; }
          if (t > 1020) { const u = clamp((t - 1020) / 180, 0, 1); scale = 1 - u; alpha = 1 - u; }
        } else {
          if (t < 450) { rot = 0.05 * Math.sin((t / 1100) * Math.PI * 2 + i); }
          else {
            frame = CHEST_FRAME.peek;
            alpha = 0.75;
            const u = clamp((t - 450) / 160, 0, 1);
            scale = lerp(0.9, 1, Ease.outBack(u));
          }
          if (t > 1020) { const u = clamp((t - 1020) / 180, 0, 1); scale *= 1 - u; alpha *= 1 - u; }
        }
      }

      ctx.save();
      ctx.translate(x, y + jump);
      ctx.rotate(rot);
      ctx.scale(sx * scale, sy * scale);
      ctx.globalAlpha = alpha;
      if (this.phase === 'idle' && this.hovered === i) {
        ctx.shadowColor = 'rgba(255, 205, 80, 0.95)';
        ctx.shadowBlur = 22;
      }
      if (this.assets?.sheetImage('chest-choreography-strip')) {
        this.assets.drawFrame(ctx, 'chest-choreography-strip', frame, 0, 0, 1.25);
      } else {
        ctx.fillStyle = '#8e2b1e';
        ctx.fillRect(-60, -110, 120, 110);
      }
      ctx.restore();

      // reveal extras
      if ((this.phase === 'reveal' || this.phase === 'done') && this.ms >= 340) {
        if (i === this.picked) {
          const t = this.ms - 340;
          if (this.pickedGood) {
            // peach petals burst
            for (let k = 0; k < 7; k++) {
              const a = -Math.PI + (k / 6) * Math.PI;
              const d = Math.min(90, t * 0.18);
              this.assets?.drawFrame(ctx, 'status-overlays-sheet', k % 6, x + Math.cos(a) * d, y - 70 + Math.sin(a) * d + t * 0.03, 0.35, clamp(1 - t / 700, 0, 1), STATUS_ROW.peach.row);
            }
          } else {
            ctx.save();
            ctx.globalAlpha = clamp(1 - t / 700, 0, 1) * 0.8;
            ctx.fillStyle = '#6b3fa0';
            for (let k = 0; k < 5; k++) {
              const a = -Math.PI + (k / 4) * Math.PI;
              const d = Math.min(60, t * 0.15);
              ctx.beginPath();
              ctx.arc(x + Math.cos(a) * d, y - 80 + Math.sin(a) * d * 0.6 - t * 0.02, 14 + k * 2, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.restore();
            this.assets?.drawStatus(ctx, 'sweat', t, x + 50, y - 120, 0.8);
          }
          if (this.pickedLabel) this.drawLabel(ctx, x, y - 150, this.pickedLabel, this.pickedGood, clamp(t / 160, 0, 1));
        } else if (this.ms >= 450) {
          const mi = this.missedLabels.shift !== undefined ? this.missedLabels[i < this.picked ? i : i - 1] : undefined;
          if (mi) this.drawLabel(ctx, x, y - 140, mi, false, 0.8 * clamp((this.ms - 450) / 160, 0, 1));
        }
      }
    }
  }

  private drawLabel(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, good: boolean, pop: number): void {
    const sc = lerp(0.4, 1, Ease.outBack(pop));
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(sc, sc);
    ctx.globalAlpha = pop;
    ctx.font = 'bold 22px "Noto Sans CJK SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width + 28;
    ctx.fillStyle = 'rgba(255, 244, 220, 0.95)';
    ctx.strokeStyle = '#3a2214';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-w / 2, -20, w, 40, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = good ? '#b8741a' : '#a0306a';
    ctx.fillText(text, 0, 1);
    ctx.restore();
  }
}

// ============================================================================
// MiniGameMotion — 4P mini-game locomotion & tactile juice
// ============================================================================

export type MiniGameId = 'catch_gold' | 'flag_reflex' | 'qinggong_sprint';

export class MiniGameMotion {
  readonly state: SpriteMotionState;
  hitStopMs = 0;
  dizzyMs = 0;
  timeScale = 1;
  private squashMs = 0;
  private squashFrom: [number, number] = [1, 1];
  private squashDur = 140;
  private hopMs = -1;
  private hopDur = 220;
  private hopHeight = 26;
  private slumpMs = 0;
  private dist = 0;
  private lastVxSign = 0;
  private dashMs = -1;
  private victoryMs = -1;
  private time = 0;
  dustRequests: Vec2[] = [];

  constructor(public heroId: HeroId, x: number, y: number) {
    this.state = createMotionState(x, y);
  }

  /** Scale factor to apply to horizontal velocity while dizzy. */
  get velocityDamp(): number { return this.dizzyMs > 0 ? 0.25 : 1; }

  private startSquash(sx: number, sy: number, dur: number): void {
    this.squashFrom = [sx, sy];
    this.squashMs = dur;
    this.squashDur = dur;
  }

  // ---- catch_gold -------------------------------------------------------
  /** Call each frame with current horizontal velocity and distance travelled. */
  catchRun(vx: number, dtMs: number): void {
    const s = this.state;
    this.dist += Math.abs(vx) * (dtMs / 1000);
    if (Math.abs(vx) > 5) {
      s.jumpZ = 8 * Math.abs(Math.sin(this.dist * 0.14));
      const sign = Math.sign(vx);
      if (this.lastVxSign !== 0 && sign !== this.lastVxSign) this.dustRequests.push({ x: s.x, y: s.y });
      this.lastVxSign = sign;
      s.facing = sign > 0 ? 1 : -1;
      s.flipScaleX = lerp(s.flipScaleX, s.facing, 0.35);
    } else {
      s.jumpZ = lerp(s.jumpZ, 0, 0.3);
    }
    s.rotation = clamp(vx / 900, -0.18, 0.18);
    if (this.dizzyMs > 0) s.rotation = 0.14 * Math.sin((this.time / 1000) * 18);
  }

  catchItem(): void { this.startSquash(1.22, 0.8, 140); }

  hazardBonk(): void {
    this.hitStopMs = 50;
    this.dizzyMs = 700;
    this.startSquash(1.35, 0.65, 180);
  }

  // ---- flag_reflex ------------------------------------------------------
  flagCorrect(): void {
    this.hopMs = 0;
    this.hopDur = 220;
    this.hopHeight = 26;
  }

  flagWrong(): void {
    this.slumpMs = 400;
  }

  // ---- qinggong_sprint --------------------------------------------------
  mashDash(): void {
    this.dashMs = 0;
    this.dustRequests.push({ x: this.state.x - 10, y: this.state.y });
  }

  photoFinish(): void { this.timeScale = 0.35; }

  /** rank 1..4 */
  podium(rank: number): void {
    if (rank === 1) this.victoryMs = 0;
    if (rank === 4) this.slumpMs = Infinity;
  }

  update(dtMsRaw: number, speedMult = 1): void {
    let dt = Math.min(dtMsRaw, ANIM.dtClampSec * 1000) * speedMult;
    if (this.hitStopMs > 0) {
      this.hitStopMs -= dt;
      dt *= 0.05; // near-freeze during hit-stop
    }
    this.time += dt;
    if (this.timeScale < 1) this.timeScale = Math.min(1, this.timeScale + dt / 120 * 0.65);
    const s = this.state;
    if (this.dizzyMs > 0) this.dizzyMs -= dt;

    if (this.squashMs > 0) {
      this.squashMs -= dt;
      const u = 1 - clamp(this.squashMs / this.squashDur, 0, 1);
      const e = Ease.outBack(u);
      s.scaleX = lerp(this.squashFrom[0], 1, e);
      s.scaleY = lerp(this.squashFrom[1], 1, e);
    }

    if (this.hopMs >= 0) {
      this.hopMs += dt;
      const u = clamp(this.hopMs / this.hopDur, 0, 1);
      s.jumpZ = this.hopHeight * Math.sin(Math.PI * u);
      if (u >= 1) { this.hopMs = -1; this.startSquash(1.12, 0.9, 100); }
    }

    if (this.dashMs >= 0) {
      this.dashMs += dt;
      const u = clamp(this.dashMs / 120, 0, 1);
      s.scaleX = lerp(1.18, 1, Ease.outCubic(u));
      s.scaleY = lerp(0.86, 1, Ease.outCubic(u));
      s.jumpZ = 14 * Math.sin(Math.PI * u);
      s.facing = 1;
      if (u >= 1) this.dashMs = -1;
    }

    if (this.slumpMs > 0) {
      if (this.slumpMs !== Infinity) this.slumpMs -= dt;
      s.scaleY = lerp(s.scaleY, 0.82, 0.25);
      s.scaleX = lerp(s.scaleX, 1.1, 0.25);
      s.jumpZ = 0;
    }

    if (this.victoryMs >= 0) {
      this.victoryMs += dt;
      const u = (this.victoryMs % 520) / 520;
      // triumphant double-hop
      s.jumpZ = u < 0.5 ? 30 * Math.sin(Math.PI * (u / 0.5)) : 18 * Math.sin(Math.PI * ((u - 0.5) / 0.5));
    }
    updateShadow(s);
  }
}

// ============================================================================
// AnimationQueue — consumes engine VisualEvents; logic never waits on rAF
// ============================================================================

export interface AnimationScene {
  characters: Map<string, CharacterAnimator>;
  status: StatusOverlayRenderer;
  cutIn: SkillCutInController;
  coins: YuanbaoShowerSystem;
  chests: ThreeChestChoreographer;
}

const BOARD_MOTION_EVENTS = new Set<VisualEvent['type']>([
  'TILE_HOP', 'FORK_WAIT', 'ROADBLOCK_BONK', 'WARP_TRAP', 'WARP_HEAVEN', 'SWAP_POS',
]);

export class AnimationQueue {
  private q: VisualEvent[] = [];
  speedMult = 1;

  constructor(public scene: AnimationScene) {}

  /** Non-blocking: engine/renderer pushes events; queue drains them in order. */
  push(e: VisualEvent): void { this.q.push(e); }
  pushAll(events: VisualEvent[]): void { for (const e of events) this.q.push(e); }

  get pending(): number { return this.q.length; }

  /** True when a blocking board animation (hop/warp/bonk) is still playing. */
  get boardBusy(): boolean {
    for (const c of this.scene.characters.values()) if (c.busy) return true;
    return false;
  }

  update(dtMs: number): void {
    // Drain events; hops for the same player chain inside CharacterAnimator.
    while (this.q.length) {
      const e = this.q[0];
      // Board-motion events for a busy character wait (in order) until its hop/warp/bonk ends.
      const pid = (e as { playerId?: string }).playerId;
      if (pid && BOARD_MOTION_EVENTS.has(e.type)) {
        const ch = this.scene.characters.get(pid);
        if (ch && ch.busy) break;
      }
      this.q.shift();
      this.dispatch(e);
    }
    const sm = this.speedMult;
    for (const c of this.scene.characters.values()) c.update(dtMs, sm);
    this.scene.status.update(dtMs, sm);
    this.scene.cutIn.update(dtMs, sm);
    this.scene.coins.update(dtMs, sm);
    this.scene.chests.update(dtMs, sm);
  }

  private dispatch(e: VisualEvent): void {
    const chars = this.scene.characters;
    switch (e.type) {
      case 'TILE_HOP': {
        const ch = chars.get(e.playerId);
        if (!ch) return;
        if (e.flyCloud !== undefined) ch.flyCloud = e.flyCloud;
        if (e.cloneSplit !== undefined) ch.cloneSplit = e.cloneSplit;
        ch.hopTo(e.from, e.to, { prev: e.prev, next: e.next, stepsRemaining: e.stepsRemaining, forkArrival: e.forkArrival, boost: e.boost, wineStep: e.wineStep });
        break;
      }
      case 'FORK_WAIT': chars.get(e.playerId)?.beginForkWait(e.candidates); break;
      case 'FORK_HOVER': chars.get(e.playerId)?.hoverFork(e.toward); break;
      case 'FORK_CHOSEN': chars.get(e.playerId)?.confirmFork(); break;
      case 'ROADBLOCK_BONK': chars.get(e.playerId)?.roadblockBonk(e.from, e.blocker); break;
      case 'WARP_TRAP': {
        const ch = chars.get(e.playerId);
        ch?.warpTrap(e.to);
        if (ch) this.scene.status.add(e.playerId, 'sweat', 700);
        break;
      }
      case 'WARP_HEAVEN': {
        chars.get(e.playerId)?.warpHeaven(e.to);
        this.scene.status.add(e.playerId, 'peach', 1400);
        break;
      }
      case 'SWAP_POS': chars.get(e.playerId)?.swapPos(e.to); break;
      case 'SILVER_TRANSFER': this.scene.coins.spawn(e.from, e.toHud, e.amount, e.label); break;
      case 'SKILL_CUTIN': this.scene.cutIn.play({ heroId: e.heroId, title: e.title, side: e.side }); break;
      case 'CHEST_SHOW': this.scene.chests.show(); break;
      case 'CHEST_OPEN': this.scene.chests.pick(e.index, e.good, e.label ?? '', e.missedLabels ? [...e.missedLabels] : []); break;
      case 'STATUS_APPLIED': this.scene.status.add(e.playerId, e.status, e.durationMs ?? Infinity, e.countdown); break;
      case 'IDLE_ANTIC': chars.get(e.playerId)?.playAntic(); break;
    }
  }
}
