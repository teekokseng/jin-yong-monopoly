import { getStandee, getImage, miniStageLqipUrl, miniStageUrl } from "../renderer/assetLoader.ts";
import { clampDt, makeMotion, tickFacing, type SpriteMotionState } from "../renderer/motionRig.ts";
import { wuxiaFont } from "../renderer/wuxiaFont.ts";
import type { GameState, MiniGameId } from "../engine/types.ts";

export interface ArcadeResult {
  rankings: string[];
}

interface Racer {
  id: number;
  heroId: GameState["players"][number]["heroId"];
  isAI: boolean;
  rig: SpriteMotionState;
  x: number;
  y: number;
  vx: number;
  score: number;
  dizzy: number;
  lastKey: string;
  finished: number | null;
}

// Run one 4P arcade mini-game on a full-screen canvas and resolve rankings
export function playArcade(
  canvas: HTMLCanvasElement,
  state: GameState,
  gameId: MiniGameId,
  onDone: (result: ArcadeResult) => void,
): () => void {
  const ctx = canvas.getContext("2d")!;
  const racers: Racer[] = state.players
    .filter((player) => player.alive)
    .map((player, index) => ({
      id: player.id,
      heroId: player.heroId,
      isAI: player.isAI,
      rig: makeMotion(0, 0),
      x: 180 + index * 160,
      y: 620,
      vx: 0,
      score: 0,
      dizzy: 0,
      lastKey: "",
      finished: null,
    }));
  const keys = new Set<string>();
  let pointerX = 0;
  let running = true;
  let elapsed = 0;
  let splash = 2.2;
  let last = performance.now();
  let flagRound = 0;
  let flagTimer = 0;
  let flagCmd = nextFlag();
  const drops: Array<{ x: number; y: number; kind: "gold" | "chicken" | "shoe"; vy: number }> = [];
  const duration = gameId === "catch_gold" ? 12 : gameId === "flag_reflex" ? 14 : 10;

  // Resize the canvas to the viewport
  function fit(): void {
    canvas.width = canvas.clientWidth * devicePixelRatio;
    canvas.height = canvas.clientHeight * devicePixelRatio;
  }
  fit();

  // Keyboard press for human seats
  function onKey(event: KeyboardEvent, down: boolean): void {
    if (down) keys.add(event.key);
    else keys.delete(event.key);
    if (down && gameId === "flag_reflex") handleFlag(event.key);
    if (down && gameId === "qinggong_sprint") handleMash(event.key);
  }
  const keyDown = (event: KeyboardEvent) => onKey(event, true);
  const keyUp = (event: KeyboardEvent) => onKey(event, false);
  const move = (event: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    pointerX = ((event.clientX - rect.left) / rect.width) * 1600;
  };
  window.addEventListener("keydown", keyDown);
  window.addEventListener("keyup", keyUp);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerdown", move);

  // Next flag command, including fake-outs
  function nextFlag(): { text: string; want: "red" | "blue" | "none"; show: "red" | "blue" } {
    const roll = Math.random();
    if (roll < 0.3) return { text: "举红旗！", want: "red", show: "red" };
    if (roll < 0.6) return { text: "举蓝旗！", want: "blue", show: "blue" };
    if (roll < 0.8) return { text: "别举红旗！", want: "none", show: "red" };
    return { text: "别举蓝旗！", want: "none", show: "blue" };
  }

  // Score a human flag answer
  function handleFlag(key: string): void {
    const human = racers.find((racer) => !racer.isAI);
    if (!human || splash > 0) return;
    const pick = key === "ArrowLeft" || key === "a" ? "red" : key === "ArrowRight" || key === "d" ? "blue" : null;
    if (!pick) return;
    const ok = flagCmd.want === "none" ? false : pick === flagCmd.want;
    if (ok) {
      human.score += 100;
      human.rig.jumpZ = 26;
    } else {
      human.dizzy = 0.4;
      human.rig.scaleY = 0.82;
    }
  }

  // Alternate mash for the sprint
  function handleMash(key: string): void {
    const human = racers.find((racer) => !racer.isAI);
    if (!human) return;
    if ((key === "ArrowLeft" || key === "a" || key === "ArrowRight" || key === "d") && key !== human.lastKey) {
      human.lastKey = key;
      human.x += 18;
      human.rig.jumpZ = 14;
      human.rig.scaleX = 1.18;
      human.rig.scaleY = 0.86;
    }
  }

  // One 60fps frame
  function frame(now: number): void {
    if (!running) return;
    const dt = clampDt((now - last) / 1000);
    last = now;
    elapsed += dt;
    if (splash > 0) splash -= dt;
    const w = canvas.width;
    const h = canvas.height;
    ctx.setTransform(w / 1600, 0, 0, h / 900, 0, 0);
    const stage = getImage(miniStageUrl());
    const lqip = getImage(miniStageLqipUrl());
    if (stage) ctx.drawImage(stage, 0, 0, 1600, 900);
    else if (lqip) {
      ctx.save();
      ctx.filter = "blur(18px)";
      ctx.drawImage(lqip, -24, -24, 1648, 948);
      ctx.restore();
    } else {
      ctx.fillStyle = "#1a120c";
      ctx.fillRect(0, 0, 1600, 900);
    }

    if (splash <= 0) {
      if (gameId === "catch_gold") tickCatch(dt);
      if (gameId === "flag_reflex") tickFlag(dt);
      if (gameId === "qinggong_sprint") tickSprint(dt);
    }

    drawHud();
    for (const racer of racers) drawRacer(racer);
    if (splash > 0) drawSplash();

    if (elapsed >= duration + 2.2) {
      finish();
      return;
    }
    requestAnimationFrame(frame);
  }

  // Catcher physics and AI chase
  function tickCatch(dt: number): void {
    if (Math.random() < 0.08) {
      const kind = Math.random() < 0.55 ? "gold" : Math.random() < 0.7 ? "chicken" : "shoe";
      drops.push({ x: 120 + Math.random() * 1360, y: 180, kind, vy: 160 + Math.random() * 80 });
    }
    for (const drop of drops) drop.y += drop.vy * dt;
    const human = racers.find((racer) => !racer.isAI);
    if (human) {
      if (keys.has("ArrowLeft") || keys.has("a")) human.vx = -280;
      else if (keys.has("ArrowRight") || keys.has("d")) human.vx = 280;
      else human.vx = (pointerX - human.x) * 4;
    }
    for (const racer of racers) {
      if (racer.isAI) {
        const target = drops.filter((drop) => drop.kind !== "shoe").sort((a, b) => Math.abs(a.x - racer.x) - Math.abs(b.x - racer.x))[0];
        racer.vx = target ? Math.sign(target.x - racer.x) * 210 : 0;
      }
      if (racer.dizzy > 0) {
        racer.dizzy -= dt;
        racer.vx *= 0.25;
      }
      racer.x = Math.max(80, Math.min(1520, racer.x + racer.vx * dt));
      racer.rig.x = racer.x;
      racer.rig.y = 700;
      racer.rig.jumpZ = 8 * Math.abs(Math.sin(racer.x * 0.14));
      racer.rig.rotation = Math.max(-0.18, Math.min(0.18, racer.vx / 900));
      racer.rig.facing = racer.vx >= 0 ? 1 : -1;
      tickFacing(racer.rig, dt);
    }
    for (let i = drops.length - 1; i >= 0; i--) {
      const drop = drops[i]!;
      if (drop.y > 760) {
        drops.splice(i, 1);
        continue;
      }
      for (const racer of racers) {
        if (Math.abs(drop.x - racer.x) < 36 && drop.y > 640) {
          if (drop.kind === "gold") racer.score += 100;
          else if (drop.kind === "chicken") racer.score += 200;
          else {
            racer.score -= 100;
            racer.dizzy = 0.7;
          }
          drops.splice(i, 1);
          break;
        }
      }
    }
  }

  // Flag rounds and AI reaction curves
  function tickFlag(dt: number): void {
    flagTimer += dt;
    if (flagTimer > 1.2) {
      flagTimer = 0;
      flagRound += 1;
      flagCmd = nextFlag();
      for (const racer of racers) {
        if (!racer.isAI) continue;
        const skill = 0.62 + racer.id * 0.04;
        if (Math.random() < skill && flagCmd.want !== "none") racer.score += 80 + Math.random() * 40;
      }
    }
  }

  // Sprint AI surge
  function tickSprint(dt: number): void {
    for (const racer of racers) {
      if (racer.isAI) racer.x += (90 + racer.id * 8) * dt * 6;
      racer.rig.x = racer.x;
      racer.rig.y = 520 + racer.id * 36;
      racer.rig.jumpZ = 10 * Math.abs(Math.sin(elapsed * 10 + racer.id));
      if (racer.x > 1400 && racer.finished === null) racer.finished = elapsed;
    }
  }

  // Score bar, timer, and control badges
  function drawHud(): void {
    ctx.fillStyle = "rgba(43,30,23,0.45)";
    ctx.fillRect(40, 24, 1520, 54);
    ctx.fillStyle = "#f7eed8";
    ctx.font = wuxiaFont(22);
    ctx.fillText(gameId === "catch_gold" ? "天降元宝" : gameId === "flag_reflex" ? "武林旗令" : "轻功百米", 60, 58);
    ctx.fillText(Math.max(0, duration - Math.max(0, elapsed - 2.2)).toFixed(1) + "s", 1400, 58);
    racers.forEach((racer, index) => {
      ctx.fillText(String(Math.round(racer.score || racer.x)), 360 + index * 220, 58);
    });
    ctx.font = wuxiaFont(16, 400);
    ctx.fillText(gameId === "catch_gold" ? "← → 或拖动接元宝" : gameId === "flag_reflex" ? "← 红旗  → 蓝旗" : "交替按 A/D 或 ←/→", 60, 860);
    if (gameId === "flag_reflex" && splash <= 0) {
      ctx.fillStyle = flagCmd.show === "red" ? "#d94436" : "#3b7dd8";
      ctx.fillRect(700, 200, 200, 120);
      ctx.fillStyle = "#fff8ea";
      ctx.font = wuxiaFont(28);
      ctx.fillText(flagCmd.text, 720, 270);
    }
    if (gameId === "catch_gold") {
      for (const drop of drops) {
        ctx.fillStyle = drop.kind === "gold" ? "#f2b830" : drop.kind === "chicken" ? "#c9842a" : "#6a5344";
        ctx.beginPath();
        ctx.arc(drop.x, drop.y, 12, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Draw one racing standee
  function drawRacer(racer: Racer): void {
    const img = getStandee(racer.heroId);
    const x = gameId === "qinggong_sprint" ? racer.x : racer.x;
    const y = gameId === "flag_reflex" ? 640 : gameId === "qinggong_sprint" ? 560 + racer.id * 40 : 720;
    ctx.fillStyle = "rgba(45,28,16,0.28)";
    ctx.beginPath();
    ctx.ellipse(x, y, 22, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    if (img) ctx.drawImage(img, x - 28, y - 72 - racer.rig.jumpZ, 56, 72);
    if (racer.dizzy > 0) {
      ctx.fillStyle = "#f2b830";
      ctx.fillText("★★★", x - 16, y - 84);
    }
  }

  // 3-2-1 splash
  function drawSplash(): void {
    ctx.fillStyle = "rgba(15,10,6,0.28)";
    ctx.fillRect(0, 0, 1600, 900);
    ctx.fillStyle = "#f2b830";
    ctx.font = wuxiaFont(84);
    ctx.textAlign = "center";
    const n = splash > 1.4 ? "3" : splash > 0.7 ? "2" : splash > 0.2 ? "1" : "开打!";
    ctx.fillText(n, 800, 460);
    ctx.textAlign = "left";
  }

  // Rank by score or finish time
  function finish(): void {
    running = false;
    const ranked = racers
      .slice()
      .sort((a, b) => {
        if (gameId === "qinggong_sprint") return b.x - a.x || a.id - b.id;
        return b.score - a.score || a.id - b.id;
      })
      .map((racer) => String(racer.id));
    cleanup();
    onDone({ rankings: ranked });
  }

  // Remove listeners
  function cleanup(): void {
    window.removeEventListener("keydown", keyDown);
    window.removeEventListener("keyup", keyUp);
    canvas.removeEventListener("pointermove", move);
    canvas.removeEventListener("pointerdown", move);
  }

  requestAnimationFrame(frame);
  return () => {
    running = false;
    cleanup();
  };
}
