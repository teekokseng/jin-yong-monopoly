import { soundEngine } from "../audio/soundEngine.ts";
import { scaledPayout } from "../engine/minigames.ts";
import type { GameState, MiniGameId } from "../engine/types.ts";
import { portraitUrl } from "../renderer/assetLoader.ts";
import { clampDt } from "../renderer/motionRig.ts";
import {
  applyArcadeKey,
  applyArcadePointer,
  applyArcadePointerX,
  finishArcade,
  makeArcadeSim,
  MINI_INTRO_SEC,
  MINI_OUTRO_SEC,
  MINI_SPLASH_SEC,
  miniTimeoutSec,
  RACE_LENGTH,
  tickArcade,
  type ArcadeControl,
  type ArcadeEvent,
  type ArcadeSim,
} from "./arcadeSim.ts";
import { FlatStage } from "./flatStage.ts";

export interface ArcadeResult {
  rankings: string[];
}

export interface ArcadeHandle {
  stop: () => void;
  press: (control: ArcadeControl, down: boolean) => void;
}

// The picture behind a mini-game, in 3D or flat
export interface MiniStage {
  draw(time: number, dt: number): void;
  react(events: ArcadeEvent[], time: number): void;
  podium(rankings: string[], time: number): void;
  logicalX(clientX: number): number;
  screenOf(id: number): { x: number; y: number } | null;
  dispose(): void;
}

const GAME: Record<MiniGameId, { title: string; goal: string; rules: Array<[string, string]> }> = {
  catch_gold: {
    title: "天降元宝",
    goal: "接住掉下来的宝贝，躲开火药！",
    rules: [["元宝 +100", "gold"], ["大元宝 +300", "big"], ["叫花鸡 +200", "food"], ["火药 −150", "bomb"]],
  },
  flag_reflex: {
    title: "武林旗令",
    goal: "听口令举旗，越快分越高！",
    rules: [["举对 +100~200", "gold"], ["叫「别举」就不动", "food"], ["举错 −60", "bomb"]],
  },
  qinggong_sprint: {
    title: "轻功百米",
    goal: "左右脚轮流踩，遇栏就跃！",
    rules: [["左右交替才加速", "gold"], ["看准竹栏按跃", "food"], ["撞栏会摔慢", "bomb"]],
  },
};
const HOW: Record<MiniGameId, string> = {
  catch_gold: "拖动屏幕，或按住左右键",
  flag_reflex: "左键红旗，右键蓝旗",
  qinggong_sprint: "左右键交替，上键或空格起跃",
};
const PLACE = ["一", "二", "三", "四"];

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent?: HTMLElement, text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  parent?.appendChild(node);
  return node;
}

