import * as THREE from "three";
import { Pile, dice, place, sweptRoof, tint } from "./kit.ts";

export const SEAT_COLOR = ["#E8453C", "#2E86DE", "#27AE60", "#F4B400"] as const;
const PLASTER = "#F6E7C8";
const RED = "#B5382B";
const WOOD = "#7A4A2A";
const DARK = "#3B2417";
const STONE = "#CFC6B4";
const GOLD = "#F2BE3E";

// Round paper lantern with a tassel
function lantern(pile: Pile, x: number, y: number, z: number, color = "#E8412F", r = 5): void {
  pile.ball(r, x, y, z, color, 0.9);
  pile.post(r * 0.45, 2, x, y + r * 0.75, z, GOLD);
  pile.box(1.2, 6, 1.2, x, y - r - 5, z, GOLD);
}

// One storey: plaster walls, red columns, lattice windows and a front door
function storey(pile: Pile, w: number, d: number, h: number, y: number, door: boolean, wall = PLASTER, frame = RED): void {
  pile.box(w, h, d, 0, y, 0, wall);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) pile.post(2.8, h, (sx * w) / 2, y, (sz * d) / 2, frame);
  pile.box(w + 2, 3.5, d + 2, 0, y + h - 3.5, 0, frame);
  const windowAt = (x: number, z: number, turn: number, size: number) => {
    const m = place(x, y + h * 0.5, z, turn);
    pile.add(new THREE.BoxGeometry(size, h * 0.42, 1.6), DARK, m.clone());
    pile.add(new THREE.BoxGeometry(size - 3, h * 0.42 - 3, 2.2), "#FFD88A", m.clone(), 0.95);
    pile.add(new THREE.BoxGeometry(1.4, h * 0.42, 2.8), frame, m.clone());
    pile.add(new THREE.BoxGeometry(size, 1.4, 2.8), frame, m.clone());
  };
  const step = w * 0.31;
  windowAt(-step, d / 2, 0, w * 0.2);
  windowAt(step, d / 2, 0, w * 0.2);
  windowAt(-step, -d / 2, Math.PI, w * 0.2);
  windowAt(step, -d / 2, Math.PI, w * 0.2);
  windowAt(0, -d / 2, Math.PI, w * 0.2);
  windowAt(w / 2, 0, Math.PI / 2, d * 0.36);
  windowAt(-w / 2, 0, -Math.PI / 2, d * 0.36);
  if (door) {
    pile.box(w * 0.27, h * 0.74, 3, 0, y, d / 2, DARK);
    pile.box(w * 0.115, h * 0.68, 4, -w * 0.063, y, d / 2, "#96502B");
    pile.box(w * 0.115, h * 0.68, 4, w * 0.063, y, d / 2, "#96502B");
  } else windowAt(0, d / 2, 0, w * 0.2);
}

// Stone footing with front steps
function footing(pile: Pile, w: number, d: number, h: number): void {
  pile.box(w, h, d, 0, 0, 0, STONE);
  pile.box(w * 0.34, h * 0.55, 8, 0, 0, d / 2 + 4, tint(STONE, -0.05));
}

// Tall owner banner beside the front door
function banner(pile: Pile, x: number, z: number, h: number, color: string): void {
  pile.post(1.9, h, x, 0, z, DARK, 6);
  pile.ball(3.2, x, h + 2, z, GOLD);
  pile.box(19, h * 0.44, 1.8, x + 10.5, h * 0.52, z, color, 0, 0.94);
  pile.box(19, 3, 2.4, x + 10.5, h * 0.52, z, GOLD);
  pile.box(8, h * 0.17, 2.6, x + 10.5, h * 0.66, z, "#FFF6DC");
}

