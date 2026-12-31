// Headless arcade rules shared by the 3D mini-games and verify. No DOM.

import type { GameState, MiniGameId } from "../engine/types.ts";

export const MINI_PAD_MIN_PX = 56;
export const MINI_SPLASH_SEC = 2.2;
export const MINI_TIMEOUT_GRACE_SEC = 2;
// Longest the rules card and the podium wait for a tap
export const MINI_INTRO_SEC = 12;
export const MINI_OUTRO_SEC = 8;

export const RACE_LENGTH = 1500;
export const HURDLES = [300, 540, 780, 1010, 1230] as const;
const HURDLE_CLEAR = 15;
const LAND_Y = 700;

export type ArcadeControl = "left" | "right" | "red" | "blue" | "jump";
export type DropKind = "gold" | "big" | "chicken" | "bomb";

export interface ArcadeRacer {
  id: number;
  heroId: GameState["players"][number]["heroId"];
  isAI: boolean;
  // Stage position when catching, distance run when racing
  x: number;
  vx: number;
  score: number;
  dizzy: number;
  lastKey: string;
  finished: number | null;
  jumpZ: number;
  jumpV: number;
  facing: 1 | -1;
  combo: number;
  // Flag in the air this round, and when a computer means to lift it
  raised: "red" | "blue" | null;
  answered: boolean;
  planAt: number;
  plan: "red" | "blue" | null;
  // Computer runner: natural pace, and the hurdles it has judged or knocked over
  pace: number;
  judged: number;
  tripped: number[];
}

export interface ArcadeDrop {
  id: number;
  x: number;
  y: number;
  kind: DropKind;
  vy: number;
}

export interface FlagCmd {
  text: string;
  want: "red" | "blue" | "none";
  show: "red" | "blue";
}

export type ArcadeEvent =
  | { type: "catch"; id: number; kind: DropKind; points: number; combo: number }
  | { type: "splat"; x: number; kind: DropKind }
  | { type: "call" }
  | { type: "answer"; id: number; ok: boolean; points: number }
  | { type: "jump"; id: number }
  | { type: "trip"; id: number; hurdle: number }
  | { type: "finish"; id: number; place: number };

export interface ArcadeSim {
  gameId: MiniGameId;
  racers: ArcadeRacer[];
  keys: Set<string>;
  pointerX: number;
  pointerActive: boolean;
  elapsed: number;
  splash: number;
  flagRound: number;
  flagTimer: number;
  flagCmd: FlagCmd;
  drops: ArcadeDrop[];
  dropTimer: number;
  dropSerial: number;
  // What just happened, for the stage to show; emptied by whoever draws it
  events: ArcadeEvent[];
  duration: number;
  done: boolean;
  rankings: string[];
  rng: () => number;
}

// Duration of one mini-game after the splash
export function miniDuration(gameId: MiniGameId): number {
  return gameId === "catch_gold" ? 20 : gameId === "flag_reflex" ? 18 : 17;
}

// Hard stop so a stalled canvas cannot trap the match
export function miniTimeoutSec(gameId: MiniGameId): number {
  return MINI_SPLASH_SEC + miniDuration(gameId) + MINI_TIMEOUT_GRACE_SEC;
}

// The longest a whole visit can take, rules card and podium included
export function miniVisitSec(gameId: MiniGameId): number {
  return MINI_INTRO_SEC + miniTimeoutSec(gameId) + MINI_OUTRO_SEC;
}