// Run one arcade mini-game: rules card, countdown, play, podium, then hand back the rankings
export function playArcade(canvas: HTMLCanvasElement, state: GameState, gameId: MiniGameId, onDone: (result: ArcadeResult) => void): ArcadeHandle {
  const sim = makeArcadeSim(state, gameId);
  let stage: MiniStage | null = null;
  let phase: "intro" | "play" | "podium" | "closed" = "intro";
  let last = performance.now();
  const born = last;
  let raf = 0;
  let timer = 0;

  void import("./stage3d.ts")
    .then(({ Stage3D }) => new Stage3D(canvas, sim))
    .catch((error: unknown) => {
      console.warn("3D stage unavailable, drawing the flat one", error);
      return new FlatStage(canvas, sim);
    })
    .then((made: MiniStage) => {
      if (phase === "closed") made.dispose();
      else stage = made;
    });

  const hud = mountHud(state, sim);
  const pad = mountPad(gameId, (control, down) => {
    if (phase === "play") applyArcadePointer(sim, control, down);
  });
  pad.hidden = true;
  const intro = mountIntro(gameId, begin);

  const keyDown = (event: KeyboardEvent) => {
    const go = event.key === " " || event.key === "Enter";
    if (go || event.key.startsWith("Arrow")) event.preventDefault();
    if (event.repeat) return;
    if (go && phase === "intro") begin();
    else if (go && phase === "podium") close();
    else if (phase === "play") applyArcadeKey(sim, event.key, true);
  };
  const keyUp = (event: KeyboardEvent) => applyArcadeKey(sim, event.key, false);
  const point = (event: PointerEvent) => {
    if (stage && phase === "play" && gameId === "catch_gold") applyArcadePointerX(sim, stage.logicalX(event.clientX));
  };
  window.addEventListener("keydown", keyDown);
  window.addEventListener("keyup", keyUp);
  canvas.addEventListener("pointermove", point);
  canvas.addEventListener("pointerdown", point);

  // Close the rules card and start counting down
  function begin(): void {
    if (phase !== "intro") return;
    phase = "play";
    intro.remove();
    pad.hidden = false;
    hud.root.classList.add("on");
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      finishArcade(sim, true);
      award();
    }, miniTimeoutSec(gameId) * 1000 + 1500);
  }

  // Everyone up on the steps with their prize money
  function award(): void {
    if (phase !== "play") return;
    phase = "podium";
    pad.remove();
    hud.root.remove();
    stage?.podium(sim.rankings, (performance.now() - born) / 1000);
    const mine = state.players.find((player) => !player.isAI && sim.rankings.includes(String(player.id)));
    soundEngine.play(mine && sim.rankings.indexOf(String(mine.id)) < 2 ? "minigame_win" : "minigame_lose");
    result = mountResult(state, sim, close);
    window.clearTimeout(timer);
    timer = window.setTimeout(close, MINI_OUTRO_SEC * 1000);
  }
  let result: HTMLElement | null = null;

  function close(): void {
    if (phase === "closed") return;
    cleanup();
    onDone({ rankings: sim.rankings });
  }

  function frame(now: number): void {
    if (phase === "closed") return;
    raf = requestAnimationFrame(frame);
    const dt = clampDt((now - last) / 1000);
    last = now;
    const time = (now - born) / 1000;
    if (phase === "play" && stage) {
      tickArcade(sim, dt);
      const events = sim.events.splice(0);
      stage.react(events, time);
      hud.update(events, stage);
      chime(sim, events);
      if (sim.done) award();
    }
    stage?.draw(time, dt);
  }

  function cleanup(): void {
    phase = "closed";
    cancelAnimationFrame(raf);
    window.clearTimeout(timer);
    window.removeEventListener("keydown", keyDown);
    window.removeEventListener("keyup", keyUp);
    canvas.removeEventListener("pointermove", point);
    canvas.removeEventListener("pointerdown", point);
    for (const node of [pad, hud.root, intro, result]) node?.remove();
    stage?.dispose();
    stage = null;
  }

  timer = window.setTimeout(begin, MINI_INTRO_SEC * 1000);
  raf = requestAnimationFrame(frame);
  return {
    stop: cleanup,
    press: (control, down) => applyArcadePointer(sim, control, down),
  };
}

// Sounds for the person playing, not for every rival
function chime(sim: ArcadeSim, events: ArcadeEvent[]): void {
  const me = sim.racers.find((racer) => !racer.isAI)?.id;
  for (const event of events) {
    if (event.type === "call") soundEngine.play("step_hop");
    if (!("id" in event) || event.id !== me) continue;
    if (event.type === "catch") soundEngine.play(event.kind === "bomb" ? "unlucky_hit" : "collect_gold");
    else if (event.type === "answer") {
      if (event.points !== 0) soundEngine.play(event.ok ? "collect_gold" : "unlucky_hit");
    } else if (event.type === "trip") soundEngine.play("unlucky_hit");
    else if (event.type === "jump") soundEngine.play("step_hop");
  }
}

