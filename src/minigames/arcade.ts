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
import { dpadHit, dpadToSide, TAP_ZONE_IDLE_OPACITY, TAP_ZONE_MAX_PX, TAP_ZONE_MIN_PX } from "./dpadHit.ts";

export interface ArcadeResult {
  rankings: string[];
}

export interface ArcadeHandle {
  stop: () => void;
  press: (control: ArcadeControl, down: boolean) => void;
}

let miniStageScale = 1;

interface MiniLayout {
  cssW: number;
  cssH: number;
  scale: number;
  ox: number;
  oy: number;
}

// Uniform letterbox of the 1600×900 stage inside the viewport
function layoutOf(canvas: HTMLCanvasElement): MiniLayout {
  const cssW = Math.max(1, canvas.clientWidth);
  const cssH = Math.max(1, canvas.clientHeight);
  const scale = Math.min(cssW / 1600, cssH / 900);
  return { cssW, cssH, scale, ox: (cssW - 1600 * scale) / 2, oy: (cssH - 900 * scale) / 2 };
}

// Map a screen point back onto the logical 1600-wide stage
function logicalX(canvas: HTMLCanvasElement, clientX: number): number {
  const rect = canvas.getBoundingClientRect();
  const layout = layoutOf(canvas);
  return (clientX - rect.left - layout.ox) / layout.scale;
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

  // Resize the canvas backing store to the viewport
  function fit(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    canvas.height = Math.max(1, Math.floor(canvas.clientHeight * dpr));
  }
  fit();

  // Keyboard press for human seats
  function onKey(event: KeyboardEvent, down: boolean): void {
    applyArcadeKey(sim, event.key, down);
  }
  const keyDown = (event: KeyboardEvent) => onKey(event, true);
  const keyUp = (event: KeyboardEvent) => onKey(event, false);
  const move = (event: PointerEvent) => {
    applyArcadePointerX(sim, logicalX(canvas, event.clientX));
  };
  window.addEventListener("keydown", keyDown);
  window.addEventListener("keyup", keyUp);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerdown", move);

  const pad = mountMiniPad(gameId, (control, down) => applyArcadePointer(sim, control, down));
  const hud = mountMiniHud(sim);

  // One 60fps frame
  function frame(now: number): void {
    if (!running) return;
    const dt = clampDt((now - last) / 1000);
    last = now;
    fit();
    tickArcade(sim, dt);
    drawArcade(ctx, canvas, sim);
    hud.update(sim);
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

  // Remove listeners, pad, HUD, and the hard timeout
  function cleanup(): void {
    window.removeEventListener("keydown", keyDown);
    window.removeEventListener("keyup", keyUp);
    canvas.removeEventListener("pointermove", move);
    canvas.removeEventListener("pointerdown", move);
    pad.remove();
    hud.root.remove();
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

// Draw the current arcade sim onto a letterboxed stage
function drawArcade(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, sim: ArcadeSim): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const layout = layoutOf(canvas);
  miniStageScale = layout.scale;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#1a120c";
  ctx.fillRect(0, 0, layout.cssW, layout.cssH);
  ctx.setTransform(dpr * layout.scale, 0, 0, dpr * layout.scale, dpr * layout.ox, dpr * layout.oy);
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
  for (const racer of sim.racers) drawRacer(ctx, sim, racer);
  if (sim.gameId === "catch_gold") {
    for (const drop of sim.drops) {
      ctx.fillStyle = drop.kind === "gold" ? "#f2b830" : drop.kind === "chicken" ? "#c9842a" : "#6a5344";
      ctx.beginPath();
      ctx.arc(drop.x, drop.y, 12, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (sim.splash > 0) drawSplash(ctx, sim);
}

// Draw one racing standee at a uniform scale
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
    const starPx = Math.max(16, 14 / Math.max(0.15, miniStageScale));
    ctx.font = wuxiaFont(starPx);
    ctx.textAlign = "center";
    ctx.fillText("★★★", x, y - 84);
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

// DOM HUD with nameplate title, timer, scores, and flag callout
function mountMiniHud(sim: ArcadeSim): { root: HTMLElement; update: (sim: ArcadeSim) => void } {
  const root = document.createElement("div");
  root.className = "mini-hud";
  root.innerHTML =
    '<div class="mini-hud-top"><div class="p12-nameplate mini-title"></div><div class="p12-nameplate mini-timer"></div></div>' +
    '<div class="mini-scores"></div>' +
    '<div class="p12-scroll mini-callout" hidden></div>';
  document.body.appendChild(root);
  const title = root.querySelector(".mini-title") as HTMLElement;
  const timer = root.querySelector(".mini-timer") as HTMLElement;
  const scores = root.querySelector(".mini-scores") as HTMLElement;
  const callout = root.querySelector(".mini-callout") as HTMLElement;
  title.textContent = sim.gameId === "catch_gold" ? "天降元宝" : sim.gameId === "flag_reflex" ? "武林旗令" : "轻功百米";

  // Refresh timer, scores, and the flag command
  function update(next: ArcadeSim): void {
    const left = Math.max(0, next.duration - Math.max(0, next.elapsed - 2.2));
    timer.textContent = left.toFixed(1) + "s";
    timer.classList.toggle("late", left <= 3);
    scores.innerHTML = next.racers
      .map((racer) => '<span class="mini-score' + (racer.isAI ? "" : " human") + '">' + Math.round(racer.score) + "</span>")
      .join("");
    if (next.gameId === "flag_reflex" && next.splash <= 0) {
      callout.hidden = false;
      callout.textContent = next.flagCmd.text;
      callout.dataset.show = next.flagCmd.show;
    } else {
      callout.hidden = true;
    }
  }
  update(sim);
  return { root, update };
}

// Painted touch pad: d-pad, round action buttons, or tap zones
function mountMiniPad(gameId: MiniGameId, onControl: (control: ArcadeControl, down: boolean) => void): HTMLElement {
  const pad = document.createElement("div");
  pad.className = "mini-pad mini-pad-" + gameId;
  pad.setAttribute("role", "group");
  pad.setAttribute("aria-label", "比武操作");
  if (gameId === "flag_reflex") {
    pad.appendChild(roundButton("red", "红旗", onControl));
    pad.appendChild(roundButton("blue", "蓝旗", onControl));
  } else if (gameId === "qinggong_sprint") {
    pad.appendChild(mountDpad(onControl));
  } else {
    pad.appendChild(tapZone("left", "左", onControl));
    pad.appendChild(tapZone("right", "右", onControl));
  }
  document.body.appendChild(pad);
  return pad;
}

// Round action button that swaps to the pressed painting
function roundButton(control: ArcadeControl, label: string, onControl: (control: ArcadeControl, down: boolean) => void): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "mini-pad-btn mini-action-round";
  btn.setAttribute("aria-label", label);
  btn.textContent = label;
  const down = (event: PointerEvent) => {
    event.preventDefault();
    btn.setPointerCapture(event.pointerId);
    btn.classList.add("pressed");
    onControl(control, true);
    onControl(control, false);
  };
  const up = (event: PointerEvent) => {
    event.preventDefault();
    btn.classList.remove("pressed");
  };
  btn.addEventListener("pointerdown", down);
  btn.addEventListener("pointerup", up);
  btn.addEventListener("pointercancel", up);
  return btn;
}

// Large tap zone at 85% idle opacity
function tapZone(control: ArcadeControl, label: string, onControl: (control: ArcadeControl, down: boolean) => void): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "mini-pad-btn mini-tap-zone";
  btn.setAttribute("aria-label", label);
  btn.textContent = label;
  btn.style.opacity = String(TAP_ZONE_IDLE_OPACITY);
  btn.style.width = TAP_ZONE_MIN_PX + 20 + "px";
  btn.style.height = TAP_ZONE_MIN_PX + 20 + "px";
  const down = (event: PointerEvent) => {
    event.preventDefault();
    btn.setPointerCapture(event.pointerId);
    btn.style.opacity = "1";
    onControl(control, true);
  };
  const up = (event: PointerEvent) => {
    event.preventDefault();
    btn.style.opacity = String(TAP_ZONE_IDLE_OPACITY);
    onControl(control, false);
  };
  btn.addEventListener("pointerdown", down);
  btn.addEventListener("pointerup", up);
  btn.addEventListener("pointercancel", up);
  void TAP_ZONE_MAX_PX;
  return btn;
}

// Four-wedge d-pad with a 22% centre dead zone and pointer capture
function mountDpad(onControl: (control: ArcadeControl, down: boolean) => void): HTMLElement {
  const pad = document.createElement("div");
  pad.className = "mini-dpad";
  pad.setAttribute("aria-label", "方向键");
  let held: "left" | "right" | null = null;
  const size = 160;
  pad.style.width = size + "px";
  pad.style.height = size + "px";

  // Read the wedge under the pointer and hold that side
  function apply(event: PointerEvent, down: boolean): void {
    const rect = pad.getBoundingClientRect();
    const dir = dpadHit(event.clientX - rect.left, event.clientY - rect.top, rect.width);
    const side = dir ? dpadToSide(dir) : null;
    if (!down) {
      if (held) onControl(held, false);
      held = null;
      return;
    }
    if (held && held !== side) onControl(held, false);
    held = side;
    if (side) onControl(side, true);
  }

  pad.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    pad.setPointerCapture(event.pointerId);
    apply(event, true);
  });
  pad.addEventListener("pointermove", (event) => {
    if (!pad.hasPointerCapture(event.pointerId)) return;
    apply(event, true);
  });
  const release = (event: PointerEvent) => {
    event.preventDefault();
    apply(event, false);
  };
  pad.addEventListener("pointerup", release);
  pad.addEventListener("pointercancel", release);
  return pad;
}