// Building on an owned plot, from thatched hut to pagoda, in the owner's colour
export function plotBuilding(owner: number, level: number): Pile {
  const pile = new Pile();
  const color = SEAT_COLOR[owner] ?? SEAT_COLOR[0];
  if (level <= 1) {
    footing(pile, 66, 54, 4);
    storey(pile, 48, 38, 26, 4, true, "#E9CF9E", WOOD);
    sweptRoof(pile, { w: 72, d: 62, h: 30, ridge: 26, lift: 2, y: 28, color: tint(color, 0.13), trim: color, plain: true });
    pile.box(74, 4, 6, 0, 26, 31, color);
    pile.post(6, 9, 26, 4, 30, "#8A5A34", 10, 7);
    banner(pile, -40, 34, 62, color);
    return pile;
  }
  if (level === 2) {
    footing(pile, 82, 66, 6);
    storey(pile, 62, 48, 32, 6, true);
    sweptRoof(pile, { w: 90, d: 76, h: 32, ridge: 36, lift: 9, y: 36, color });
    lantern(pile, -19, 30, 33);
    lantern(pile, 19, 30, 33);
    banner(pile, -43, 38, 74, color);
    return pile;
  }
  if (level === 3) {
    footing(pile, 92, 80, 8);
    storey(pile, 72, 60, 32, 8, true);
    sweptRoof(pile, { w: 98, d: 86, h: 16, ridge: 60, lift: 9, y: 38, color });
    storey(pile, 56, 46, 28, 50, false);
    for (const z of [-27, 27]) pile.box(64, 6, 2.5, 0, 50, z, RED);
    for (const x of [-32, 32]) pile.box(2.5, 6, 54, x, 50, 0, RED);
    sweptRoof(pile, { w: 82, d: 70, h: 32, ridge: 32, lift: 11, y: 77, color });
    pile.box(30, 11, 3, 0, 41, 45, DARK);
    pile.box(26, 7, 4, 0, 43, 45, GOLD);
    for (const x of [-33, 33]) {
      lantern(pile, x, 32, 42);
      lantern(pile, x * 0.8, 70, 34);
    }
    banner(pile, -47, 44, 92, color);
    return pile;
  }
  // 宝塔庄园: walled court with a five-roof pagoda
  footing(pile, 98, 98, 9);
  for (const x of [-46, 46]) pile.box(5, 13, 92, x, 9, 0, PLASTER);
  pile.box(92, 13, 5, 0, 9, -46, PLASTER);
  let y = 9;
  [58, 50, 43, 36, 29].forEach((w, i) => {
    const h = 21 - i * 2;
    storey(pile, w, w, h, y, i === 0);
    sweptRoof(pile, { w: w + 28 - i * 2, d: w + 28 - i * 2, h: i === 4 ? 30 : 12, ridge: i === 4 ? 0 : w * 0.78, lift: 8, y: y + h - 1, color, trim: GOLD });
    y += h + 7;
  });
  pile.post(2.4, 26, 0, y + 14, 0, GOLD);
  for (let i = 0; i < 3; i++) pile.ball(6 - i * 1.4, 0, y + 20 + i * 8, 0, GOLD);
  for (const x of [-34, 34]) lantern(pile, x, 34, 40, "#E8412F", 6);
  banner(pile, -48, 48, 104, color);
  return pile;
}

// Small townsperson: 0 scholar, 1 porter with baskets, 2 aunt with parasol, 3 child with kite, 4 soldier
export function townFolk(kind: number): Pile {
  const pile = new Pile();
  const robe = ["#6C86A8", "#A87B4A", "#C26A86", "#E0A33A", "#8E3B32"][kind]!;
  const k = kind === 3 ? 0.74 : 1;
  pile.post(8.5 * k, 19 * k, 0, 0, 0, robe, 10, 4.6 * k);
  pile.ball(6.2 * k, 0, 24 * k, 0, "#F6D3AE");
  pile.ball(6.5 * k, 0, 26 * k, -1.6, "#2B211D", 0.9);
  if (kind === 0) pile.box(8, 6, 8, 0, 30, -1, "#33415A");
  if (kind === 1) {
    pile.post(12, 6, 0, 28, 0, "#DDBB77", 10, 1);
    pile.box(46, 1.8, 1.8, 0, 20, 0, "#7A4A2A");
    for (const x of [-21, 21]) {
      pile.box(0.9, 10, 0.9, x, 10, 0, "#7A4A2A");
      pile.post(6, 7, x, 4, 0, "#C99A54", 9, 7);
    }
  }
  if (kind === 2) {
    pile.box(1.4, 34, 1.4, 7, 10, 2, "#7A4A2A");
    pile.post(17, 8, 7, 42, 2, "#F08C9C", 12, 1);
  }
  if (kind === 3) {
    pile.box(0.8, 44, 0.8, 6, 14, -4, "#FFF6DF");
    pile.box(17, 17, 1.6, 6, 58, -4, "#E8453C", 0.4);
    pile.box(7, 7, 2.4, 6, 63, -4, "#FFE066", 0.4);
  }
  if (kind === 4) {
    pile.post(7.4, 7, 0, 28, 0, "#59636E", 10, 2);
    pile.box(1.6, 50, 1.6, 9, 0, 3, "#7A4A2A");
    pile.post(2.6, 9, 9, 50, 3, "#D9DEE2", 6, 0.3);
  }
  return pile;
}