// Card that says what to do before the clock starts
function mountIntro(gameId: MiniGameId, onStart: () => void): HTMLElement {
  const game = GAME[gameId];
  const layer = el("div", "mini-layer", document.body);
  const card = el("div", "mini-card", layer);
  el("div", "mini-card-title", card, game.title);
  el("p", "mini-goal", card, game.goal);
  const list = el("div", "mini-rules", card);
  for (const [text, look] of game.rules) el("span", "mini-rule " + look, list, text);
  el("p", "mini-how", card, HOW[gameId]);
  const button = el("button", "mini-start", card, "开始比武");
  button.type = "button";
  button.addEventListener("click", onStart);
  return layer;
}

// Placings and prize money over the podium
function mountResult(state: GameState, sim: ArcadeSim, onClose: () => void): HTMLElement {
  const layer = el("div", "mini-layer low", document.body);
  const card = el("div", "mini-card result", layer);
  el("div", "mini-card-title", card, GAME[sim.gameId].title + " · 揭榜");
  const list = el("div", "mini-ranks", card);
  sim.rankings.forEach((id, rank) => {
    const player = state.players[Number(id)]!;
    const racer = sim.racers.find((row) => row.id === player.id)!;
    const row = el("div", "mini-rank s" + player.id + (player.isAI ? "" : " me"), list);
    row.style.animationDelay = 0.25 + (sim.rankings.length - 1 - rank) * 0.22 + "s";
    el("i", "r" + (rank + 1), row, PLACE[rank]);
    const face = el("img", "", row);
    face.src = portraitUrl(player.heroId);
    face.alt = "";
    el("b", "", row, player.name);
    el("small", "", row, sim.gameId !== "qinggong_sprint" ? racer.score + "分" : racer.finished !== null ? racer.finished.toFixed(2) + "秒" : Math.round((racer.x / RACE_LENGTH) * 100) + "米");
    el("strong", "", row, "+" + scaledPayout(player, rank) + "两");
  });
  const button = el("button", "mini-start", card, "领赏");
  button.type = "button";
  button.addEventListener("click", onClose);
  return layer;
}

