import { getStandee, getImage, miniStageLqipUrl, miniStageUrl } from "../renderer/assetLoader.ts";
import { clampDt } from "../renderer/motionRig.ts";
import { wuxiaFont } from "../renderer/wuxiaFont.ts";
import type { GameState, MiniGameId } from "../engine/types.ts";
import {
  applyArcadeKey,
  applyArcadePointer,
  applyArcadePointerX,
  finishArcade,
  makeArcadeSim,
  miniTimeoutSec,
  tickArcade,
  type ArcadeControl,
  type ArcadeSim,
} from "./arcadeSim.ts";

export interface ArcadeResult {
  rankings: string[];
}

export interface ArcadeHandle {
  stop: () => void;
  press: (control: ArcadeControl, down: boolean) => void;
}

// Run one 4P arcade mini-game on a full-screen canvas and resolve rankings
export function playArcade(
  canvas: HTMLCanvasElement,
  state: GameState,
  gameId: MiniGameId,
  onDone: (result: ArcadeResult) => void,
): ArcadeHandle {
  const ctx = canvas.getContext("2d")!;
  const sim = makeArcadeSim(state, gameId);
  let running = true;
  let last = performance.now();
  let finished = false;

  // Resize the canvas to the viewport
  function fit(): void {
    canvas.width = canvas.clientWidth * devicePixelRatio;
    canvas.height = canvas.clientHeight * devicePixelRatio;
  }
  fit();

  // Keyboard press for human seats
  function onKey(event: KeyboardEvent, down: boolean): void {
    applyArcadeKey(sim, event.key, down);
  }
  const keyDown = (event: KeyboardEvent) => onKey(event, true);
  const keyUp = (event: KeyboardEvent) => onKey(event, false);
  const move = (event: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    applyArcadePointerX(sim, ((event.clientX - rect.left) / rect.width) * 1600);
  };
  window.addEventListener("keydown", keyDown);
  window.addEventListener("keyup", keyUp);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerdown", move);

  const pad = mountMiniPad(gameId, (control, down) => applyArcadePointer(sim, control, down));

  // One 60fps frame
  function frame(now: number): void {
    if (!running) return;
    const dt = clampDt((now - last) / 1000);
    last = now;
    tickArcade(sim, dt);
    drawArcade(ctx, canvas, sim);
    if (sim.done) {
      finish();
      return;
    }
    requestAnimationFrame(frame);
  }

  // Rank by score or finish time
  function finish(): void {
    if (finished) return;
    finished = true;
    running = false;
    const rankings = sim.rankings.length > 0 ? sim.rankings : finishArcade(sim, true);
    cleanup();
    onDone({ rankings });
  }

  // Remove listeners, pad, and the hard timeout
  function cleanup(): void {
    window.removeEventListener("keydown", keyDown);
    window.removeEventListener("keyup", keyUp);
    canvas.removeEventListener("pointermove", move);
    canvas.removeEventListener("pointerdown", move);
    pad.remove();
    window.clearTimeout(watchdog);
  }

  const watchdog = window.setTimeout(() => {
    if (!finished) {
      finishArcade(sim, true);
      finish();
    }
  }, Math.round(miniTimeoutSec(gameId) * 1000));

  requestAnimationFrame(frame);
  return {
    stop: () => {
      running = false;
      cleanup();
    },
    press: (control, down) => applyArcadePointer(sim, control, down),
  };
}

// Draw the current arcade sim onto the stretched stage
function drawArcade(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, sim: ArcadeSim): void {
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
  drawHud(ctx, sim);
  for (const racer of sim.racers) drawRacer(ctx, sim, racer);
  if (sim.splash > 0) drawSplash(ctx, sim);
}

