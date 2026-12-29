// Headless arcade rules shared by the canvas minigames and verify. No DOM.

import type { GameState, MiniGameId } from "../engine/types.ts";

export const MINI_PAD_MIN_PX = 56;
export const MINI_SPLASH_SEC = 2.2;
export const MINI_TIMEOUT_GRACE_SEC = 2;

export type ArcadeControl = "left" | "right" | "red" | "blue";

export interface ArcadeRacer {
  id: number;
  heroId: GameState["players"][number]["heroId"];
  isAI: boolean;
  x: number;
  y: number;
  vx: number;
  score: number;
  dizzy: number;
  lastKey: string;
  finished: number | null;
  jumpZ: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  facing: 1 | -1;
}

export interface ArcadeDrop {
  x: number;
  y: number;
  kind: "gold" | "chicken" | "shoe";
  vy: number;
}

export interface FlagCmd {
  text: string;
  want: "red" | "blue" | "none";
  show: "red" | "blue";
}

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
  duration: number;
  done: boolean;
  rankings: string[];
  rng: () => number;
}

// Duration of one mini-game after the splash
export function miniDuration(gameId: MiniGameId): number {
  return gameId === "catch_gold" ? 12 : gameId === "flag_reflex" ? 14 : 10;
}

// Hard stop so a stalled canvas cannot trap the match
export function miniTimeoutSec(gameId: MiniGameId): number {
  return MINI_SPLASH_SEC + miniDuration(gameId) + MINI_TIMEOUT_GRACE_SEC;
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
  if (control === "left" || control === "red") return "ArrowLeft";
  return "ArrowRight";
}