// Bare plot waiting for a buyer: tilled earth, corner posts and a signboard
export function plotForSale(color: string): Pile {
  const pile = new Pile();
  const rnd = dice(11);
  for (const [x, z] of [[-42, -42], [42, -42], [-42, 42], [42, 42]] as const) {
    pile.post(2.6, 15, x, 0, z, WOOD, 6);
    pile.ball(3.4, x, 16, z, color);
  }
  for (const z of [-42]) for (const y of [5, 10]) pile.box(84, 1.8, 1.8, 0, y, z, "#A9774A");
  for (const x of [-42, 42]) for (const y of [5, 10]) pile.box(1.8, 1.8, 84, x, y, 0, "#A9774A");
  for (const x of [-15, 15]) pile.box(3.4, 40, 3.4, x, 0, 4, WOOD);
  pile.box(46, 24, 3.6, 0, 17, 4, color);
  pile.box(40, 18, 4.6, 0, 20, 4, "#FFF3D2", 0, 0.97);
  pile.box(52, 4, 9, 0, 41, 4, WOOD);
  for (let i = 0; i < 7; i++) pile.ball(3 + rnd() * 3, -34 + rnd() * 68, 1, -30 + rnd() * 22, "#6FA24B", 0.7);
  return pile;
}

// Paved pad under a plot, edged in the owner's or street's colour
export function plotPad(color: string, owned: boolean, size: number): Pile {
  const pile = new Pile();
  pile.box(size, 3.4, size, 0, 0, 0, color, 0, 0.95);
  pile.box(size - 11, 4.4, size - 11, 0, 0, 0, owned ? "#E9DCC0" : "#CDA873", 0, 0.98);
  if (owned) return pile;
  for (let i = -3; i <= 3; i++) pile.box(size - 20, 5, 4, 0, 0, i * 11, "#BC9560", 0, 0.98);
  return pile;
}

// ------------------------------------------------------------------ places with a rule attached

// 百宝阁: striped awning over a counter stacked with wares
export function shopHouse(): Pile {
  const pile = new Pile();
  footing(pile, 94, 80, 6);
  storey(pile, 70, 48, 38, 6, true, "#F3E3FF", "#7B3FA0");
  sweptRoof(pile, { w: 98, d: 76, h: 34, ridge: 42, lift: 12, y: 42, color: "#8E4CB8", trim: GOLD });
  for (let i = 0; i < 8; i++) {
    const slat = new THREE.BoxGeometry(11, 2, 28);
    pile.add(slat, i % 2 ? "#FFF6DC" : "#E8522F", place(-38.5 + i * 11, 34, 38).multiply(new THREE.Matrix4().makeRotationX(0.42)));
  }
  for (const x of [-42, 42]) pile.post(2, 28, x, 6, 50, WOOD);
  pile.box(74, 13, 14, 0, 6, 46, "#96502B");
  const wares = ["#F2BE3E", "#4FB3A2", "#E8453C", "#6C8CE0", "#F08AB0", "#F2BE3E", "#7CC36A"];
  wares.forEach((color, i) => (i % 2 ? pile.post(4, 9, -30 + i * 10, 19, 46, color, 8, 2.6) : pile.ball(4.6, -30 + i * 10, 23, 46, color)));
  pile.box(40, 15, 4, 0, 58, 36, DARK);
  pile.box(35, 10, 5, 0, 60.5, 36, GOLD);
  return pile;
}

// 钱庄: vermilion hall under a gold roof with a giant ingot out front
export function bankHouse(): Pile {
  const pile = new Pile();
  footing(pile, 98, 90, 10);
  storey(pile, 74, 56, 40, 10, true, "#C9402F", "#7A1F16");
  sweptRoof(pile, { w: 104, d: 88, h: 18, ridge: 70, lift: 11, y: 47, color: "#4A5568", trim: GOLD });
  storey(pile, 50, 36, 20, 60, false, "#C9402F", "#7A1F16");
  sweptRoof(pile, { w: 78, d: 62, h: 28, ridge: 34, lift: 11, y: 79, color: "#4A5568", trim: GOLD });
  ingot(pile, -34, 12, 46, 0.72);
  ingot(pile, 34, 12, 46, 0.72);
  return pile;
}

