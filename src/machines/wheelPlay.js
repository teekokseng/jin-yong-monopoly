// 江湖转盘: shoot a ball so that it drops into the goal's slot
import * as THREE from "three";
import { DICE_MACHINES } from "../data/diceMachines.ts";
import { settleSpin } from "../engine/machines.ts";
import { tone, tune } from "./sound.js";
import { WY, add, ballGeo, build, chrome, faceArt, glow, paint, word } from "./wheelCabinet.js";
import { GONGS, GR, P, SLOTS, newBall, stepBall, wheelSpeed } from "./wheelPhysics.js";

const TURN = Math.PI * 2;
const PHYSICS_STEPS = 16;
const TRAILS = 60;
const lerp = (a, b, k) => a + (b - a) * k;

export function createWheel(world) {
  const M = build(world.scene);
  world.heap(M.group, [[0, -3.27, 0.3, 1.25, 0.1, 80, 0.9], [-3.1, -4, 0.35, 1.1, 0.9, 120, 1.45], [3.1, -4, 0.35, 1.1, 0.9, 120, 1.45]]);
  const glints = world.glints(M.group, [[-2.3, 2.7], [2.3, 2.5], [-1.4, 4.15], [1.45, 4.1], [0, 4.95], [-1.55, 1.7], [1.5, 1.75], [-1.9, -1.5], [1.9, -1.55], [-2.35, -3.3], [2.35, -3.4], [1.35, -0.65], [-1.4, -0.6], [0, 2.55], [2.8, 1.35]], 0.62);

  const soft = glow("#ffffff");
  const trails = Array.from({ length: TRAILS }, () => {
    const s = new THREE.Sprite(add(soft, "#7fe0ff", { opacity: 0 }));
    s.scale.setScalar(0.26);
    M.stage.add(s);
    return s;
  });
  const ringMap = paint(256, 256, (c) => {
    const q = c.createRadialGradient(128, 128, 84, 128, 128, 126);
    q.addColorStop(0, "#fff0");
    q.addColorStop(0.7, "#ffe9a0");
    q.addColorStop(1, "#fff0");
    c.fillStyle = q;
    c.fillRect(0, 0, 256, 256);
  });
  const waves = Array.from({ length: 6 }, () => {
    const s = new THREE.Sprite(add(ringMap, "#ffd66a", { opacity: 0 }));
    M.stage.add(s);
    return { s, age: 1 };
  });
  const golden = new THREE.MeshStandardMaterial({ color: "#ffc02a", metalness: 1, roughness: 0.08, emissive: "#a04a00", emissiveIntensity: 0.5 });
  const ballMeshes = Array.from({ length: Math.max(1, DICE_MACHINES.power.balls) }, () => {
    const mesh = new THREE.Mesh(ballGeo, chrome);
    mesh.castShadow = true;
    M.stage.add(mesh);
    return mesh;
  });
  // One light patch for each ball, so more balls than the cabinet came with still show
  while (M.hitWedges.length < ballMeshes.length) {
    const extra = M.hitWedges[0].clone();
    extra.material = extra.material.clone();
    M.wheel.add(extra);
    M.hitWedges.push(extra);
  }
  const labels = [];
  const tint = new THREE.Color();

  let opt = null;
  let phase = "idle";
  let say = "";
  let choices = [];
  let clock = 0;
  let angle = 0;
  let turning = 0;
  let balls = [];
  let queue = 0;
  let wait = 0;
  let gongs = 0;
  let shots = 0;
  let double = false;
  let result = null;
  let hold = 0;
  let pull = 0;
  let win = 0;
  let jack = 0;
  let pot = 0;
  let signKey = "";
  let trail = 0;
  let wave = 0;

  const silverTimes = () => (opt.gold ? 2 : 1) * (double ? 2 : 1);
  const tell = (text) => {
    if (text) say = text;
    opt?.onView({ phase, say, live: [], choices, canLeave: phase === "idle" && shots === 0 });
  };

  function label(text, x, y, size) {
    const wide = Math.max(512, [...text].reduce((n, ch) => n + (ch > "\u2e80" ? 122 : 72), 50));
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: paint(wide, 160, (c) => word(c, text, wide / 2, 84, 112, "#ffe03a", "#5a0608", 20)), transparent: true, depthTest: false }));
    s.renderOrder = 20;
    s.position.set(x, y, 0.9);
    M.group.add(s);
    labels.push({ s, age: 0, size, ratio: wide / 160 });
  }

  function dropLabel(i) {
    const { s } = labels[i];
    M.group.remove(s);
    s.material.map.dispose();
    s.material.dispose();
    labels.splice(i, 1);
  }

  function drawPay(silver) {
    M.payTex.repaint((c, W, H) => {
      const q = c.createLinearGradient(0, 0, 0, H);
      q.addColorStop(0, "#140206");
      q.addColorStop(0.5, "#3a0610");
      q.addColorStop(1, "#140206");
      c.fillStyle = q;
      c.fillRect(0, 0, W, H);
      const text = (silver > 0 ? "+" : "") + silver;
      word(c, text, W / 2, H / 2 + 6, text.length > 4 ? 112 : text.length > 3 ? 138 : 165, silver < 0 ? "#ff6a5a" : silver ? "#ffe03a" : "#a8661a", "#5a1a00", 14);
    });
  }

  function drawSign() {
    const key = String(Math.round(pot));
    if (key === signKey) return;
    signKey = key;
    M.signTex.repaint((c, W, H) => {
      c.clearRect(0, 0, W, H);
      c.shadowColor = "#ff2a6a";
      c.shadowBlur = 34;
      word(c, "江湖转盘", W / 2, 116, 168, "#fff0f4", "#ff1f5a", 12);
      c.shadowColor = "#ffae00";
      c.shadowBlur = 26;
      word(c, "彩池 " + key.padStart(5, "0"), W / 2, 306, 150, "#ffe45a", "#b84a00", 10);
      c.shadowBlur = 0;
    });
  }

  function roll(reel, symbol) {
    const count = M.symbols.length;
    let to = M.symbols.indexOf(symbol);
    while (to < reel.pos + 5) to += count;
    reel.goal = to;
    reel.spin = 0;
  }

  function showGoal() {
    M.faceTex.repaint((c, size) => faceArt(c, size, String(opt.goal)));
    const at = SLOTS.flatMap((slot, i) => (slot === String(opt.goal) ? [i] : []));
    M.goalWedges.forEach((wedge, k) => {
      wedge.visible = at[k] !== undefined;
      wedge.rotation.z = -(at[k] ?? 0) * P;
    });
    roll(M.reels[0], String(opt.goal));
  }

  function ringGong(j) {
    const gong = M.gongs[j];
    if (gong.k > 0.75) return;
    gong.k = 1;
    const x = Math.cos(GONGS[j]) * GR;
    const y = -Math.sin(GONGS[j]) * GR;
    const ring = waves[wave++ % waves.length];
    ring.age = 0;
    ring.s.position.set(x, y, 0.3);
    tone(520, 0.7, 0.1, 0, "triangle");
    tone(1042, 0.5, 0.05, 0, "triangle");
    if (gongs >= DICE_MACHINES.prizes.gongMax) return;
    gongs += 1;
    const each = DICE_MACHINES.prizes.gong * silverTimes();
    if (each > 0) label("+" + each, x * 1.09, y * 1.09 + WY + 0.22, 0.4);
    drawPay(gongs * each);
  }

  function shoot() {
    if (phase !== "idle") return;
    const many = opt.powered && shots === 0;
    phase = "rolling";
    shots += 1;
    balls = [];
    queue = many ? ballMeshes.length : 1;
    wait = many ? 0.5 : 0.12;
    pull = 1;
    M.reels[1].spin = 1;
    if (many) {
      label("侠气爆发 " + ballMeshes.length + "珠齐发", 0, WY + 0.1, 0.62);
      tune([330, 495, 660], 0.12);
    }
    tone(150, 0.25, 0.12);
    tell(many ? "群珠齐发，选最好的一颗！" : "看珠子落在哪一格…");
  }

  function settled() {
    balls.forEach((ball, i) => {
      M.hitWedges[i].rotation.z = -ball.slot * P;
      M.hitWedges[i].material.opacity = 0.55;
    });
    const kinds = [...new Set(balls.map((ball) => SLOTS[ball.slot]))];
    if (kinds.length < 2) return take(kinds[0]);
    phase = "choose";
    choices = kinds;
    tell("选一颗珠子");
  }

  function again(symbol) {
    if (symbol === "×2") double = true;
    phase = "idle";
    label(symbol === "×2" ? "赏银 ×2" : "再来一次", 0, WY + 0.2, 0.9);
    tune([784, 988, 1175], 0.09);
    tell(symbol === "×2" ? "下一珠赏银翻倍，再拉一次！" : "再来一珠！");
  }

  function take(symbol) {
    choices = [];
    roll(M.reels[1], symbol);
    balls.forEach((ball, i) => {
      if (SLOTS[ball.slot] !== symbol) M.hitWedges[i].material.opacity = 0;
    });
    if (symbol === "再" || symbol === "×2") return again(symbol);
    const spin = { machine: "wheel", goal: opt.goal, symbols: [symbol], gongs, gold: opt.gold, double };
    const paid = settleSpin(spin, opt.pot);
    result = spin;
    phase = "done";
    hold = 1.4;
    drawPay(paid.silver);
    if (paid.jackpot) {
      win = jack = 4.6;
      hold = 4.4;
      pot = DICE_MACHINES.jackpot.afterWin;
      world.burst(110, -2.9, 2.2);
      world.rain(3);
      label("大奖 +" + paid.silver, 0, WY + 0.2, 1.1);
      tune([523, 659, 784, 1047, 784, 1047, 1319, 1568], 0.12, 0.06);
      say = `大奖！走 ${paid.steps} 步，独得 ${paid.silver} 两`;
    } else if (symbol === "金" || paid.hit) {
      win = 2.4;
      hold = 1.9;
      world.burst(paid.hit ? 50 : 70, -2.9, 2.2);
      label(paid.hit ? "神准！" : "+" + paid.silver, 0, WY + 0.2, 1.1);
      tune([659, 784, 1047, 1319], 0.09);
      say = (paid.hit ? "神准！" : "落在金格！") + `走 ${paid.steps} 步，得 ${paid.silver} 两`;
    } else if (symbol === "滑") {
      tone(160, 0.6, 0.08, 0, "sawtooth");
      tone(110, 0.7, 0.07, 0.15, "sawtooth");
      say = paid.silver < 0 ? `脚下一滑，走 1 步，掉 ${-paid.silver} 两` : "脚下一滑，走 1 步";
    } else {
      tone(262, 0.18, 0.05);
      say = symbol === "停" ? "脚软了，只走 1 步" : `落在 ${symbol}，走 ${paid.steps} 步` + (paid.silver ? `，得 ${paid.silver} 两` : "");
    }
    tell();
  }

  function physics(dt) {
    const step = dt / PHYSICS_STEPS;
    for (let k = 0; k < PHYSICS_STEPS; k++) {
      clock += step;
      turning = wheelSpeed(clock, DICE_MACHINES.wheel.speed);
      angle += turning * step;
      if (phase === "rolling" && queue) {
        wait -= step;
        if (wait <= 0) {
          balls.push(newBall());
          queue -= 1;
          wait = 0.34;
        }
      }
      for (const ball of balls) {
        if (ball.slot < 0) stepBall(ball, step, angle, turning, opt?.gold ?? false, ringGong, () => tone(1500 + Math.random() * 400, 0.05, 0.035));
        else {
          const a = ball.slot * P + angle;
          ball.x = Math.cos(a) * 0.86;
          ball.y = Math.sin(a) * 0.86;
        }
      }
      if (phase === "rolling" && !queue && balls.every((ball) => ball.slot >= 0)) settled();
    }
  }

  function moveBalls(dt) {
    ballMeshes.forEach((mesh, i) => {
      const resting = i === 0 && balls.length === 0 ? { x: 0, y: 1.4 } : null;
      const ball = balls[i] ?? resting;
      mesh.visible = !!ball;
      if (!ball) return;
      mesh.material = opt?.gold ? golden : chrome;
      mesh.position.set(ball.x, -ball.y, Math.hypot(ball.x, ball.y) < 1 ? 0.16 : 0.2);
      if (ball.slot !== -1) return;
      const s = trails[trail++ % TRAILS];
      s.position.copy(mesh.position);
      s.material.opacity = 0.42;
      s.material.color.set(opt?.gold ? "#ffb52a" : "#6ad8ff");
    });
    for (const s of trails) s.material.opacity = Math.max(0, s.material.opacity - dt * 1.5);
  }

  function lights(dt, t) {
    M.wheel.rotation.z = -angle;
    M.hub.rotation.z = angle * 0.35;
    M.arm.rotation.x = Math.sin(Math.min(1, pull) * Math.PI) * 1.25;
    M.neons.forEach((tube, i) => tube.tick(t * (win ? 2.4 : 1), 1 + (win ? 0.35 : 0) + 0.08 * Math.sin(t * 1.6 + i)));
    for (let i = 0; i < 40; i++) {
      const q = win ? 0.5 + 0.5 * Math.sin((i * TURN) / 5 - t * 5) : (0.5 + 0.5 * Math.sin((i * TURN) / 8 - t * 2.6)) ** 4;
      tint.setHSL(jack ? (i / 40 + t * 0.12) % 1 : 0.11 + 0.02 * q, 1, 0.55).multiplyScalar(0.25 + q * 2.2);
      M.bulbs.setColorAt(i, tint);
    }
    M.bulbs.instanceColor.needsUpdate = true;
    for (const wedge of M.goalWedges) wedge.material.opacity = phase === "done" ? 0.12 : 0.22 + 0.2 * Math.sin(t * 3);
    for (const gong of M.gongs) {
      gong.k = Math.max(0, gong.k - dt * 2.2);
      gong.mt.emissiveIntensity = gong.k * 2.2;
      gong.halo.material.opacity = gong.k * 0.9;
      gong.g.scale.setScalar(1 + gong.k * 0.22);
    }
    for (const ring of waves) {
      ring.age = Math.min(1, ring.age + dt * 1.9);
      ring.s.scale.setScalar(0.3 + ring.age * 1.1);
      ring.s.material.opacity = (1 - ring.age) * 0.8;
    }
    const share = (opt?.charge ?? 0) / DICE_MACHINES.power.full;
    M.lamps.forEach((lamp, i) => {
      lamp.k = lerp(lamp.k, share * 4 > i ? 1 : 0, 0.1);
      lamp.mt.emissiveIntensity = lamp.k * (1.5 + 0.35 * Math.sin(t * 3 + i));
      lamp.mt.color.set("#40070c").lerp(tint.set("#ff9a1a"), lamp.k);
    });
    M.crown.rotation.y = Math.sin(t * 0.9) * 0.55 + (jack ? t * 3 : 0);
    M.heroes.forEach((hero, i) => {
      hero.position.y += (2.93 + hero.scale.y / 2 + Math.abs(Math.sin(t * (win ? 6 : 1.5) + i)) * (win ? 0.16 : 0.025) - hero.position.y) * 0.3;
      hero.rotation.z = Math.sin(t * (win ? 6 : 1.1) + i * 2) * (win ? 0.05 : 0.015);
    });
  }

  function moveReels(dt) {
    const count = M.symbols.length;
    for (const reel of M.reels) {
      if (reel.spin) reel.pos += dt * 17;
      else reel.pos = Math.abs(reel.goal - reel.pos) < 0.004 ? reel.goal : lerp(reel.pos, reel.goal, 1 - 0.004 ** dt);
      reel.t.offset.y = ((reel.pos + 0.5) / count - 0.575 / count) % 1;
    }
  }

  function moveLabels(dt) {
    for (let i = labels.length - 1; i >= 0; i--) {
      const one = labels[i];
      const big = one.size > 0.5;
      one.age += dt / (big ? 1.9 : 0.9);
      const enter = Math.min(1, one.age * 7);
      const size = one.size * (1 + 0.35 * Math.sin(enter * Math.PI)) * Math.min(1, enter * 1.2);
      one.s.scale.set(size * one.ratio, size, 1);
      one.s.position.y += dt * (big ? 0.12 : 0.5);
      one.s.material.opacity = Math.min(1, (1 - one.age) * 4);
      if (one.age >= 1) dropLabel(i);
    }
  }

  return {
    group: M.group,
    glints,
    size: { top: 5.15, bottom: -4.15, width: 6.5, floor: -4.12 },
    open(options) {
      opt = options;
      phase = "idle";
      balls = [];
      choices = [];
      queue = gongs = shots = win = jack = pull = 0;
      double = false;
      result = null;
      pot = options.pot;
      signKey = "";
      while (labels.length) dropLabel(0);
      for (const wedge of M.hitWedges) wedge.material.opacity = 0;
      drawPay(0);
      showGoal();
      tell(options.powered ? "侠气已满，这一杆群珠齐发！" : "亮黄格快转到底部时，拉杆！");
    },
    close() {
      opt = null;
      balls = [];
    },
    setGoal(goal, text) {
      if (!opt || phase !== "idle") return;
      opt.goal = goal;
      opt.goalText = text;
      showGoal();
      tell("目标 " + goal + "：亮黄格快到底部时拉杆");
    },
    setGold(on) {
      if (opt && phase === "idle") opt.gold = on;
    },
    pull: shoot,
    choose(symbol) {
      if (phase === "choose" && choices.includes(symbol)) take(symbol);
    },
    act() {
      if (phase === "idle") shoot();
      else if (phase === "done") hold = Math.min(hold, 0.25);
    },
    tap() {
      this.act();
    },
    zoom: () => (phase === "rolling" || phase === "choose" ? 1 : 0),
    frame(dt, t) {
      win = Math.max(0, win - dt);
      jack = Math.max(0, jack - dt);
      pull = Math.max(0, pull - dt * 1.6);
      physics(dt);
      moveBalls(dt);
      lights(dt, t);
      moveReels(dt);
      moveLabels(dt);
      drawSign();
      if (phase === "done" && result && (hold -= dt) <= 0) {
        const spin = result;
        result = null;
        opt.onDone(spin);
      }
      return win > 0;
    },
    debug: () => ({ phase, angle, turning, slots: balls.map((ball) => SLOTS[ball.slot]), gongs, spin: result }),
  };
}
