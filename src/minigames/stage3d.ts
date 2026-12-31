import * as THREE from "three";
import { Cast, type CastLook, type GroundRing } from "../renderer/town3d/cast.ts";
import { dice, ink, paint, Pile, place, toonRamp } from "../renderer/town3d/kit.ts";
import { archway, bambooClump, bellTower, ingot, marketStall, pineTree, roundTree, SEAT_COLOR, streetLantern, templePagoda, townFolk } from "../renderer/town3d/models.ts";
import type { MiniStage } from "./arcade.ts";
import { HURDLES, RACE_LENGTH, type ArcadeEvent, type ArcadeRacer, type ArcadeSim, type DropKind } from "./arcadeSim.ts";

const FOV = 30;
const RUN = 1.6;
const LANE = 52;
const DROP_HIGH = 0.52;
const PODIUM = new THREE.Vector3(6000, 0, 0);
const FLOOR = 24;

type V = [number, number, number];
interface Shot {
  at: THREE.Vector3;
  yaw: number;
  pitch: number;
  // World size that has to fit on screen
  wide: number;
  tall: number;
  // Share of the screen height the look-at point sits below the middle
  sink: number;
}

// Black powder ball with a burning fuse
function bombShape(): Pile {
  const pile = new Pile();
  pile.ball(15, 0, 0, 0, "#3A3550", 1, 2);
  pile.post(5, 6, 0, 12, 0, "#6B6480", 8);
  pile.box(2.4, 9, 2.4, 1, 17, 0, "#E9D3A0", 0.3);
  pile.ball(5, 2, 28, 0, "#FF9A2E");
  pile.ball(3, 2, 30, 1, "#FFF0A0");
  return pile;
}

// Beggar's chicken straight from the oven
function chickenShape(): Pile {
  const pile = new Pile();
  pile.add(new THREE.CylinderGeometry(21, 16, 4, 16), "#F4F1E4", place(0, -7, 0));
  pile.ball(13, 0, 3, 0, "#C9702A", 0.85, 2);
  pile.ball(9, 0, 6, 8, "#D98336", 0.85);
  for (const s of [-1, 1]) {
    pile.ball(6.5, s * 11, 3, -5, "#C9702A", 0.9);
    pile.add(new THREE.CylinderGeometry(1.8, 1.8, 10, 6), "#FFF6DC", place(s * 13, 9, -10).multiply(new THREE.Matrix4().makeRotationX(-0.8)));
    pile.ball(3, s * 13, 13.5, -14, "#FFF6DC");
  }
  return pile;
}

function nugget(k: number): Pile {
  const pile = new Pile();
  ingot(pile, 0, -6 * k, 0, k);
  return pile;
}