// Boat-shaped gold ingot
export function ingot(pile: Pile, x: number, y: number, z: number, k: number): void {
  pile.add(new THREE.CylinderGeometry(15 * k, 9 * k, 11 * k, 12), GOLD, place(x, y + 5 * k, z).multiply(new THREE.Matrix4().makeScale(1.35, 1, 0.8)));
  pile.ball(9 * k, x, y + 12 * k, z, "#FFD75E", 0.85);
  for (const s of [-1, 1]) pile.ball(6 * k, x + s * 17 * k, y + 12 * k, z, GOLD, 0.9);
}

// 擂台: raised red stage with drums and corner flags
export function arenaStage(): Pile {
  const pile = new Pile();
  pile.box(98, 17, 98, 0, 0, 0, "#9C3A2A");
  pile.box(102, 3.5, 102, 0, 16, 0, GOLD);
  pile.box(88, 4, 88, 0, 17, 0, "#E9C48C", 0, 1);
  pile.add(new THREE.CylinderGeometry(27, 27, 1.2, 28), "#C9402F", place(0, 21.8, 0), 1);
  pile.add(new THREE.CylinderGeometry(21, 21, 1.6, 28), "#F6E2B8", place(0, 22, 0), 1);
  for (const [i, [x, z]] of ([[-45, -45], [45, -45], [-45, 45], [45, 45]] as const).entries()) {
    pile.post(2.6, 62, x, 17, z, RED);
    pile.box(15, 24, 1.8, x + 8, 50, z, ["#2E86DE", "#F4B400", "#27AE60", "#E8453C"][i]!);
  }
  for (const z of [-45]) for (const y of [31, 42]) pile.box(88, 2.4, 2.4, 0, y, z, GOLD);
  for (const x of [-26, 26]) {
    pile.box(18, 15, 6, x, 20, -34, WOOD);
    pile.add(new THREE.CylinderGeometry(13, 13, 15, 16), "#D8382B", new THREE.Matrix4().makeTranslation(x, 43, -34).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)));
    pile.add(new THREE.CylinderGeometry(11, 11, 16.5, 16), "#FFF0D0", new THREE.Matrix4().makeTranslation(x, 43, -34).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)));
  }
  pile.box(26, 8, 14, 0, 0, 55, STONE);
  return pile;
}

// 仙人坛 and temples: open pavilion over an incense burner
export function shrinePavilion(color = "#2FA79A"): Pile {
  const pile = new Pile();
  pile.add(new THREE.CylinderGeometry(48, 52, 9, 8), STONE, place(0, 4.5, 0));
  pile.add(new THREE.CylinderGeometry(40, 44, 7, 8), tint(STONE, 0.05), place(0, 12, 0));
  for (const [x, z] of [[-25, -25], [25, -25], [-25, 25], [25, 25]] as const) pile.post(3.4, 46, x, 15, z, RED);
  pile.box(58, 4, 58, 0, 57, 0, "#7A1F16");
  sweptRoof(pile, { w: 86, d: 86, h: 38, ridge: 0, lift: 15, y: 60, color, trim: GOLD });
  pile.ball(6, 0, 101, 0, GOLD);
  pile.post(12, 14, 0, 15, 0, "#8A6B2E", 10, 15);
  pile.post(15.5, 3, 0, 29, 0, GOLD, 10);
  for (const x of [-5, 0, 5]) pile.box(1.4, 14, 1.4, x, 31, 0, "#E8522F");
  for (const [x, z] of [[-27, 27], [27, 27]] as const) lantern(pile, x, 49, z);
  return pile;
}