// Fresh arcade bout for the living seats
export function makeArcadeSim(
  state: GameState,
  gameId: MiniGameId,
  rng: () => number = Math.random,
): ArcadeSim {
  const racers = state.players
    .filter((player) => player.alive)
    .map((player, index) => ({
      id: player.id,
      heroId: player.heroId,
      isAI: player.isAI,
      x: 180 + index * 160,
      y: 620,
      vx: 0,
      score: 0,
      dizzy: 0,
      lastKey: "",
      finished: null,
      jumpZ: 0,
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
      facing: 1 as const,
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
    duration: miniDuration(gameId),
    done: false,
    rankings: [],
    rng,
  };
  sim.flagCmd = nextFlag(sim);
  return sim;
}

// Next flag command, including fake-outs
export function nextFlag(sim: ArcadeSim): FlagCmd {
  const roll = sim.rng();
  if (roll < 0.3) return { text: "举红旗！", want: "red", show: "red" };
  if (roll < 0.6) return { text: "举蓝旗！", want: "blue", show: "blue" };
  if (roll < 0.8) return { text: "别举红旗！", want: "none", show: "red" };
  return { text: "别举蓝旗！", want: "none", show: "blue" };
}

// Human seat, if any
function humanOf(sim: ArcadeSim): ArcadeRacer | undefined {
  return sim.racers.find((racer) => !racer.isAI);
}

// Score a human flag answer from a left or right key
export function handleFlag(sim: ArcadeSim, key: string): void {
  const human = humanOf(sim);
  if (!human || sim.splash > 0 || sim.done) return;
  const pick = key === "ArrowLeft" || key === "a" ? "red" : key === "ArrowRight" || key === "d" ? "blue" : null;
  if (!pick) return;
  const ok = sim.flagCmd.want === "none" ? false : pick === sim.flagCmd.want;
  if (ok) {
    human.score += 100;
    human.jumpZ = 26;
  } else {
    human.dizzy = 0.4;
    human.scaleY = 0.82;
  }
}

// Alternate mash for the sprint
export function handleMash(sim: ArcadeSim, key: string): void {
  const human = humanOf(sim);
  if (!human || sim.done) return;
  if ((key === "ArrowLeft" || key === "a" || key === "ArrowRight" || key === "d") && key !== human.lastKey) {
    human.lastKey = key;
    human.x += 18;
    human.jumpZ = 14;
    human.scaleX = 1.18;
    human.scaleY = 0.86;
  }
}

// Keyboard or pad press; pointer controls reuse this path
export function applyArcadeKey(sim: ArcadeSim, key: string, down: boolean): void {
  if (down) sim.keys.add(key);
  else sim.keys.delete(key);
  if (!down) return;
  if (sim.gameId === "flag_reflex") handleFlag(sim, key);
  if (sim.gameId === "qinggong_sprint") handleMash(sim, key);
}

// Pointer pad: hold for catch and sprint lanes, tap for flags
export function applyArcadePointer(sim: ArcadeSim, control: ArcadeControl, down: boolean): void {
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

// Rank by score or sprint distance
export function rankArcade(sim: ArcadeSim): string[] {
  return sim.racers
    .slice()
    .sort((a, b) => {
      if (sim.gameId === "qinggong_sprint") return b.x - a.x || a.id - b.id;
      return b.score - a.score || a.id - b.id;
    })
    .map((racer) => String(racer.id));
}

// Fair timeout result: keep live scores, and give idle humans a modest default
export function fairArcadeRankings(sim: ArcadeSim): string[] {
  const human = humanOf(sim);
  if (human && arcadeScore(sim, human.id) <= (sim.gameId === "qinggong_sprint" ? 180 + human.id * 160 : 0)) {
    if (sim.gameId === "qinggong_sprint") human.x = Math.max(human.x, 420);
    else human.score = Math.max(human.score, 80);
  }
  return rankArcade(sim);
}

// Catcher physics and AI chase
function tickCatch(sim: ArcadeSim, dt: number): void {
  if (sim.rng() < 0.08) {
    const kind = sim.rng() < 0.55 ? "gold" : sim.rng() < 0.7 ? "chicken" : "shoe";
    sim.drops.push({ x: 120 + sim.rng() * 1360, y: 180, kind, vy: 160 + sim.rng() * 80 });
  }
  for (const drop of sim.drops) drop.y += drop.vy * dt;
  const human = humanOf(sim);
  if (human) {
    if (sim.keys.has("ArrowLeft") || sim.keys.has("a")) human.vx = -280;
    else if (sim.keys.has("ArrowRight") || sim.keys.has("d")) human.vx = 280;
    else if (sim.pointerActive) human.vx = (sim.pointerX - human.x) * 4;
    else human.vx = 0;
  }
  for (const racer of sim.racers) {
    if (racer.isAI) {
      const target = sim.drops.filter((drop) => drop.kind !== "shoe").sort((a, b) => Math.abs(a.x - racer.x) - Math.abs(b.x - racer.x))[0];
      racer.vx = target ? Math.sign(target.x - racer.x) * 210 : 0;
    }
    if (racer.dizzy > 0) {
      racer.dizzy -= dt;
      racer.vx *= 0.25;
    }
    racer.x = Math.max(80, Math.min(1520, racer.x + racer.vx * dt));
    racer.y = 700;
    racer.jumpZ = 8 * Math.abs(Math.sin(racer.x * 0.14));
    racer.rotation = Math.max(-0.18, Math.min(0.18, racer.vx / 900));
    racer.facing = racer.vx >= 0 ? 1 : -1;
  }
  for (let i = sim.drops.length - 1; i >= 0; i--) {
    const drop = sim.drops[i]!;
    if (drop.y > 760) {
      sim.drops.splice(i, 1);
      continue;
    }
    for (const racer of sim.racers) {
      if (Math.abs(drop.x - racer.x) < 36 && drop.y > 640) {
        if (drop.kind === "gold") racer.score += 100;
        else if (drop.kind === "chicken") racer.score += 200;
        else {
          racer.score -= 100;
          racer.dizzy = 0.7;
        }
        sim.drops.splice(i, 1);
        break;
      }
    }
  }
}

// Flag rounds and AI reaction curves
function tickFlag(sim: ArcadeSim, dt: number): void {
  sim.flagTimer += dt;
  for (const racer of sim.racers) {
    if (racer.dizzy > 0) racer.dizzy -= dt;
  }
  if (sim.flagTimer > 1.2) {
    sim.flagTimer = 0;
    sim.flagRound += 1;
    sim.flagCmd = nextFlag(sim);
    for (const racer of sim.racers) {
      if (!racer.isAI) continue;
      const skill = 0.62 + racer.id * 0.04;
      if (sim.rng() < skill && sim.flagCmd.want !== "none") racer.score += 80 + sim.rng() * 40;
    }
  }
}

// Sprint AI surge
function tickSprint(sim: ArcadeSim, dt: number): void {
  for (const racer of sim.racers) {
    if (racer.isAI) racer.x += (90 + racer.id * 8) * dt * 6;
    racer.y = 520 + racer.id * 36;
    racer.jumpZ = 10 * Math.abs(Math.sin(sim.elapsed * 10 + racer.id));
    if (racer.x > 1400 && racer.finished === null) racer.finished = sim.elapsed;
  }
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