// Clock, score chips, the flag order, the countdown and the points that float up
function mountHud(state: GameState, sim: ArcadeSim): { root: HTMLElement; update: (events: ArcadeEvent[], stage: MiniStage) => void } {
  const root = el("div", "mini-hud", document.body);
  const top = el("div", "mini-hud-top", root);
  el("div", "mini-title", top, GAME[sim.gameId].title);
  const clock = el("div", "mini-timer", top);
  const row = el("div", "mini-scores", root);
  const chips = sim.racers.map((racer) => {
    const chip = el("div", "mini-score s" + racer.id + (racer.isAI ? "" : " me"), row);
    const face = el("img", "", chip);
    face.src = portraitUrl(racer.heroId);
    face.alt = state.players[racer.id]!.name;
    return { chip, value: el("b", "", chip, "0"), racer };
  });
  const order = el("div", "mini-callout", root);
  order.hidden = true;
  const count = el("div", "mini-count", root);
  let said = "";
  let shown = "";

  const pop = (text: string, look: string, at: { x: number; y: number } | null) => {
    if (!at) return;
    const node = el("div", "mini-pop " + look, root, text);
    node.style.left = Math.max(46, Math.min(window.innerWidth - 46, at.x)) + "px";
    node.style.top = Math.max(110, at.y) + "px";
    window.setTimeout(() => node.remove(), 900);
  };

  function update(events: ArcadeEvent[], stage: MiniStage): void {
    const left = Math.max(0, Math.min(sim.duration, sim.duration - (sim.elapsed - MINI_SPLASH_SEC)));
    clock.textContent = String(Math.ceil(left));
    clock.classList.toggle("late", left <= 5);
    const race = sim.gameId === "qinggong_sprint";
    const best = Math.max(...sim.racers.map((racer) => (race ? racer.x : racer.score)));
    for (const { chip, value, racer } of chips) {
      const text = race ? (racer.finished !== null ? racer.finished.toFixed(1) + "秒" : Math.min(100, Math.floor((racer.x / RACE_LENGTH) * 100)) + "米") : String(racer.score);
      if (value.textContent !== text) value.textContent = text;
      chip.classList.toggle("lead", best > 0 && (race ? racer.x : racer.score) === best);
      if (race) chip.style.setProperty("--run", Math.min(100, (racer.x / RACE_LENGTH) * 100) + "%");
    }
    const beat = sim.splash > 1.5 ? "3" : sim.splash > 0.8 ? "2" : sim.splash > 0.1 ? "1" : sim.elapsed < MINI_SPLASH_SEC + 0.7 ? "开始！" : "";
    if (beat !== said) {
      said = beat;
      count.textContent = beat;
      count.classList.remove("beat");
      void count.offsetWidth;
      if (beat) {
        count.classList.add("beat");
        soundEngine.play("step_hop");
      }
    }
    if (sim.gameId === "flag_reflex" && sim.splash <= 0) {
      const key = sim.flagRound + sim.flagCmd.text;
      if (key !== shown) {
        shown = key;
        order.hidden = false;
        order.textContent = sim.flagCmd.text;
        order.dataset.show = sim.flagCmd.show;
        order.classList.remove("beat");
        void order.offsetWidth;
        order.classList.add("beat");
      }
    }
    for (const event of events) {
      if (!("id" in event)) continue;
      const mine = !sim.racers.find((racer) => racer.id === event.id)!.isAI;
      const at = stage.screenOf(event.id);
      const size = mine ? " mine" : "";
      if (event.type === "catch") {
        pop((event.points > 0 ? "+" : "−") + Math.abs(event.points), (event.points > 0 ? "good" : "bad") + size, at);
        if (mine && event.combo >= 3 && event.combo % 3 === 0) pop(event.combo + "连接！", "combo", at && { x: at.x, y: at.y - 42 });
      } else if (event.type === "answer") {
        if (event.points > 0) pop((mine && event.points >= 160 ? "神速 +" : "+") + event.points, "good" + size, at);
        else if (event.points < 0) pop("举错了 −60", "bad" + size, at);
        else if (mine) pop("慢了", "bad" + size, at);
      } else if (event.type === "trip") pop("哎哟！", "bad" + size, at);
      else if (event.type === "finish") pop("第" + PLACE[event.place - 1] + "名！", "combo", at);
    }
  }
  return { root, update };
}

// Big thumb buttons for whichever game this is
function mountPad(gameId: MiniGameId, onControl: (control: ArcadeControl, down: boolean) => void): HTMLElement {
  const pad = el("div", "mini-pad mini-pad-" + gameId, document.body);
  pad.setAttribute("role", "group");
  pad.setAttribute("aria-label", "比武操作");
  const keys: Array<[ArcadeControl, string, string]> =
    gameId === "flag_reflex" ? [["red", "红旗", "red"], ["blue", "蓝旗", "blue"]] : gameId === "qinggong_sprint" ? [["left", "左脚", "gold"], ["jump", "跃", "green"], ["right", "右脚", "gold"]] : [["left", "◀", "gold"], ["right", "▶", "gold"]];
  for (const [control, label, look] of keys) {
    const button = el("button", "mini-pad-btn " + look, pad, label);
    button.type = "button";
    button.setAttribute("aria-label", control === "left" && gameId === "catch_gold" ? "左" : control === "right" && gameId === "catch_gold" ? "右" : label);
    const press = (down: boolean) => (event: PointerEvent) => {
      event.preventDefault();
      if (down) button.setPointerCapture(event.pointerId);
      button.classList.toggle("pressed", down);
      onControl(control, down);
    };
    button.addEventListener("pointerdown", press(true));
    button.addEventListener("pointerup", press(false));
    button.addEventListener("pointercancel", press(false));
  }
  return pad;
}