// Danger spot: broken cart, thorns and a skull banner
export function trapDen(): Pile {
  const pile = new Pile();
  const rnd = dice(5);
  pile.add(new THREE.CylinderGeometry(44, 49, 5, 9), "#5F5566", place(0, 2.5, 0));
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const h = 26 + rnd() * 34;
    const lean = place(Math.cos(a) * 34, h / 2, Math.sin(a) * 34, a).multiply(new THREE.Matrix4().makeRotationZ(-0.24));
    pile.add(new THREE.ConeGeometry(9 + rnd() * 5, h, 5), i % 2 ? "#6E6378" : "#574D62", lean);
  }
  pile.add(new THREE.CylinderGeometry(22, 22, 1.6, 16), "#231A2B", place(0, 5.6, 0), 1);
  pile.add(new THREE.CylinderGeometry(13, 13, 2, 16), "#7B3FA0", place(0, 5.8, 0), 1);
  pile.post(2.2, 74, 0, 4, -26, DARK, 6);
  pile.box(28, 30, 2, 0, 44, -26, "#2A2030");
  pile.ball(8, 0, 61, -24, "#F2EAD8", 0.95);
  pile.box(8, 5, 5, 0, 49, -24, "#F2EAD8");
  for (const x of [-3, 3]) pile.ball(2, x, 61, -16.6, "#2A2030");
  return pile;
}

// Memorial archway with three roofs
export function archway(roof: string, posts: string, width = 104): Pile {
  const pile = new Pile();
  const half = width / 2;
  for (const x of [-half, -half * 0.42, half * 0.42, half]) {
    pile.box(13, 9, 17, x, 0, 0, STONE);
    pile.post(4.2, 60, x, 7, 0, posts);
  }
  pile.box(width + 10, 7, 8, 0, 50, 0, tint(posts, -0.06));
  pile.box(width * 0.42, 15, 6, 0, 58, 0, "#214F78");
  pile.box(width * 0.34, 10, 8, 0, 60.5, 0, GOLD);
  sweptRoof(pile, { w: width * 0.56, d: 32, h: 17, ridge: width * 0.32, lift: 9, y: 76, color: roof, trim: GOLD });
  for (const s of [-1, 1]) sweptRoof(pile, { w: width * 0.38, d: 26, h: 13, ridge: width * 0.17, lift: 7, x: s * half * 0.72, y: 60, color: roof, trim: GOLD });
  return pile;
}

// 襄阳大牢: grey blockhouse behind bars
export function jailHouse(): Pile {
  const pile = new Pile();
  footing(pile, 96, 84, 5);
  pile.box(78, 44, 62, 0, 5, 0, "#8F9298");
  for (let i = 0; i < 14; i++) pile.box(12, 5, 1.6, -30 + (i % 5) * 15, 10 + Math.floor(i / 5) * 12, 31, "#7A7D84");
  sweptRoof(pile, { w: 98, d: 82, h: 28, ridge: 48, lift: 6, y: 48, color: "#4C5564" });
  pile.box(34, 30, 3, 0, 8, 31.5, "#1D1A1E");
  for (let i = -3; i <= 3; i++) pile.post(1.6, 30, i * 5, 8, 34, "#C7CBD2", 6);
  for (const x of [-29, 29]) pile.box(3, 40, 3, x, 5, 40, DARK);
  return pile;
}

// Bell tower on its brick keep, the tallest thing in the middle of town
export function bellTower(): Pile {
  const pile = new Pile();
  pile.box(196, 60, 196, 0, 0, 0, "#A9ADB0");
  for (let row = 0; row < 4; row++) for (const s of [-1, 1]) {
    pile.box(192, 1.6, 1.4, 0, 12 + row * 12, s * 98.4, "#8D9196");
    pile.box(1.4, 1.6, 192, s * 98.4, 12 + row * 12, 0, "#8D9196");
  }
  for (let turn = 0; turn < 4; turn++) {
    const m = place(0, 0, 0, (turn * Math.PI) / 2);
    const gate = new Pile();
    gate.box(48, 32, 3, 0, 0, 98, "#2A211D");
    gate.add(new THREE.CylinderGeometry(24, 24, 3, 18, 1, false, -Math.PI / 2, Math.PI), "#2A211D", place(0, 32, 98).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2)));
    for (let i = -6; i <= 6; i++) gate.box(9, 9, 7, i * 15.6, 60, 94, "#B9BDBF");
    pile.merge(gate, m);
  }
  let y = 60;
  ([[124, 40], [96, 34]] as const).forEach(([w, h], i) => {
    storey(pile, w, w, h, y, i === 0);
    for (let k = -2; k <= 2; k++) for (const s of [-1, 1]) {
      pile.post(3.4, h, k * (w / 4.6), y, s * (w / 2 + 9), RED);
      pile.post(3.4, h, s * (w / 2 + 9), y, k * (w / 4.6), RED);
    }
    sweptRoof(pile, { w: w + 52, d: w + 52, h: i ? 54 : 16, ridge: i ? 0 : w * 0.86, lift: 17, y: y + h - 2, color: "#46566B", trim: GOLD });
    y += h + 14;
  });
  pile.post(5, 30, 0, y + 34, 0, GOLD);
  pile.ball(10, 0, y + 50, 0, GOLD);
  return pile;
}