// Everything that a mini-game shows: its set, the heroes, what falls, and the podium
export class Stage3D implements MiniStage {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, 1, 10, 9000);
  private solid = paint();
  private outline = ink();
  private cast = new Cast(this.scene);
  private sun = new THREE.DirectionalLight("#FFE9C2", 2.5);
  private shapes: Record<DropKind, THREE.BufferGeometry>;
  private falling = new Map<number, { group: THREE.Group; spot: THREE.Mesh }>();
  private hurdles: THREE.Group[][] = [];
  private fans: Array<{ group: THREE.Group; phase: number; y: number }> = [];
  private marker: THREE.Group;
  private bits: THREE.InstancedMesh;
  private sparks: Array<{ at: THREE.Vector3; v: THREE.Vector3; life: number; long: number; size: number; color: THREE.Color; drag: number }> = [];
  private gaits = new Map<number, number>();
  private lastX = new Map<number, number>();
  private raisedAt = new Map<number, number>();
  private fell = new Map<string, number>();
  private flags = new Map<number, Array<{ group: THREE.Group; color: "red" | "blue"; side: number; up: number }>>();
  private shake = 0;
  private width = 1;
  private height = 1;
  private shot: Shot | null = null;
  private ranks: string[] | null = null;
  private podiumAt = 0;
  private burstAt = 0;
  private places = new Map<number, THREE.Vector3>();

  constructor(private canvas: HTMLCanvasElement, private sim: ArcadeSim) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.add(new THREE.HemisphereLight("#FFF6E2", "#9DB787", 1.6));
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -620, right: 620, top: 620, bottom: -620, near: 50, far: 2400 });
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 1.6;
    this.scene.add(this.sun, this.sun.target);
    this.shapes = { gold: nugget(0.95).build(), big: nugget(1.75).build(), chicken: chickenShape().build(), bomb: bombShape().build() };
    this.laySky();
    if (sim.gameId === "qinggong_sprint") this.setTrack();
    else this.setArena();
    this.setPodium();
    const arrow = new Pile();
    arrow.add(new THREE.ConeGeometry(9, 15, 4), "#FFD257", new THREE.Matrix4().makeRotationX(Math.PI), 1);
    this.marker = this.raise(arrow, undefined, false);
    this.bits = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1), new THREE.MeshBasicMaterial(), 260);
    this.bits.frustumCulled = false;
    this.bits.count = 0;
    this.scene.add(this.bits);
  }

  // ---------------------------------------------------------------- sets

  private raise(pile: Pile, matrix?: THREE.Matrix4, shadow = true): THREE.Group {
    const group = new THREE.Group();
    const geometry = pile.build();
    const body = new THREE.Mesh(geometry, this.solid);
    body.castShadow = shadow;
    body.receiveShadow = true;
    group.add(body, new THREE.Mesh(geometry, this.outline));
    if (matrix) group.applyMatrix4(matrix);
    this.scene.add(group);
    return group;
  }

  // Sky dome shading from blue to warm haze, clouds, and a meadow to the horizon
  private laySky(): void {
    const canvas = document.createElement("canvas");
    canvas.width = 4096;
    canvas.height = 2048;
    const ctx = canvas.getContext("2d")!;
    ctx.scale(4, 4);
    const wash = ctx.createLinearGradient(0, 0, 0, 512);
    wash.addColorStop(0, "#4FA9DD");
    wash.addColorStop(0.36, "#9BD6EE");
    wash.addColorStop(0.5, "#FFF0CC");
    wash.addColorStop(1, "#FFF0CC");
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, 1024, 512);
    const rnd = dice(7);
    for (let i = 0; i < 20; i++) {
      const x = rnd() * 1024;
      const y = 130 + rnd() * 80;
      for (let j = 0; j < 5; j++) {
        ctx.fillStyle = j < 2 ? "rgba(214, 232, 236, 0.9)" : "rgba(255, 253, 244, 0.95)";
        ctx.beginPath();
        ctx.ellipse(x + (j - 2) * 15, y - (j % 2) * 7 + (j < 2 ? 4 : 0), 19, 9, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Two ranges of misty mountains
    for (const [base, high, color] of [[256, 46, "#A9CDC9"], [258, 27, "#86B79A"]] as const) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, base);
      for (let x = 0; x <= 1024; x += 2) {
        const u = (x / 1024) * Math.PI * 2;
        ctx.lineTo(x, base - high * (0.5 + 0.28 * Math.sin(u * 5 + high) + 0.22 * Math.sin(u * 11 + base)));
      }
      ctx.lineTo(1024, 300);
      ctx.lineTo(0, 300);
      ctx.fill();
    }
    const sky = new THREE.CanvasTexture(canvas);
    sky.colorSpace = THREE.SRGBColorSpace;
    sky.mapping = THREE.EquirectangularReflectionMapping;
    this.scene.background = sky;
    const lawn = new THREE.Mesh(new THREE.PlaneGeometry(24000, 24000).rotateX(-Math.PI / 2), new THREE.MeshToonMaterial({ color: "#93C464", gradientMap: toonRamp() }));
    lawn.receiveShadow = true;
    this.scene.add(lawn);
    this.scene.fog = new THREE.Fog("#D9E8C0", 2600, 8200);
  }

  private crowd(spots: V[], facing: (at: V) => number): void {
    spots.forEach((at, i) => {
      const group = this.raise(townFolk(i % 4), undefined, false);
      group.position.set(...at);
      group.rotation.y = facing(at);
      group.scale.setScalar(1.75);
      this.fans.push({ group, phase: i * 1.7, y: at[1] });
    });
  }

  // Red-carpet martial stage in front of the temple gate
  private setArena(): void {
    const deck = new Pile();
    const w = 760;
    deck.box(w, FLOOR - 5, 330, 0, 0, 0, "#8E2F24");
    deck.box(w + 14, 5, 344, 0, FLOOR - 6, 0, "#F2BE3E");
    for (let i = 0; i < 10; i++) deck.box(w - 12, 1.2, 31, 0, FLOOR - 1.2, -148 + i * 32.9, i % 2 ? "#E3B87C" : "#EDC68D", 0, 1);
    deck.box(620, 0.8, 128, 0, FLOOR, 8, "#C9402F", 0, 1);
    deck.box(604, 0.9, 112, 0, FLOOR + 0.1, 8, "#F2BE3E", 0, 1);
    deck.box(596, 1, 104, 0, FLOOR + 0.2, 8, "#D8503C", 0, 1);
    for (let i = -7; i <= 7; i++) deck.box(12, 9, 3, i * 50, 4, 172, "#F2BE3E");
    this.raise(deck);
    const rail = new Pile();
    for (let i = -6; i <= 6; i++) rail.post(4, 44, i * 60, FLOOR, -152, "#B4271F");
    for (const y of [22, 38]) rail.box(724, 4, 4, 0, FLOOR + y, -152, "#F2BE3E");
    for (const s of [-1, 1]) {
      rail.post(5, 210, s * 366, FLOOR, -146, "#B4271F");
      rail.box(44, 120, 3, s * 342, FLOOR + 80, -146, s < 0 ? "#E8453C" : "#2E86DE");
      rail.ball(8, s * 366, FLOOR + 214, -146, "#F2BE3E");
      // Big drums at both ends
      const lay = new THREE.Matrix4().makeRotationX(Math.PI / 2);
      rail.box(50, 20, 24, s * 300, FLOOR, -112, "#7A4A2A");
      rail.add(new THREE.CylinderGeometry(33, 33, 36, 20), "#D8382B", new THREE.Matrix4().makeTranslation(s * 300, FLOOR + 50, -112).multiply(lay));
      rail.add(new THREE.CylinderGeometry(28, 28, 39, 20), "#FFF0D0", new THREE.Matrix4().makeTranslation(s * 300, FLOOR + 50, -112).multiply(lay));
    }
    this.raise(rail);
    this.raise(archway("#2F6FA8", "#B4271F", 240), place(0, 0, -300, 0, 2.1));
    this.raise(templePagoda(), place(-440, 0, -640, 0.3, 1.7));
    this.raise(bellTower(), place(470, 0, -660, -0.3, 1.6));
    const rnd = dice(21);
    for (let i = 0; i < 16; i++) {
      const side = i % 2 ? 1 : -1;
      const tree = i % 3 === 0 ? roundTree("#F2A3B8", i, true) : i % 3 === 1 ? pineTree() : roundTree("#5FA84A", i);
      this.raise(tree, place(side * (430 + rnd() * 420), 0, -430 + rnd() * 330, rnd() * 6, 1.5 + rnd() * 0.7));
    }
    const spots: V[] = [];
    for (let i = 0; i < 9; i++) spots.push([-300 + i * 75, 0, -205 - (i % 2) * 26]);
    for (let i = 0; i < 5; i++) for (const s of [-1, 1]) spots.push([s * (430 + (i % 2) * 34), 0, -120 + i * 58]);
    this.crowd(spots.map(([x, , z]) => [x, z < -190 ? 14 : 0, z]), ([x, , z]) => Math.atan2(-x * (Math.abs(x) > 400 ? 1 : 0.2), -z + 30));
  }

  // Straight street with four lanes, bamboo hurdles and a finishing gate
  private setTrack(): void {
    const long = RACE_LENGTH * RUN;
    const n = this.sim.racers.length;
    const wide = n * LANE + 24;
    const road = new Pile();
    road.box(wide + 26, 3, long + 900, 0, 0, -long / 2 - 60, "#B98A56");
    for (let i = 0; i < 42; i++) road.box(wide, 1, 76, 0, 3, 330 - i * 80, i % 2 ? "#EBCB93" : "#F3D9A8", 0, 1);
    for (let i = 0; i <= n; i++) road.box(3, 0.8, long + 800, (i - n / 2) * LANE, 4, -long / 2 - 60, "#FFFDF0", 0, 1);
    for (const [z, a, b] of [[0, "#FFFDF0", "#E8453C"], [-long, "#FFFDF0", "#2B1E17"]] as const) {
      for (let i = 0; i < n * 4; i++) for (const r of [0, 1]) road.box(LANE / 4, 1, 13, (i - n * 2 + 0.5) * (LANE / 4), 4.4, z - r * 13, (i + r) % 2 ? a : b, 0, 1);
    }
    this.raise(road, undefined, false);
    this.raise(archway("#C9402F", "#8E2F24", 210), place(0, 0, -long - 34, 0, Math.max(1.35, wide / 170)));
    const bar = new Pile();
    for (const s of [-1, 1]) {
      bar.post(2.6, 25, s * 20, 0, 0, "#6FA63C");
      bar.box(5, 3, 20, s * 20, 0, 0, "#8A5A34");
    }
    bar.box(46, 4.4, 4.4, 0, 21, 0, "#E8453C", 0, 1);
    bar.box(14, 4.8, 4.8, 0, 20.8, 0, "#FFFDF0", 0, 1);
    bar.box(44, 2.6, 2.6, 0, 10, 0, "#8DC24E");
    this.hurdles = this.sim.racers.map((_, lane) => HURDLES.map((at) => {
      const group = this.raise(bar);
      group.position.set(this.lane(lane), 4, -at * RUN);
      return group;
    }));
    const rnd = dice(5);
    const lamp = streetLantern();
    for (let i = 0; i < 15; i++) {
      for (const s of [-1, 1]) {
        const z = 120 - i * 190;
        this.raise(lamp, place(s * (wide / 2 + 26), 0, z, 0, 1.4), false);
        const kind = (i * 2 + (s > 0 ? 1 : 0)) % 6;
        const thing = kind === 0 ? marketStall("#E8453C") : kind === 3 ? marketStall("#2E86DE") : kind === 1 ? roundTree("#F2A3B8", i, true) : kind === 4 ? bambooClump() : kind === 2 ? pineTree() : roundTree("#5FA84A", i + 9);
        this.raise(thing, place(s * (wide / 2 + 110 + rnd() * 50), 0, z - 80, kind % 3 === 0 ? -s * 1.57 : rnd() * 6, 1.7 + rnd() * 0.5));
        if (i % 2) this.raise(roundTree("#4F9A48", i + 40), place(s * (wide / 2 + 260 + rnd() * 160), 0, z, 0, 2.2));
      }
    }
    const spots: V[] = [];
    for (let i = 0; i < 22; i++) spots.push([(i % 2 ? 1 : -1) * (wide / 2 + 48 + (i % 3) * 13), 0, 40 - i * 114]);
    for (let i = 0; i < 8; i++) spots.push([(i % 2 ? 1 : -1) * (wide / 2 + 44 + (i % 3) * 20), 0, -long + 60 - i * 26]);
    this.crowd(spots, ([x]) => (x > 0 ? -1.4 : 1.4));
  }

  // Winners' steps, off in their own corner of the world
  private setPodium(): void {
    const pile = new Pile();
    pile.add(new THREE.CylinderGeometry(250, 262, 10, 40), "#8E2F24", place(0, 5, 0));
    pile.add(new THREE.CylinderGeometry(242, 242, 2, 40), "#E9C48C", place(0, 11, 0), 1);
    pile.add(new THREE.CylinderGeometry(196, 196, 2, 40), "#C9402F", place(0, 11.6, 0), 1);
    for (const [x, h, color] of [[0, 62, "#FFD257"], [-78, 40, "#D5DEE6"], [78, 24, "#D99A62"]] as const) {
      pile.box(74, h, 62, x, 12, 0, color);
      pile.box(80, 5, 68, x, 12 + h, 0, "#FFF6DC", 0, 1);
    }
    const lay = new THREE.Matrix4().makeRotationX(Math.PI / 2);
    for (const s of [-1, 1]) {
      pile.box(40, 18, 24, s * 172, 12, -80, "#7A4A2A");
      pile.add(new THREE.CylinderGeometry(28, 28, 32, 20), "#D8382B", new THREE.Matrix4().makeTranslation(s * 172, 56, -80).multiply(lay));
      pile.add(new THREE.CylinderGeometry(24, 24, 35, 20), "#FFF0D0", new THREE.Matrix4().makeTranslation(s * 172, 56, -80).multiply(lay));
    }
    this.raise(pile, new THREE.Matrix4().makeTranslation(PODIUM.x, 0, PODIUM.z));
    this.raise(archway("#2F6FA8", "#B4271F", 200), place(PODIUM.x, 0, -200, 0, 2));
    for (let i = 0; i < 12; i++) {
      const s = i % 2 ? 1 : -1;
      this.raise(i % 3 ? roundTree(i % 4 ? "#F2A3B8" : "#5FA84A", i, i % 4 > 0) : pineTree(), place(PODIUM.x + s * (270 + (i % 5) * 60), 0, -260 + (i % 4) * 46, i, 1.9));
    }
  }

  // ---------------------------------------------------------------- where things stand

  private lane(index: number): number {
    return (index - (this.sim.racers.length - 1) / 2) * LANE;
  }

  // Stage units across for the catching game; a narrow screen gets a narrower stage
  private spread(): number {
    return this.width < this.height ? 0.235 : 0.37;
  }

  private dropAt(x: number, y: number): V {
    return [(x - 800) * this.spread(), FLOOR + 6 + (760 - y) * DROP_HIGH, 8];
  }

  private spot(racer: ArcadeRacer, index: number): V {
    if (this.ranks) {
      const rank = this.ranks.indexOf(String(racer.id));
      const [x, y, z] = ([[0, 79, 4], [-78, 57, 4], [78, 41, 4], [142, 13, 52]] as V[])[rank]!;
      return [PODIUM.x + x, y, PODIUM.z + z];
    }
    if (this.sim.gameId === "catch_gold") return [(racer.x - 800) * this.spread(), FLOOR + 1, 8 + (index - 1.5) * 6];
    if (this.sim.gameId === "flag_reflex") return [(index - (this.sim.racers.length - 1) / 2) * (this.width < this.height ? 76 : 120), FLOOR + 1, 24];
    return [this.lane(index), 5, -racer.x * RUN];
  }

  // Where a hero's head is on screen, for the words that float over it
  screenOf(id: number): { x: number; y: number } | null {
    const at = this.places.get(id);
    if (!at) return null;
    const v = at.clone().setY(at.y + 128).project(this.camera);
    if (v.z > 1) return null;
    return { x: ((v.x + 1) / 2) * this.width, y: ((1 - v.y) / 2) * this.height };
  }

  logicalX(clientX: number): number {
    const rect = this.canvas.getBoundingClientRect();
    const mid = new THREE.Vector3(0, FLOOR + 50, 8).project(this.camera);
    const ray = new THREE.Vector3(((clientX - rect.left) / rect.width) * 2 - 1, mid.y, mid.z).unproject(this.camera);
    return 800 + ray.x / this.spread();
  }

  // ---------------------------------------------------------------- each frame

  private aim(time: number): Shot {
    const upright = this.width < this.height;
    if (this.ranks) {
      const u = Math.min(1, (time - this.podiumAt) / 1.4);
      const ease = 1 - Math.pow(1 - u, 3);
      // On a phone lying down the results sit on the right, so the podium moves left of them
      const beside = !upright && this.height <= 500;
      return { at: new THREE.Vector3(PODIUM.x + (upright ? 32 : beside ? 190 : 0), 96, 0), yaw: (1 - ease) * 0.9 - 0.05 + Math.sin(time * 0.4) * 0.05, pitch: 0.12 + (1 - ease) * 0.35, wide: upright ? 400 : beside ? 800 : 470, tall: 300, sink: upright ? -0.13 : beside ? 0.02 : -0.1 };
    }
    if (this.sim.gameId === "catch_gold") return { at: new THREE.Vector3(0, FLOOR + 138, 0), yaw: 0, pitch: 0.13, wide: 1390 * this.spread() + 60, tall: 385, sink: upright ? -0.02 : 0.02 };
    if (this.sim.gameId === "flag_reflex") return { at: new THREE.Vector3(0, FLOOR + 62, 20), yaw: Math.sin(time * 0.3) * 0.06, pitch: 0.15, wide: upright ? 310 : 520, tall: upright ? 300 : 270, sink: upright ? 0.02 : 0.1 };
    const me = this.sim.racers.findIndex((racer) => !racer.isAI);
    const racer = this.sim.racers[Math.max(0, me)]!;
    const n = this.sim.racers.length;
    if (racer.finished !== null) return { at: new THREE.Vector3(this.lane(me) * 0.5, 70, -racer.x * RUN), yaw: Math.PI - 0.45, pitch: 0.2, wide: n * LANE + 70, tall: 260, sink: 0 };
    const rush = racer.vx / 230;
    return { at: new THREE.Vector3(this.lane(me) * 0.35, 40, -racer.x * RUN - 60), yaw: 0.2, pitch: 0.42 - rush * 0.06, wide: (n * LANE + 60) * (1 + rush * 0.12), tall: 330 + rush * 40, sink: 0.12 };
  }

  private film(time: number, dt: number): void {
    const want = this.aim(time);
    if (!this.shot) this.shot = want;
    const s = this.shot;
    const jump = s.at.distanceTo(want.at) > 1500;
    const k = jump ? 1 : 1 - Math.exp(-dt * (this.ranks ? 9 : 5));
    // Runners stay framed exactly; only the angle and the size of the picture ease
    if (this.sim.gameId === "qinggong_sprint" && !this.ranks) s.at.set(s.at.x + (want.at.x - s.at.x) * k, s.at.y + (want.at.y - s.at.y) * k, s.at.z + (want.at.z - s.at.z) * (1 - Math.exp(-dt * 12)));
    else s.at.lerp(want.at, k);
    for (const key of ["yaw", "pitch", "wide", "tall", "sink"] as const) s[key] += (want[key] - s[key]) * k;
    const half = Math.tan((FOV * Math.PI) / 360);
    const aspect = this.width / this.height;
    const dist = Math.max(s.tall / 2 / half, s.wide / 2 / (half * aspect));
    this.shake = Math.max(0, this.shake - dt * 2.4);
    const jolt = this.shake * this.shake * 9;
    const flat = dist * Math.cos(s.pitch);
    this.camera.position.set(s.at.x + Math.sin(s.yaw) * flat + Math.sin(time * 71) * jolt, s.at.y + dist * Math.sin(s.pitch) + Math.sin(time * 83) * jolt, s.at.z + Math.cos(s.yaw) * flat);
    this.camera.lookAt(s.at);
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.camera.projectionMatrix.elements[9] = s.sink * 2;
    this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
    this.camera.updateMatrixWorld();
    this.sun.position.set(s.at.x - 420, 900, s.at.z + 420);
    this.sun.target.position.set(s.at.x, 0, s.at.z - 60);
  }

  // Bright chips flying out of a point
  private burst(at: V, colors: string[], n: number, speed: number, size = 4, life = 0.8): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const up = 0.35 + Math.random() * 0.9;
      this.sparks.push({
        at: new THREE.Vector3(...at),
        v: new THREE.Vector3(Math.cos(a) * speed, up * speed, Math.sin(a) * speed * 0.6).multiplyScalar(0.5 + Math.random() * 0.7),
        life: 0,
        long: life * (0.7 + Math.random() * 0.6),
        size: size * (0.6 + Math.random() * 0.8),
        color: new THREE.Color(colors[i % colors.length]!),
        drag: life > 1.5 ? 1.6 : 0,
      });
    }
    this.sparks.splice(0, Math.max(0, this.sparks.length - 260));
  }

  // Show the things that just happened
  react(events: ArcadeEvent[], time: number): void {
    for (const event of events) {
      if (event.type === "splat") {
        const [x, , z] = this.dropAt(event.x, 760);
        this.burst([x, FLOOR + 6, z], event.kind === "bomb" ? ["#6B6480", "#FF9A2E"] : ["#EBD8A8", "#FFFDF0"], 7, 60, 3, 0.45);
        continue;
      }
      if (event.type === "call") continue;
      const at = this.places.get(event.id);
      const key = "h" + event.id;
      if (!at) continue;
      if (event.type === "catch") {
        this.cast.gesture(key, event.kind === "bomb" ? "recoil" : "catch");
        if (event.kind === "bomb") {
          this.burst([at.x, at.y + 80, at.z + 10], ["#3A3550", "#FF7A2E", "#FFD257", "#6B6480"], 34, 230, 7, 0.7);
          if (!this.sim.racers.find((racer) => racer.id === event.id)?.isAI) this.shake = 1;
        } else this.burst([at.x, at.y + 100, at.z + 10], ["#FFD257", "#FFF6C0", "#F2A21E"], event.kind === "gold" ? 10 : 22, 150, 4, 0.6);
      } else if (event.type === "answer") {
        if (event.ok && event.points > 0) this.burst([at.x, at.y + 118, at.z], ["#FFD257", "#FFF6C0", "#7BE08A"], 12, 120, 3.4, 0.6);
      } else if (event.type === "jump") this.burst([at.x, at.y + 4, at.z], ["#F6E6C2", "#FFFDF0"], 8, 70, 4, 0.4);
      else if (event.type === "trip") {
        this.fell.set(event.id + ":" + event.hurdle, time);
        this.burst([at.x, at.y + 20, at.z], ["#E8453C", "#8DC24E", "#FFFDF0"], 14, 150, 4, 0.6);
        if (!this.sim.racers.find((racer) => racer.id === event.id)?.isAI) this.shake = 0.8;
      } else if (event.type === "finish") this.burst([at.x, at.y + 90, at.z], ["#FFD257", "#E8453C", "#2E86DE", "#27AE60"], 40, 240, 5, 1.1);
    }
  }

  podium(rankings: string[], time: number): void {
    this.ranks = rankings;
    this.podiumAt = time;
    this.burstAt = time + 0.5;
    for (const item of this.falling.values()) {
      item.group.removeFromParent();
      item.spot.removeFromParent();
    }
    this.falling.clear();
  }

  draw(time: number, dt: number): void {
    const width = Math.max(1, this.canvas.clientWidth);
    const height = Math.max(1, this.canvas.clientHeight);
    if (width !== this.width || height !== this.height) {
      this.width = width;
      this.height = height;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(width, height, false);
      this.shot = null;
    }
    this.film(time, dt);
    const looks: CastLook[] = [];
    const rings: GroundRing[] = [];
    this.marker.visible = false;
    this.sim.racers.forEach((racer, index) => {
      const [x, y, z] = this.spot(racer, index);
      this.places.set(racer.id, new THREE.Vector3(x, y + racer.jumpZ * 1.5, z));
      const look = this.pose(racer, x, y, z, time, dt);
      looks.push(look);
      const color = SEAT_COLOR[racer.id % 4]!;
      if (!this.ranks) rings.push({ x, y: z, r: 24, width: racer.isAI ? 4 : 8, color, alpha: racer.isAI ? 0.7 : 1, floor: y });
      if (!racer.isAI && !this.ranks) {
        this.marker.visible = true;
        this.marker.position.set(x, y + 126 + racer.jumpZ * 1.5 + Math.sin(time * 5) * 4, z);
        this.marker.rotation.y = time * 2.5;
      }
    });
    this.cast.sync(looks, time);
    this.cast.drawRings(rings);
    if (this.sim.gameId === "flag_reflex") this.waveFlags(time, dt);
    if (!this.ranks) this.rain(time);
    this.tipHurdles(time);
    for (const fan of this.fans) {
      const beat = Math.abs(Math.sin(time * 5.2 + fan.phase));
      fan.group.position.y = fan.y + beat * beat * 11;
      fan.group.rotation.z = Math.sin(time * 5.2 + fan.phase) * 0.06;
    }
    if (this.ranks && time > this.burstAt) {
      this.burstAt = time + 0.5;
      const side = Math.random() < 0.5 ? -1 : 1;
      this.burst([PODIUM.x + side * (60 + Math.random() * 110), 220, 10], ["#FFD257", "#E8453C", "#2E86DE", "#27AE60", "#FFFDF0", "#F2A3B8"], 26, 170, 5, 2.4);
    }
    this.flySparks(dt);
    this.renderer.render(this.scene, this.camera);
  }

  private pose(racer: ArcadeRacer, x: number, y: number, z: number, time: number, dt: number): CastLook {
    const kind = this.sim.gameId;
    const look: CastLook = { key: "h" + racer.id, id: racer.heroId, x, y: z, floor: y, up: racer.jumpZ * 1.5, heading: 0, walking: false, gait: 0, leaping: false, mood: "idle", size: 1.12 };
    if (this.ranks) {
      const rank = this.ranks.indexOf(String(racer.id));
      look.up = 0;
      look.mood = rank === 0 ? "happy" : rank === 3 ? "dizzy" : rank === 1 ? (Math.sin(time * 1.4) > 0 ? "happy" : "idle") : "idle";
      if (rank === 0) look.up = Math.abs(Math.sin(time * 6)) * 9;
      return look;
    }
    const speed = Math.abs(racer.vx) * (kind === "catch_gold" ? this.spread() : RUN);
    const gait = (this.gaits.get(racer.id) ?? racer.id) + (speed * dt) / (kind === "catch_gold" ? 15 : 24);
    this.gaits.set(racer.id, gait);
    look.gait = gait;
    if (kind === "catch_gold") {
      look.walking = speed > 24 && racer.dizzy <= 0;
      look.heading = look.walking ? racer.facing * 1.15 : racer.facing * 0.6;
      look.effort = Math.min(1, speed / 150);
      look.mood = racer.dizzy > 0 ? "dizzy" : racer.combo >= 5 ? (look.walking ? "happy" : "idle") : "idle";
    } else if (kind === "flag_reflex") {
      if (racer.raised) {
        const last = this.raisedAt.get(racer.id) ?? 0;
        if (time - last > 0.4) {
          // Red flags are in the hand on the viewer's left
          this.cast.gesture(look.key, racer.raised === "red" ? "raiseRight" : "raiseLeft");
          this.raisedAt.set(racer.id, time);
        }
      }
      look.mood = racer.dizzy > 0 ? "shocked" : "idle";
    } else {
      look.heading = racer.finished !== null && racer.vx < 60 ? Math.PI * 2 - 0.4 : Math.PI;
      look.walking = racer.vx > 12 && racer.jumpZ <= 0;
      look.leaping = racer.jumpZ > 0;
      look.effort = Math.min(1.15, 0.35 + racer.vx / 210);
      look.mood = racer.finished !== null && racer.vx < 60 ? "happy" : racer.dizzy > 0 ? "shocked" : "idle";
      if (racer.dizzy > 0) look.effort = 0.4;
    }
    this.lastX.set(racer.id, x);
    return look;
  }

  // One red and one blue flag beside everyone; the chosen one shoots up
  private waveFlags(time: number, dt: number): void {
    for (const racer of this.sim.racers) {
      let pair = this.flags.get(racer.id);
      if (!pair) {
        pair = ([["red", "#E8352B", -1], ["blue", "#2B7FE0", 1]] as const).map(([color, paintColor, side]) => {
          const flag = new Pile();
          flag.box(2.4, 58, 2.4, 0, 0, 0, "#8A5A34", 0, 1);
          flag.box(32, 23, 1.6, side * 17, 34, 0, paintColor, 0, 1);
          flag.box(32, 3.4, 2, side * 17, 34, 0, "#FFD257", 0, 1);
          flag.ball(3, 0, 60, 0, "#FFD257");
          return { group: this.raise(flag), color, side, up: 0 };
        });
        this.flags.set(racer.id, pair);
      }
      const at = this.places.get(racer.id)!;
      for (const one of pair) {
        one.group.visible = !this.ranks;
        one.up += ((racer.raised === one.color ? 1 : 0) - one.up) * (1 - Math.exp(-dt * 20));
        one.group.position.set(at.x + one.side * (27 + one.up * 3), at.y + 24 + one.up * 52, at.z + 5);
        one.group.rotation.z = -one.side * (0.95 - one.up * 0.75) + Math.sin(time * (racer.raised === one.color ? 11 : 2) + racer.id) * 0.06;
      }
    }
  }

  // Everything still in the air, with a spot on the floor where it will land
  private rain(time: number): void {
    const seen = new Set<number>();
    for (const drop of this.sim.drops) {
      seen.add(drop.id);
      let item = this.falling.get(drop.id);
      if (!item) {
        const group = new THREE.Group();
        const body = new THREE.Mesh(this.shapes[drop.kind], this.solid);
        body.castShadow = true;
        group.add(body, new THREE.Mesh(this.shapes[drop.kind], this.outline));
        const spot = new THREE.Mesh(new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: drop.kind === "bomb" ? "#7A1610" : "#5A3A16", transparent: true, depthWrite: false }));
        this.scene.add(group, spot);
        item = { group, spot };
        this.falling.set(drop.id, item);
      }
      const [x, y, z] = this.dropAt(drop.x, drop.y);
      item.group.position.set(x, y, z);
      item.group.rotation.set(Math.sin(time * 3 + drop.id) * 0.2, time * 2.6 + drop.id, Math.sin(time * 4 + drop.id) * 0.22);
      const near = Math.max(0, Math.min(1, drop.y / 700));
      item.spot.position.set(x, FLOOR + 2.4, z);
      item.spot.scale.set(8 + 16 * near, 1, 6 + 10 * near);
      (item.spot.material as THREE.MeshBasicMaterial).opacity = 0.12 + near * 0.38;
    }
    for (const [id, item] of this.falling) {
      if (seen.has(id)) continue;
      item.group.removeFromParent();
      item.spot.removeFromParent();
      item.spot.geometry.dispose();
      (item.spot.material as THREE.Material).dispose();
      this.falling.delete(id);
    }
  }

  private tipHurdles(time: number): void {
    this.sim.racers.forEach((racer, lane) => {
      for (const i of racer.tripped) {
        const at = this.fell.get(racer.id + ":" + i) ?? time - 1;
        const group = this.hurdles[lane]?.[i];
        if (group) group.rotation.x = -Math.min(1, (time - at) * 5) * 1.45;
      }
    });
  }

  private flySparks(dt: number): void {
    const matrix = new THREE.Matrix4();
    const turn = new THREE.Quaternion();
    this.sparks = this.sparks.filter((bit) => (bit.life += dt) < bit.long);
    this.sparks.forEach((bit, i) => {
      if (bit.drag) bit.v.multiplyScalar(Math.exp(-dt * bit.drag));
      bit.v.y -= (bit.drag ? 95 : 380) * dt;
      bit.at.addScaledVector(bit.v, dt);
      turn.setFromEuler(new THREE.Euler(bit.life * 7 + i, bit.life * 5, i));
      const size = bit.size * Math.min(1, (1 - bit.life / bit.long) * 2.4);
      matrix.compose(bit.at, turn, new THREE.Vector3(size, size, size * 0.4));
      this.bits.setMatrixAt(i, matrix);
      this.bits.setColorAt(i, bit.color);
    });
    this.bits.count = this.sparks.length;
    this.bits.instanceMatrix.needsUpdate = true;
    if (this.bits.instanceColor) this.bits.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.cast.dispose();
    const free = (material: THREE.Material) => {
      (material as THREE.MeshBasicMaterial).map?.dispose();
      material.dispose();
    };
    this.scene.traverse((item) => {
      const mesh = item as THREE.Mesh;
      mesh.geometry?.dispose();
      if (mesh.material) (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach(free);
    });
    for (const shape of Object.values(this.shapes)) shape.dispose();
    (this.scene.background as THREE.Texture).dispose();
    this.sun.shadow.map?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
