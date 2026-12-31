// パチスロ: pull the lever, then stop three reels so their numbers add up to the goal
import { DICE_MACHINES } from "../data/diceMachines.ts";
import { SEVEN, TREASURE, settleSpin } from "../engine/machines.ts";
import { L, SHOW, STRIPS, TINT, buildCab, chrome2, loadArt, worth } from "./pachiCabinet.js";
import { tone, tune } from "./sound.js";
import { word } from "./wheelCabinet.js";
import * as THREE from "three";

const TURN = Math.PI * 2;
const HEROES = ["huang", "yang", "ling", "wei", "zhang"];
const GOLDEN = ["#fffbd0", "#ffcf1a", "#ff6a00"];
const NUMBER = ["#fffbe0", "#ffd21a", "#ff7a00", "#d02000"];
const lerp = (a, b, k) => a + (b - a) * k;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
// Springs a little past the end before it rests
const pop = (t) => (t <= 0 ? 0 : t < 1 ? 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2 : 1);

export async function createPachi(world) {
  const art = await loadArt();
  const M = buildCab(world.scene, art);
  const reels = M.reels;
  world.heap(M.group, [[0, -4.78, 0.5, 2.15, 0.1, 110, 0.95], [-3.3, -5.5, 0.7, 1, 0.8, 90, 1.45], [3.3, -5.5, 0.7, 1, 0.8, 90, 1.45]]);
  const glints = world.glints(M.group, [[-2.7, 4.1], [2.7, 4.2], [-1.2, 5.6], [1.1, 5.7], [0, 5.2], [-2.05, 1.27], [2.05, 1.3], [-2.6, -1.3], [2.7, -1.4], [-2.1, -2.4], [2.1, -2.45], [-2.5, -4.9], [2.5, -4.8], [0.67, 1.1]], 0.9);
  const tint = new THREE.Color();

  let opt = null;
  let phase = "idle";
  let say = "";
  let clock = 0;
  let cut = null;
  let hero = 0;
  let heroAge = 0;
  let reach = null;
  let win = 0;
  let jack = 0;
  let pull = 0;
  let hold = 0;
  let result = null;
  let pot = 0;
  let infoKey = "";
  let odd = 0;

  const symbolAt = (i, pos) => STRIPS[i][((Math.round(pos) % L) + L) % L];
  const shown = (i) => symbolAt(i, reels[i].goal);
  const stopped = () => [0, 1, 2].filter((i) => reels[i].state !== "spin");
  const settled = () => reels.every((r) => r.state !== "slip");
  const speed = () => DICE_MACHINES.pachislot.speed * (opt.powered ? DICE_MACHINES.power.reelSpeed : 1);
  const tell = (text) => {
    if (text) say = text;
    opt?.onView({ phase, say, live: reels.map((r) => phase === "rolling" && r.state === "spin"), choices: [], canLeave: phase === "idle" });
  };
  const banner = (text, sub, cols, who, secs) => {
    cut = { text, sub, cols, who, secs, age: 0 };
  };

  function pullLever() {
    if (phase !== "idle") return;
    phase = "rolling";
    pull = 1;
    if (opt.powered) {
      banner("内力爆发", "转轮变慢", ["#e8ffff", "#4ad8ff", "#0a50ff"], "zhang", 1.6);
      tune([392, 523, 659, 784], 0.08);
    }
    reels.forEach((r, i) => {
      r.state = "spin";
      r.v = 0;
      // A random wait, so a rhythm learnt by heart does not work
      r.delay = i * 0.12 + Math.random() * 0.3;
      r.win = false;
    });
    tone(130, 0.2, 0.09);
    tone(196, 0.25, 0.07, 0.06);
    tell(opt.powered ? "内力爆发！转轮变慢，看准再停" : `停下三轮，凑成 ${opt.goal}`);
  }

  // The symbol that would complete the goal, once two reels rest
  function wanted() {
    const rest = stopped();
    if (rest.length !== 2) return null;
    const [a, b] = rest.map(shown);
    if (a === b && (a === SEVEN || a === TREASURE)) return a;
    const left = opt.goal - worth(a) - worth(b);
    return left >= 1 && left <= 4 ? String(left) : null;
  }

  function stop(i) {
    const r = reels[i];
    if (phase !== "rolling" || !r || r.state !== "spin" || r.v < speed() * 0.3) return;
    r.goal = Math.ceil(r.pos - 0.12);
    const want = wanted();
    const reachCells = (DICE_MACHINES.pachislot.helpMs / 1000) * r.v;
    for (let ahead = 0; want && ahead <= reachCells; ahead++) {
      if (symbolAt(i, r.goal + ahead) !== want) continue;
      r.goal += ahead;
      break;
    }
    r.state = "slip";
    M.stops[i].press = 1;
    tone(880, 0.05, 0.07);
    tone(220, 0.09, 0.08, 0.02);
    tell();
  }

  function landed() {
    if (!settled()) return;
    const rest = stopped();
    if (rest.length === 3) return finish();
    if (rest.length !== 2) return;
    reach = wanted();
    const sum = rest.reduce((total, i) => total + worth(shown(i)), 0);
    if (!reach) return tell(`已有 ${sum} 步，凑不成 ${opt.goal} 了`);
    banner("听牌！", reach === SEVEN ? "再来一个七" : reach === TREASURE ? "再来一个宝" : `停在 ${reach}`, ["#fff6c0", "#ffb400", "#ff3a00"], "yang", 1.5);
    tune([659, 784, 659, 784], 0.1, 0.04);
    tell(`听牌！最后一轮停在「${reach}」`);
  }

  function finish() {
    const symbols = [0, 1, 2].map(shown);
    const spin = { machine: "pachislot", goal: opt.goal, symbols };
    const paid = settleSpin(spin, opt.pot);
    result = { spin, paid };
    phase = "done";
    reach = null;
    hold = 1.5;
    const same = symbols.every((s) => s === symbols[0]);
    if (paid.jackpot) {
      win = jack = 5;
      hold = 4.6;
      world.rain(3.2);
      world.burst(120, -4.6);
      banner("大当たり", "独得彩池 +" + paid.silver, ["#ffffff", "#ff5ad0", "#ff1a2a"], "all", 5);
      tune([523, 659, 784, 1047, 784, 1047, 1319, 1568, 1319, 1568, 2093], 0.12, 0.06);
      say = `大奖！走 ${paid.steps} 步，独得 ${paid.silver} 两`;
    } else if (same && symbols[0] === TREASURE) {
      win = 3;
      hold = 2.8;
      world.burst(90, -4.6);
      banner("三宝临门", "+" + paid.silver, GOLDEN, "wei", 3);
      tune([659, 784, 1047, 1319, 1568], 0.1);
      say = `三宝临门！走 ${paid.steps} 步，得 ${paid.silver} 两`;
    } else if (paid.hit) {
      win = 2.4;
      hold = 1.9;
      world.burst(50, -4.6);
      banner(same ? "完美！" : "神准！", `${paid.steps} 步  +${paid.silver}`, GOLDEN, ["huang", "ling", "yang"][paid.steps % 3], 2.4);
      tune([659, 784, 1047, 1319], 0.09);
      say = `神准！走 ${paid.steps} 步，赏银 ${paid.silver} 两`;
    } else if (same) {
      win = 1.6;
      world.burst(30, -4.6);
      banner("三连！", "+" + paid.silver, GOLDEN, "ling", 2);
      tune([784, 1047], 0.1);
      say = `三连！走 ${paid.steps} 步，得 ${paid.silver} 两`;
    } else {
      tone(262, 0.18, 0.05);
      tone(196, 0.3, 0.05, 0.14);
      say = `走 ${paid.steps} 步` + (paid.silver ? `，得 ${paid.silver} 两` : `，差一点到 ${opt.goal}`);
    }
    if (paid.jackpot) pot = DICE_MACHINES.jackpot.afterWin;
    for (const r of reels) r.win = paid.hit || same;
    tell();
  }

  function leave() {
    if (!result) return;
    const { spin } = result;
    result = null;
    opt.onDone(spin);
  }

  function hero2d(c, image, x, h, flip) {
    const w = (h * image.width) / image.height;
    c.save();
    c.translate(x, 576 - h + 10);
    if (flip) c.scale(-1, 1);
    c.drawImage(image, -w / 2, 0, w, h);
    c.restore();
  }

  function drawCut(c, W, H) {
    const enter = pop(clamp(cut.age * 3.2, 0, 1));
    const all = cut.who === "all";
    const q = c.createRadialGradient(W / 2, H / 2, 20, W / 2, H / 2, W * 0.62);
    q.addColorStop(0, cut.cols[0]);
    q.addColorStop(0.35, cut.cols[1]);
    q.addColorStop(1, cut.cols[2]);
    c.globalAlpha = clamp(cut.age * 5, 0, 1);
    c.fillStyle = q;
    c.fillRect(0, 0, W, H);
    c.save();
    c.translate(W / 2, H / 2);
    c.rotate(clock * 0.12);
    c.fillStyle = "#ffffff40";
    for (let i = 0; i < 18; i++) {
      c.rotate(TURN / 18);
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(900, -60);
      c.lineTo(900, 60);
      c.fill();
    }
    c.restore();
    c.globalAlpha = 1;
    if (all) HEROES.forEach((name, i) => hero2d(c, art[name], W * [0.5, 0.27, 0.73, 0.09, 0.91][i], (i ? 430 : 560) * Math.min(1, pop(clamp(cut.age * 2.5 - i * 0.22, 0, 1))) + Math.sin(clock * 3 + i) * 8, i % 2));
    else hero2d(c, art[cut.who], lerp(-260, W * 0.25, enter), 585 + Math.sin(clock * 2.2) * 6);
    const x = all ? W / 2 : W * 0.66;
    const size = all ? 190 : cut.text.length > 3 ? 148 : 186;
    c.save();
    c.translate(x, H * (all ? 0.6 : 0.42));
    c.scale(enter, enter);
    c.rotate(-0.05);
    chrome2(c, cut.text, 0, 0, size, ["#fffbe0", "#ffd21a", "#ff4a00", "#a80000"], "#fff", "#4a0010");
    c.restore();
    c.save();
    c.translate(x, H * 0.84);
    c.scale(enter, enter);
    chrome2(c, cut.sub, 0, 0, cut.sub.length > 10 ? 74 : 92, ["#fff", "#dff4ff", "#5ab8ff"], "#1a2a8a", "#0a0428", 0.8);
    c.restore();
  }

  function drawGoal(c, W, H) {
    const enter = pop(clamp(heroAge * 2, 0, 1));
    hero2d(c, art[HEROES[hero]], lerp(-240, W * 0.2, enter), 560 + Math.sin(clock * 1.8) * 7);
    word(c, "目标 · " + opt.goalText, W * 0.66, 70, 58, "#ffe9a8", "#3a0a50", 10);
    chrome2(c, String(opt.goal), W * 0.66, H * 0.4, phase === "rolling" ? 212 : 236 + Math.sin(clock * 2.4) * 8, NUMBER, "#fff", "#3a0010");
    const y = H * 0.79;
    for (let i = 0; i < 3; i++) {
      const x = W * 0.66 + (i - 1) * 182;
      const on = phase !== "idle" && reels[i].state === "rest";
      c.fillStyle = on ? "#fff" : "#0c0320c0";
      c.strokeStyle = "#ffd86a";
      c.lineWidth = 6;
      c.beginPath();
      c.roundRect(x - 71, y - 66, 142, 132, 22);
      c.fill();
      c.stroke();
      if (on) chrome2(c, shown(i), x, y + 4, 96, TINT[shown(i)] ?? ["#fff6b0", "#ffc21a", "#c46a00"]);
      else word(c, "?", x, y + 4, 92, "#ffffff70", "#0000", 1);
      if (i < 2) word(c, "+", x + 91, y + 2, 60, "#ffe03a", "#3a0a50", 9);
    }
  }

  function drawScreen(c, W, H) {
    c.save();
    const s = Math.max(W / art.town.width, H / art.town.height) * 1.22;
    c.drawImage(art.town, (W - art.town.width * s) / 2 + Math.sin(clock * 0.12) * 60, (H - art.town.height * s) / 2, art.town.width * s, art.town.height * s);
    const shade = c.createLinearGradient(0, 0, W, 0);
    shade.addColorStop(0, "#1a052c00");
    shade.addColorStop(0.45, "#1a052c80");
    shade.addColorStop(1, "#1a052cc0");
    c.fillStyle = shade;
    c.fillRect(0, 0, W, H);
    if (cut) drawCut(c, W, H);
    else drawGoal(c, W, H);
    const { full } = DICE_MACHINES.power;
    for (let i = 0; i < full; i++) {
      const lit = opt.charge > i;
      const tall = Math.min(58, 232 / full);
      c.fillStyle = lit ? "#4ae8ff" : "#0c0320b0";
      c.strokeStyle = "#c8f6ff";
      c.lineWidth = 4;
      c.shadowColor = "#2ad0ff";
      c.shadowBlur = lit ? 22 : 0;
      c.beginPath();
      c.roundRect(26, 40 + (full - 1 - i) * tall, 34, tall - 12, 8);
      c.fill();
      c.stroke();
    }
    c.shadowBlur = 0;
    word(c, "气", 43, 298, 44, "#c8f6ff", "#0a2a60", 8);
    c.restore();
  }

  function drawInfo() {
    const steps = result ? result.paid.steps : phase === "idle" ? "—" : stopped().filter((i) => reels[i].state === "rest").reduce((sum, i) => sum + worth(shown(i)), 0);
    const pay = result ? result.paid.silver : 0;
    const key = [Math.round(pot), steps, pay].join();
    if (key === infoKey) return;
    infoKey = key;
    M.infoTex.repaint((c, W, H) => {
      const q = c.createLinearGradient(0, 0, 0, H);
      q.addColorStop(0, "#1a0010");
      q.addColorStop(0.5, "#480018");
      q.addColorStop(1, "#1a0010");
      c.fillStyle = q;
      c.fillRect(0, 0, W, H);
      word(c, "彩池 " + Math.round(pot), 190, H / 2 + 4, 64, "#ffd83a", "#200008", 8);
      word(c, "步数 " + steps, 512, H / 2 + 4, 64, "#7affb0", "#200008", 8);
      word(c, "赏银 " + pay, 834, H / 2 + 4, 64, "#ff9ad0", "#200008", 8);
    });
  }

  function moveReels(dt, t) {
    let ended = false;
    reels.forEach((r, i) => {
      const spinning = r.state === "spin";
      if (spinning) {
        r.delay -= dt;
        if (r.delay < 0) r.v = Math.min(speed(), r.v + dt * speed() * 4);
        r.pos += r.v * dt;
      } else if (r.state === "slip") {
        r.pos = Math.min(r.goal, r.pos + Math.max(r.v, 4) * dt);
        if (r.pos >= r.goal) {
          r.state = "rest";
          r.v = 0;
          r.kick = 1;
          ended = true;
        }
      }
      r.kick = Math.max(0, (r.kick ?? 0) - dt * 7);
      r.t.offset.y = ((r.pos + 0.5 + 0.05 * Math.sin(r.kick * Math.PI) - SHOW / 2) / L) % 1;
      r.glow = lerp(r.glow ?? 0, r.win ? 1 : 0, 0.08);
      r.lit.material.opacity = r.glow * (0.13 + 0.07 * Math.sin(t * 4 + i));
      r.mt.color.setScalar(lerp(r.mt.color.r, spinning ? 0.95 : 0.86, 0.1));
      r.box.tick(t * (r.win ? 2 : 1), r.win ? 1.25 : 0.7);
      const button = M.stops[i];
      button.press = Math.max(0, button.press - dt * 4);
      button.cap.position.z = -0.09 * Math.sin(button.press * Math.PI);
      button.mt.color.set(spinning ? "#2a62ff" : "#701024");
      button.mt.emissive.set(spinning ? "#1a50ff" : "#500010");
      button.mt.emissiveIntensity = spinning ? 1.3 + 0.35 * Math.sin(t * 5 + i) : 0.5;
    });
    if (ended) landed();
  }

  function lights(dt, t) {
    M.arm.rotation.x = Math.sin(pull * Math.PI) * 0.95;
    M.dome.material.emissiveIntensity = phase === "idle" ? 0.75 + 0.4 * Math.sin(t * 3) : 0.15;
    const led = M.led.uniforms;
    led.t.value += dt * (win ? 1.9 : phase === "rolling" ? 1.3 : 0.7);
    led.k.value = lerp(led.k.value, win ? 1.2 : reach ? 1.1 : 0.95, 0.08);
    led.r.value = lerp(led.r.value, jack ? 1 : 0, 0.05);
    M.neons.forEach((tube, i) => tube.tick(t * (win ? 2 : 1), 1 + (win ? 0.35 : 0) + 0.08 * Math.sin(t * 1.6 + i)));
    M.feathers.forEach((feather, i) => {
      const q = 0.5 + 0.5 * Math.sin(t * (win ? 4 : 2) - (i % 6) * 0.8);
      if (jack) tint.setHSL(((i % 6) / 6 + t * 0.15) % 1, 1, 0.55);
      else tint.set(i % 2 ? "#ffb020" : "#ff2a55");
      feather.material.color.copy(tint).multiplyScalar(0.5 + q * 1.2);
    });
  }

  reels.forEach((r, i) => {
    r.pos = r.goal = [2, 5, 3][i] % L;
    r.state = "rest";
  });

  return {
    group: M.group,
    glints,
    size: { top: 6.15, bottom: -5.6, width: 6.2, floor: -5.6 },
    open(options) {
      opt = options;
      phase = "idle";
      pot = options.pot;
      cut = reach = result = null;
      win = jack = pull = 0;
      hero = (hero + 1) % HEROES.length;
      heroAge = 0;
      infoKey = "";
      for (const r of reels) r.win = false;
      tell(options.powered ? "内力已满，这一拉转轮变慢！" : "选好目标，拉杆开转");
    },
    close() {
      opt = null;
    },
    setGoal(goal, text) {
      if (!opt || phase !== "idle") return;
      opt.goal = goal;
      opt.goalText = text;
      tell("三轮相加正好 " + goal + "，就走到那里");
    },
    pull: pullLever,
    stop,
    act() {
      if (phase === "idle") pullLever();
      else if (phase === "rolling") stop(reels.findIndex((r) => r.state === "spin"));
      else if (phase === "done") hold = Math.min(hold, 0.25);
    },
    tap(x, y) {
      if (phase === "rolling" && Math.abs(x) < 2.1 && y > -0.9 && y < 1.5) stop(clamp(Math.round(x / 1.34) + 1, 0, 2));
      else if (phase === "rolling" && Math.abs(x) < 1.6 && y <= -0.9 && y > -2.5) stop(clamp(Math.round(x / 1.02) + 1, 0, 2));
      else this.act();
    },
    zoom: () => (reach && phase === "rolling" ? 1 : 0),
    frame(dt, t) {
      clock = t;
      heroAge += dt;
      win = Math.max(0, win - dt);
      jack = Math.max(0, jack - dt);
      pull = Math.max(0, pull - dt * 2);
      if (cut && (cut.age += dt) > cut.secs) cut = null;
      moveReels(dt, t);
      lights(dt, t);
      if (++odd % 2) M.lcdTex.repaint(drawScreen);
      drawInfo();
      if (phase === "done" && result && (hold -= dt) <= 0) leave();
      return win > 0;
    },
    debug: () => ({ phase, reach, symbols: [0, 1, 2].map(shown), next: reels.map((r, i) => symbolAt(i, Math.ceil(r.pos - 0.12))), ready: reels.map((r) => r.v > speed() * 0.95), spin: result?.spin }),
  };
}