// Tiny seeded RNG for deterministic verify runs
export function makeArcadeRng(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Map a pad or pointer control onto the same keys as the keyboard
export function controlKey(control: ArcadeControl): string {
  if (control === "jump") return "ArrowUp";
  if (control === "left" || control === "red") return "ArrowLeft";
  return "ArrowRight";
}

// Left, right or up from any of the keys that mean it
function sideOf(key: string): "left" | "right" | "up" | null {
  if (key === "ArrowLeft" || key === "a" || key === "A") return "left";
  if (key === "ArrowRight" || key === "d" || key === "D") return "right";
  if (key === "ArrowUp" || key === "w" || key === "W" || key === " ") return "up";
  return null;
}

// Fresh arcade bout for the living seats
export function makeArcadeSim(state: GameState, gameId: MiniGameId, rng: () => number = Math.random): ArcadeSim {
  const living = state.players.filter((player) => player.alive);
  const racers = living.map((player, index): ArcadeRacer => ({
    id: player.id,
    heroId: player.heroId,
    isAI: player.isAI,
    x: gameId === "qinggong_sprint" ? 0 : 800 + (index - (living.length - 1) / 2) * 280,
    vx: 0,
    score: 0,
    dizzy: 0,
    lastKey: "",
    finished: null,
    jumpZ: 0,
    jumpV: 0,
    facing: 1,
    combo: 0,
    raised: null,
    answered: false,
    planAt: 0,
    plan: null,
    pace: 127 + rng() * 34,
    judged: 0,
    tripped: [],
  }));
  const sim: ArcadeSim = {
    gameId,
    racers,
    keys: new Set<string>(),
    pointerX: 0,
    pointerActive: false,
    elapsed: 0,
    splash: MINI_SPLASH_SEC,
    flagRound: 0,
    flagTimer: 0,
    flagCmd: { text: "举红旗！", want: "red", show: "red" },
    drops: [],
    dropTimer: 0,
    dropSerial: 0,
    events: [],
    duration: miniDuration(gameId),
    done: false,
    rankings: [],
    rng,
  };
  callFlag(sim);
  return sim;
}

// Next flag command, including fake-outs
export function nextFlag(sim: ArcadeSim): FlagCmd {
  const roll = sim.rng();
  // The tricky wording only starts once everyone has the hang of it
  if (sim.flagRound > 3 && roll > 0.84) {
    return sim.rng() < 0.5
      ? { text: "红旗不举，蓝旗举！", want: "blue", show: "red" }
      : { text: "蓝旗不举，红旗举！", want: "red", show: "blue" };
  }
  if (roll < 0.32) return { text: "举红旗！", want: "red", show: "red" };
  if (roll < 0.64) return { text: "举蓝旗！", want: "blue", show: "blue" };
  if (sim.rng() < 0.5) return { text: "别举红旗！", want: "none", show: "red" };
  return { text: "别举蓝旗！", want: "none", show: "blue" };
}

// Seconds allowed for this command, shorter every round
export function flagWindow(sim: ArcadeSim): number {
  return Math.max(1.05, 1.95 - sim.flagRound * 0.085);
}

// Read out a new command and let the computers decide what they will do
function callFlag(sim: ArcadeSim): void {
  sim.flagTimer = 0;
  sim.flagCmd = nextFlag(sim);
  const { want, show } = sim.flagCmd;
  for (const racer of sim.racers) {
    racer.raised = null;
    racer.answered = false;
    if (!racer.isAI) continue;
    const sharp = sim.rng() < 0.86 - sim.flagRound * 0.018;
    racer.plan = sharp ? (want === "none" ? null : want) : sim.rng() < 0.4 ? null : show;
    racer.planAt = 0.5 + sim.rng() * 0.5;
  }
}

// Human seat, if any
function humanOf(sim: ArcadeSim): ArcadeRacer | undefined {
  return sim.racers.find((racer) => !racer.isAI);
}

// Lift one flag: quick and right scores most, wrong costs points
function liftFlag(sim: ArcadeSim, racer: ArcadeRacer, pick: "red" | "blue"): void {
  if (racer.answered) return;
  racer.answered = true;
  racer.raised = pick;
  const ok = pick === sim.flagCmd.want;
  const quick = Math.max(0, 1 - sim.flagTimer / flagWindow(sim));
  racer.combo = ok ? racer.combo + 1 : 0;
  const points = ok ? 100 + Math.round(quick * 10) * 10 : -60;
  racer.score += points;
  if (!ok) racer.dizzy = 0.7;
  sim.events.push({ type: "answer", id: racer.id, ok, points });
}

// Score a human flag answer from a left or right key
export function handleFlag(sim: ArcadeSim, key: string): void {
  const human = humanOf(sim);
  const side = sideOf(key);
  if (!human || sim.splash > 0 || sim.done || !side || side === "up") return;
  liftFlag(sim, human, side === "left" ? "red" : "blue");
}

// Spring over whatever is ahead
function leap(sim: ArcadeSim, racer: ArcadeRacer): void {
  if (racer.jumpZ > 0 || racer.jumpV > 0 || racer.dizzy > 0) return;
  racer.jumpV = 205;
  sim.events.push({ type: "jump", id: racer.id });
}

// One foot after the other builds speed; up clears a hurdle
export function handleMash(sim: ArcadeSim, key: string): void {
  const human = humanOf(sim);
  const side = sideOf(key);
  if (!human || sim.done || sim.splash > 0 || human.finished !== null || !side) return;
  if (side === "up") {
    leap(sim, human);
    return;
  }
  if (side === human.lastKey || human.dizzy > 0) return;
  human.lastKey = side;
  human.vx = Math.min(232, human.vx + 26);
  human.x += 3;
}

// Keyboard or pad press; pointer controls reuse this path
export function applyArcadeKey(sim: ArcadeSim, key: string, down: boolean): void {
  if (down) sim.keys.add(key);
  else sim.keys.delete(key);
  if (!down) return;
  if (sim.gameId === "flag_reflex") handleFlag(sim, key);
  if (sim.gameId === "qinggong_sprint") handleMash(sim, key);
}

// Pointer pad: hold to run and catch, tap for flags and feet
export function applyArcadePointer(sim: ArcadeSim, control: ArcadeControl, down: boolean): void {
  if (down) sim.pointerActive = false;
  applyArcadeKey(sim, controlKey(control), down);
}

// Catch-gold canvas drag, still a pointer input
export function applyArcadePointerX(sim: ArcadeSim, worldX: number): void {
  sim.pointerX = worldX;
  sim.pointerActive = true;
}

// Score used for ranking and HUD
export function arcadeScore(sim: ArcadeSim, playerId: number): number {
  const racer = sim.racers.find((row) => row.id === playerId);
  if (!racer) return 0;
  return sim.gameId === "qinggong_sprint" ? racer.x : racer.score;
}

// Rank by score; in the race by finishing time, then distance
export function rankArcade(sim: ArcadeSim): string[] {
  return sim.racers
    .slice()
    .sort((a, b) => {
      if (sim.gameId !== "qinggong_sprint") return b.score - a.score || a.id - b.id;
      if (a.finished !== null && b.finished !== null) return a.finished - b.finished || a.id - b.id;
      if (a.finished !== null || b.finished !== null) return a.finished !== null ? -1 : 1;
      return b.x - a.x || a.id - b.id;
    })
    .map((racer) => String(racer.id));
}

// Fair timeout result: keep live scores, and give idle humans a modest default
export function fairArcadeRankings(sim: ArcadeSim): string[] {
  const human = humanOf(sim);
  if (human && arcadeScore(sim, human.id) <= 0) {
    if (sim.gameId === "qinggong_sprint") human.x = Math.max(human.x, 420);
    else human.score = Math.max(human.score, 80);
  }
  return rankArcade(sim);
}

const DROP_POINTS: Record<DropKind, number> = { gold: 100, big: 300, chicken: 200, bomb: -150 };

// Let something fall, thicker and faster toward the end
function shakeTree(sim: ArcadeSim, played: number): void {
  const late = played / sim.duration;
  sim.dropTimer = played > sim.duration - 5 ? 0.17 : 0.46 - late * 0.16;
  const roll = sim.rng();
  const kind: DropKind = roll < 0.55 ? "gold" : roll < 0.63 ? "big" : roll < 0.78 ? "chicken" : "bomb";
  sim.drops.push({ id: ++sim.dropSerial, x: 130 + sim.rng() * 1340, y: 60, kind, vy: 250 + late * 130 + sim.rng() * 70 });
}

// Where a computer catcher wants to stand: the best thing it can still reach, away from bombs
function catcherAim(sim: ArcadeSim, racer: ArcadeRacer): number {
  let best = racer.x;
  let worth = 0;
  for (const drop of sim.drops) {
    if (drop.kind === "bomb") continue;
    const left = (LAND_Y - drop.y) / drop.vy;
    const far = Math.abs(drop.x - racer.x);
    if (left < 0 || far > 390 * left + 50) continue;
    const crowd = sim.racers.filter((other) => other !== racer && Math.abs(other.x - drop.x) < far).length;
    const value = DROP_POINTS[drop.kind] / (1.2 + far / 260 + crowd * 0.8);
    if (value > worth) {
      worth = value;
      best = drop.x;
    }
  }
  const danger = sim.drops.find((drop) => drop.kind === "bomb" && drop.y > 420 && Math.abs(drop.x - racer.x) < 90);
  if (danger && racer.pace > 138) return racer.x + (racer.x >= danger.x ? 150 : -150);
  return best;
}

// Catcher physics and AI chase
function tickCatch(sim: ArcadeSim, dt: number): void {
  const played = sim.elapsed - MINI_SPLASH_SEC;
  sim.dropTimer -= dt;
  if (sim.dropTimer <= 0) shakeTree(sim, Math.max(0, played));
  for (const drop of sim.drops) drop.y += drop.vy * dt;
  const held = (side: "left" | "right") => [...sim.keys].some((key) => sideOf(key) === side);
  for (const racer of sim.racers) {
    let want = 0;
    if (racer.isAI) {
      racer.planAt -= dt;
      if (racer.planAt <= 0) {
        racer.planAt = 0.22 + sim.rng() * 0.3;
        racer.lastKey = String(catcherAim(sim, racer) + (sim.rng() - 0.5) * 70);
      }
      const gap = Number(racer.lastKey || racer.x) - racer.x;
      want = Math.abs(gap) < 14 ? 0 : Math.max(-410, Math.min(410, gap * 7));
    } else if (held("left") || held("right")) {
      want = (held("right") ? 590 : 0) - (held("left") ? 590 : 0);
    } else if (sim.pointerActive) {
      want = Math.max(-640, Math.min(640, (sim.pointerX - racer.x) * 9));
    }
    if (racer.dizzy > 0) {
      racer.dizzy = Math.max(0, racer.dizzy - dt);
      want = 0;
    }
    racer.vx += (want - racer.vx) * Math.min(1, dt * 13);
    if (Math.abs(racer.vx) > 30) racer.facing = racer.vx > 0 ? 1 : -1;
    racer.x = Math.max(110, Math.min(1490, racer.x + racer.vx * dt));
  }
  for (let i = sim.drops.length - 1; i >= 0; i--) {
    const drop = sim.drops[i]!;
    if (drop.y < 600) continue;
    const reach = drop.kind === "bomb" ? 50 : 66;
    const taker = sim.racers
      .filter((racer) => racer.dizzy <= 0 && Math.abs(drop.x - racer.x) < reach)
      .sort((a, b) => Math.abs(drop.x - a.x) - Math.abs(drop.x - b.x))[0];
    if (taker) {
      const bomb = drop.kind === "bomb";
      taker.combo = bomb ? 0 : taker.combo + 1;
      const points = DROP_POINTS[drop.kind] + (bomb ? 0 : Math.min(5, taker.combo - 1) * 20);
      taker.score += points;
      if (bomb) taker.dizzy = 1.1;
      sim.events.push({ type: "catch", id: taker.id, kind: drop.kind, points, combo: taker.combo });
      sim.drops.splice(i, 1);
    } else if (drop.y > 772) {
      sim.events.push({ type: "splat", x: drop.x, kind: drop.kind });
      sim.drops.splice(i, 1);
    }
  }
}

// Flag rounds and AI reaction curves
function tickFlag(sim: ArcadeSim, dt: number): void {
  if (sim.flagTimer === 0) sim.events.push({ type: "call" });
  sim.flagTimer += dt;
  for (const racer of sim.racers) {
    racer.dizzy = Math.max(0, racer.dizzy - dt);
    if (racer.isAI && racer.plan && sim.flagTimer >= racer.planAt) liftFlag(sim, racer, racer.plan);
  }
  if (sim.flagTimer < flagWindow(sim)) return;
  for (const racer of sim.racers) {
    if (racer.answered) continue;
    // Keeping still on a "don't" is the right answer
    const ok = sim.flagCmd.want === "none";
    racer.combo = ok ? racer.combo + 1 : 0;
    if (ok) racer.score += 100;
    sim.events.push({ type: "answer", id: racer.id, ok, points: ok ? 100 : 0 });
  }
  sim.flagRound += 1;
  callFlag(sim);
}

// Running, leaping and tripping
function tickSprint(sim: ArcadeSim, dt: number): void {
  const human = humanOf(sim);
  for (const racer of sim.racers) {
    racer.dizzy = Math.max(0, racer.dizzy - dt);
    if (racer.jumpV !== 0 || racer.jumpZ > 0) {
      racer.jumpV -= 620 * dt;
      racer.jumpZ = Math.max(0, racer.jumpZ + racer.jumpV * dt);
      if (racer.jumpZ === 0) racer.jumpV = 0;
    }
    if (racer.finished !== null) {
      racer.vx *= Math.exp(-dt * 2.6);
      racer.x += racer.vx * dt;
      continue;
    }
    if (racer.isAI) {
      const ahead = human ? racer.x - human.x : 0;
      const nudge = Math.max(-0.12, Math.min(0.12, -ahead / 1500));
      const goal = racer.dizzy > 0 ? 40 : racer.pace * (1 + nudge + 0.07 * Math.sin(sim.elapsed * 1.7 + racer.id * 2));
      racer.vx += (goal - racer.vx) * Math.min(1, dt * 2.4);
      const next = HURDLES[racer.judged];
      if (next !== undefined && next - racer.x < racer.vx * 0.3) {
        racer.judged += 1;
        if (sim.rng() < 0.8) leap(sim, racer);
      }
    } else {
      racer.vx *= Math.exp(-dt * 0.86);
    }
    const before = racer.x;
    racer.x += racer.vx * dt;
    HURDLES.forEach((at, i) => {
      if (before >= at || racer.x < at || racer.jumpZ >= HURDLE_CLEAR) return;
      racer.vx *= 0.3;
      racer.dizzy = 0.55;
      racer.tripped.push(i);
      sim.events.push({ type: "trip", id: racer.id, hurdle: i });
    });
    if (racer.x >= RACE_LENGTH) {
      const over = racer.vx > 1 ? (racer.x - RACE_LENGTH) / racer.vx : 0;
      racer.finished = Math.max(0, sim.elapsed - MINI_SPLASH_SEC - over);
      sim.events.push({ type: "finish", id: racer.id, place: sim.racers.filter((other) => other.finished !== null).length });
    }
  }
  const last = Math.max(...sim.racers.map((racer) => racer.finished ?? Infinity));
  if (sim.elapsed - MINI_SPLASH_SEC > last + 1.4) finishArcade(sim, false);
}

// Finish the bout and store rankings
export function finishArcade(sim: ArcadeSim, fair = false): string[] {
  if (sim.done) return sim.rankings;
  sim.done = true;
  sim.rankings = fair ? fairArcadeRankings(sim) : rankArcade(sim);
  return sim.rankings;
}

// Advance one frame; timeout auto-resolves with a fair default
export function tickArcade(sim: ArcadeSim, dt: number): void {
  if (sim.done) return;
  sim.elapsed += dt;
  if (sim.splash > 0) sim.splash -= dt;
  if (sim.splash <= 0) {
    if (sim.gameId === "catch_gold") tickCatch(sim, dt);
    if (sim.gameId === "flag_reflex") tickFlag(sim, dt);
    if (sim.gameId === "qinggong_sprint") tickSprint(sim, dt);
  }
  if (sim.elapsed >= miniTimeoutSec(sim.gameId)) finishArcade(sim, true);
  else if (sim.elapsed >= sim.duration + MINI_SPLASH_SEC) finishArcade(sim, false);
}