// Grand temple pagoda for the west quarter
export function templePagoda(): Pile {
  const pile = new Pile();
  pile.add(new THREE.CylinderGeometry(92, 98, 12, 8), STONE, place(0, 6, 0));
  let y = 12;
  for (let i = 0; i < 6; i++) {
    const w = 96 - i * 11;
    const h = 30 - i * 1.5;
    storey(pile, w, w, h, y, i === 0, "#EFDDB4");
    sweptRoof(pile, { w: w + 38, d: w + 38, h: i === 5 ? 38 : 13, ridge: i === 5 ? 0 : w * 0.82, lift: 13, y: y + h - 1, color: "#46566B", trim: "#C9402F" });
    y += h + 10;
  }
  pile.post(4, 46, 0, y + 20, 0, GOLD);
  for (let i = 0; i < 5; i++) pile.ball(9 - i * 1.5, 0, y + 30 + i * 9, 0, GOLD, 0.7);
  return pile;
}

// Gatehouse on the south wall
export function cityGate(): Pile {
  const pile = new Pile();
  pile.box(270, 66, 60, 0, 0, 0, "#9FA3A3");
  for (const s of [-1, 1]) for (let row = 0; row < 5; row++) pile.box(268, 1.6, 1.4, 0, 10 + row * 11, s * 30.6, "#868B8D");
  for (const s of [-1, 1]) {
    pile.box(58, 38, 3, 0, 0, s * 30.5, "#241A15");
    pile.add(new THREE.CylinderGeometry(29, 29, 3, 20, 1, false, -Math.PI / 2, Math.PI), "#241A15", place(0, 38, s * 30.5).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2)));
    for (let i = -8; i <= 8; i++) pile.box(9, 10, 7, i * 16, 66, s * 27, "#B4B8B7");
  }
  const hall = new Pile();
  storey(hall, 164, 44, 36, 66, false);
  sweptRoof(hall, { w: 204, d: 82, h: 14, ridge: 150, lift: 13, y: 100, color: "#46566B", trim: GOLD });
  storey(hall, 130, 32, 24, 112, false);
  sweptRoof(hall, { w: 176, d: 72, h: 36, ridge: 96, lift: 15, y: 134, color: "#46566B", trim: GOLD });
  hall.box(74, 22, 4, 0, 108, 26, "#7A1F16");
  hall.box(66, 15, 5, 0, 111.5, 26, GOLD);
  pile.merge(hall, new THREE.Matrix4());
  return pile;
}

// Small open pavilion for gardens
export function gardenPavilion(color: string): Pile {
  const pile = new Pile();
  pile.add(new THREE.CylinderGeometry(33, 36, 7, 6), STONE, place(0, 3.5, 0));
  for (let i = 0; i < 6; i++) pile.post(2.4, 36, Math.cos((i / 6) * Math.PI * 2) * 25, 7, Math.sin((i / 6) * Math.PI * 2) * 25, RED);
  sweptRoof(pile, { w: 74, d: 74, h: 32, ridge: 0, lift: 13, y: 42, color, trim: GOLD });
  pile.ball(5, 0, 77, 0, GOLD);
  return pile;
}

// Market stall with a cloth top and crates of goods
export function marketStall(color: string): Pile {
  const pile = new Pile();
  for (const x of [-16, 16]) for (const z of [-11, 11]) pile.post(1.4, 27, x, 0, z, WOOD, 6);
  for (let i = 0; i < 4; i++) pile.box(10, 2.4, 32, -15 + i * 10, 27, 0, i % 2 ? "#FFF3D2" : color);
  pile.box(32, 11, 15, 0, 0, 2, "#A9774A");
  ["#E8453C", "#F2BE3E", "#7CC36A", "#F08A3C"].forEach((c, i) => pile.ball(3.6, -11 + i * 7.4, 13, 2, c, 0.8));
  return pile;
}