// Score bar, timer, and control badges
function drawHud(ctx: CanvasRenderingContext2D, sim: ArcadeSim): void {
  ctx.fillStyle = "rgba(43,30,23,0.45)";
  ctx.fillRect(40, 24, 1520, 54);
  ctx.fillStyle = "#f7eed8";
  ctx.font = wuxiaFont(22);
  ctx.fillText(sim.gameId === "catch_gold" ? "天降元宝" : sim.gameId === "flag_reflex" ? "武林旗令" : "轻功百米", 60, 58);
  ctx.fillText(Math.max(0, sim.duration - Math.max(0, sim.elapsed - 2.2)).toFixed(1) + "s", 1400, 58);
  sim.racers.forEach((racer, index) => {
    ctx.fillText(String(Math.round(racer.score || racer.x)), 360 + index * 220, 58);
  });
  ctx.font = wuxiaFont(16, 400);
  ctx.fillText(
    sim.gameId === "catch_gold" ? "按住左右，或拖动接元宝" : sim.gameId === "flag_reflex" ? "点红旗或蓝旗" : "交替点左右前进",
    60,
    860,
  );
  if (sim.gameId === "flag_reflex" && sim.splash <= 0) {
    ctx.fillStyle = sim.flagCmd.show === "red" ? "#d94436" : "#3b7dd8";
    ctx.fillRect(700, 200, 200, 120);
    ctx.fillStyle = "#fff8ea";
    ctx.font = wuxiaFont(28);
    ctx.fillText(sim.flagCmd.text, 720, 270);
  }
  if (sim.gameId === "catch_gold") {
    for (const drop of sim.drops) {
      ctx.fillStyle = drop.kind === "gold" ? "#f2b830" : drop.kind === "chicken" ? "#c9842a" : "#6a5344";
      ctx.beginPath();
      ctx.arc(drop.x, drop.y, 12, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

// Draw one racing standee
function drawRacer(ctx: CanvasRenderingContext2D, sim: ArcadeSim, racer: ArcadeSim["racers"][number]): void {
  const img = getStandee(racer.heroId);
  const x = racer.x;
  const y = sim.gameId === "flag_reflex" ? 640 : sim.gameId === "qinggong_sprint" ? 560 + racer.id * 40 : 720;
  ctx.fillStyle = "rgba(45,28,16,0.28)";
  ctx.beginPath();
  ctx.ellipse(x, y, 22, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  if (img) ctx.drawImage(img, x - 28, y - 72 - racer.jumpZ, 56, 72);
  if (racer.dizzy > 0) {
    ctx.fillStyle = "#f2b830";
    ctx.fillText("★★★", x - 16, y - 84);
  }
}

// 3-2-1 splash
function drawSplash(ctx: CanvasRenderingContext2D, sim: ArcadeSim): void {
  ctx.fillStyle = "rgba(15,10,6,0.28)";
  ctx.fillRect(0, 0, 1600, 900);
  ctx.fillStyle = "#f2b830";
  ctx.font = wuxiaFont(84);
  ctx.textAlign = "center";
  const n = sim.splash > 1.4 ? "3" : sim.splash > 0.7 ? "2" : sim.splash > 0.2 ? "1" : "开打!";
  ctx.fillText(n, 800, 460);
  ctx.textAlign = "left";
}

// On-screen pad with 56px-plus tap and hold targets
function mountMiniPad(gameId: MiniGameId, onControl: (control: ArcadeControl, down: boolean) => void): HTMLElement {
  const pad = document.createElement("div");
  pad.className = "mini-pad";
  pad.setAttribute("role", "group");
  pad.setAttribute("aria-label", "比武操作");
  const buttons: Array<{ control: ArcadeControl; label: string; hold: boolean }> =
    gameId === "flag_reflex"
      ? [
          { control: "red", label: "红旗", hold: false },
          { control: "blue", label: "蓝旗", hold: false },
        ]
      : [
          { control: "left", label: "左", hold: gameId === "catch_gold" },
          { control: "right", label: "右", hold: gameId === "catch_gold" },
        ];
  for (const spec of buttons) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "mini-pad-btn";
    btn.textContent = spec.label;
    const down = (event: PointerEvent) => {
      event.preventDefault();
      btn.setPointerCapture(event.pointerId);
      onControl(spec.control, true);
      if (!spec.hold) onControl(spec.control, false);
    };
    const up = (event: PointerEvent) => {
      event.preventDefault();
      if (spec.hold) onControl(spec.control, false);
    };
    btn.addEventListener("pointerdown", down);
    btn.addEventListener("pointerup", up);
    btn.addEventListener("pointercancel", up);
    btn.addEventListener("pointerleave", up);
    pad.appendChild(btn);
  }
  document.body.appendChild(pad);
  return pad;
}