// Wooden river boat with a matted cover
export function riverBoat(): Pile {
  const pile = new Pile();
  const hull = new THREE.CylinderGeometry(15, 9, 12, 12);
  pile.add(hull, "#8A5230", place(0, 5, 0).multiply(new THREE.Matrix4().makeScale(1, 1, 2.9)));
  pile.add(new THREE.CylinderGeometry(12, 12, 1.6, 12), "#C98F56", place(0, 11, 0).multiply(new THREE.Matrix4().makeScale(1, 1, 2.8)));
  pile.add(new THREE.CylinderGeometry(12, 12, 34, 12, 1, false, 0, Math.PI), "#D7B56A", new THREE.Matrix4().makeTranslation(0, 11, 0).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)));
  pile.post(1.4, 40, 0, 10, -26, WOOD, 6);
  pile.box(1.6, 24, 22, 0, 22, -16, "#F6E7C8");
  return pile;
}

// ------------------------------------------------------------------ planting

export function roundTree(leaf: string, seed: number, blossom = false): Pile {
  const pile = new Pile();
  const rnd = dice(seed);
  pile.post(4.4, 25, 0, 0, 0, "#7B5233", 6, 2.8);
  const n = blossom ? 8 : 6;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rnd();
    const r = i === 0 ? 0 : 11 + rnd() * 5;
    pile.ball(11 + rnd() * 5, Math.cos(a) * r, 33 + rnd() * 15 + (i === 0 ? 8 : 0), Math.sin(a) * r, i % 3 === 0 ? tint(leaf, 0.06) : leaf, 0.86);
  }
  return pile;
}

export function pineTree(): Pile {
  const pile = new Pile();
  pile.post(4, 20, 0, 0, 0, "#6B4A30", 6, 3);
  [[24, 28, 12], [19, 25, 27], [13, 22, 42]].forEach(([r, h, y], i) => pile.add(new THREE.ConeGeometry(r, h, 8), ["#2F6B4A", "#37795A", "#43896A"][i]!, place(0, y! + h! / 2, 0, i * 0.5), 0.72));
  return pile;
}

export function willowTree(): Pile {
  const pile = new Pile();
  pile.post(5, 34, 0, 0, 0, "#7B5E3A", 6, 3.4);
  pile.ball(19, 0, 48, 0, "#9CC45A", 0.72);
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2;
    const h = 28 + (i % 3) * 5;
    pile.add(new THREE.ConeGeometry(5.6, h, 5), i % 2 ? "#8DB94E" : "#A6CC66", place(Math.cos(a) * 19, 46 - h / 2, Math.sin(a) * 19).multiply(new THREE.Matrix4().makeRotationX(Math.PI)), 0.8);
  }
  return pile;
}

export function bambooClump(): Pile {
  const pile = new Pile();
  const rnd = dice(3);
  for (let i = 0; i < 7; i++) {
    const x = -13 + rnd() * 26;
    const z = -13 + rnd() * 26;
    const h = 42 + rnd() * 26;
    pile.post(1.7, h, x, 0, z, i % 2 ? "#6FA548" : "#86B85A", 6);
    for (let k = 0; k < 4; k++) pile.add(new THREE.ConeGeometry(4.4, 17, 4), "#5C9440", place(x + (rnd() - 0.5) * 13, h - k * 9, z + (rnd() - 0.5) * 13, rnd() * 6).multiply(new THREE.Matrix4().makeRotationZ(1.9)));
  }
  return pile;
}

export function boulder(color: string, seed: number): Pile {
  const pile = new Pile();
  const rnd = dice(seed);
  for (let i = 0; i < 3; i++) pile.ball(9 + rnd() * 9, (rnd() - 0.5) * 18, 5, (rnd() - 0.5) * 18, i % 2 ? tint(color, 0.05) : color, 0.75, 0);
  return pile;
}

export function streetLantern(): Pile {
  const pile = new Pile();
  pile.post(1.8, 34, 0, 0, 0, DARK, 6);
  pile.box(13, 2, 2, 5, 32, 0, DARK);
  lantern(pile, 10, 25, 0, "#FF5B3A", 5.4);
  return pile;
}
