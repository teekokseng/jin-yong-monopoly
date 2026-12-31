import * as THREE from "three";
import { Cast } from "./cast.ts";
import { LOT_SIZE, V5_COLS, V5_DISTRICT_COLOR, V5_HEIGHT, V5_ROWS, V5_UNIT, V5_WIDTH, v5Ground, v5LotFacing, v5PlotAnchor, v5Stops, v5WorldPoint } from "../../data/boardV5.ts";
import { MAP_V2, nodeById, type NodeKind } from "../../data/mapV2.ts";
import { wuxiaFont } from "../wuxiaFont.ts";
import { Pile, dice, ink, paint, place, tint, toonRamp } from "./kit.ts";
import {
  arenaStage, archway, bambooClump, bankHouse, bellTower, boulder, cityGate, gardenPavilion, jailHouse, marketStall, pineTree, plotBuilding,
  plotForSale, plotPad, riverBoat, roundTree, SEAT_COLOR, shopHouse, shrinePavilion, streetLantern, templePagoda, trapDen, willowTree,
  townFolk,
} from "./models.ts";
import { eyeDistance, focalPx, TOWN_FOV, type TownView } from "./projection.ts";

export interface PlotLook {
  nodeId: string;
  owner: number | null;
  level: number;
  // Asking price for the person playing, on plots still for sale
  price?: number;
}

interface PlotMesh {
  look: string;
  group: THREE.Group;
  height: number;
  popAt: number;
}

export interface RoadThing {
  key: string;
  nodeId: string;
  image: HTMLImageElement | HTMLCanvasElement;
  size: number;
}

const U = V5_UNIT;
const LEVEL_GLYPH = ["", "茅", "瓦", "酒", "塔"];
const KIND_FACE: Partial<Record<NodeKind, { glyph: string; color: string }>> = {
  start: { glyph: "起", color: "#D8382B" },
  shop: { glyph: "铺", color: "#8E4CB8" },
  bank: { glyph: "钱", color: "#D79A1C" },
  minigame: { glyph: "武", color: "#D8582B" },
  shrine: { glyph: "缘", color: "#2FA79A" },
  trap: { glyph: "险", color: "#4A3E57" },
  heaven_gate: { glyph: "仙", color: "#4C9AD8" },
  jail: { glyph: "牢", color: "#5B6472" },
  unlucky: { glyph: "恶", color: "#5A3B66" },
  heaven: { glyph: "岛", color: "#3FA7C9" },
};
const CELL = 128;
const ATLAS_COLS = 10;

// Every tree, wall and roof of the street map, drawn with a camera that can stand anywhere
export class Town3D {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(TOWN_FOV, 1, 60, 9000);
  private solid = paint();
  private outline = ink();
  private glass = paint(0.34);
  // Depth only, so a ghosted building shows its near face instead of every wall inside it
  private shell = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  private plots = new Map<string, PlotMesh>();
  private folk: Array<{ group: THREE.Group; loop: { x: number; y: number; rx: number; ry: number; pace: number }; start: number; back: boolean }> = [];
  private pictures = new Map<string, string>();
  private landmarks = new Map<string, { group: THREE.Group; height: number }>();
  private sights: Array<{ id: string; x: number; y: number; half: number; height: number; group: THREE.Group }> = [];
  private plotGeo = new Map<string, { body: THREE.BufferGeometry; height: number }>();
  private atlas = document.createElement("canvas");
  private atlasTexture: THREE.CanvasTexture;
  private faces: THREE.Mesh;
  private faceIds: string[] = [];
  private faceLook = new Map<string, string>();
  private faceYaw = Infinity;
  private coinMesh: THREE.InstancedMesh;
  private coinInk: THREE.InstancedMesh;
  private things = new Map<string, THREE.Sprite>();
  private water: THREE.ShaderMaterial;
  private petals: THREE.Points;
  readonly cast = new Cast(this.scene);
  private sun: THREE.DirectionalLight;
  private shadowDirty = true;
  private boats: THREE.Object3D[] = [];
  private pixelRatio = 1;
  private sizeKey = "";

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const mist = new THREE.Color("#CDE7DC");
    this.scene.background = mist;
    this.scene.fog = new THREE.Fog(mist, 3600, 8200);
    this.scene.add(new THREE.HemisphereLight("#FFF6E2", "#9DB787", 1.55));
    this.sun = new THREE.DirectionalLight("#FFE9C2", 2.5);
    const mid = { x: V5_WIDTH / 2, z: V5_HEIGHT / 2 };
    this.sun.position.set(mid.x - 900, 1700, mid.z + 500);
    this.sun.target.position.set(mid.x, 0, mid.z);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(3072, 3072);
    const reach = 1520;
    Object.assign(this.sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 200, far: 4200 });
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 2.2;
    this.scene.add(this.sun, this.sun.target);

    this.water = this.makeWater();
    this.layGround();
    this.layRoads();
    this.layWaterside();
    this.raiseLandmarks();
    this.raiseCentrepieces();
    this.plantTown();
    this.raiseHills();
    this.raiseFolk();

    this.atlas.width = CELL * ATLAS_COLS;
    this.atlas.height = CELL * Math.ceil(MAP_V2.length / ATLAS_COLS);
    this.atlasTexture = new THREE.CanvasTexture(this.atlas);
    this.atlasTexture.colorSpace = THREE.SRGBColorSpace;
    this.atlasTexture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.faces = this.layTileFaces();
    void document.fonts?.ready.then(() => this.faceLook.clear());

    const coin = this.coinShape();
    this.coinMesh = new THREE.InstancedMesh(coin, this.solid, 90);
    this.coinInk = new THREE.InstancedMesh(coin, ink(1.3), 90);
    for (const mesh of [this.coinMesh, this.coinInk]) {
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.scene.add(mesh);
    }
    this.petals = this.makePetals();
  }

  // ---------------------------------------------------------------- building the town

  // Add a finished pile with its ink outline and shadow
  private raise(pile: Pile, matrix?: THREE.Matrix4, shadow = true): THREE.Group {
    const group = new THREE.Group();
    const geometry = pile.build();
    const body = new THREE.Mesh(geometry, this.solid);
    body.castShadow = shadow;
    body.receiveShadow = true;
    const line = new THREE.Mesh(geometry, this.outline);
    group.add(body, line);
    if (matrix) group.applyMatrix4(matrix);
    this.scene.add(group);
    return group;
  }

  // Scatter copies of one model as a single draw call
  private scatter(pile: Pile, spots: THREE.Matrix4[], width = 1.5): void {
    if (!spots.length) return;
    const geometry = pile.build();
    const body = new THREE.InstancedMesh(geometry, this.solid, spots.length);
    const line = new THREE.InstancedMesh(geometry, ink(width), spots.length);
    spots.forEach((m, i) => {
      body.setMatrixAt(i, m);
      line.setMatrixAt(i, m);
    });
    body.castShadow = true;
    body.receiveShadow = true;
    body.frustumCulled = false;
    line.frustumCulled = false;
    this.scene.add(body, line);
  }

  // Painted tileable texture from a small canvas
  private swatch(size: number, repeat: number, draw: (ctx: CanvasRenderingContext2D, size: number, rnd: () => number) => void): THREE.CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    draw(canvas.getContext("2d")!, size, dice(size + repeat));
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(repeat, repeat);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return texture;
  }

  // Brushed meadow under everything
  private layGround(): void {
    const grass = this.swatch(512, 22, (ctx, size, rnd) => {
      ctx.fillStyle = "#93C464";
      ctx.fillRect(0, 0, size, size);
      for (let i = 0; i < 90; i++) {
        ctx.fillStyle = i % 2 ? "rgba(120, 178, 82, 0.35)" : "rgba(176, 214, 120, 0.35)";
        const x = rnd() * size;
        const y = rnd() * size;
        const r = 18 + rnd() * 46;
        for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
          ctx.beginPath();
          ctx.ellipse(x + ox, y + oy, r, r * 0.6, i, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.lineCap = "round";
      for (let i = 0; i < 260; i++) {
        const x = rnd() * size;
        const y = 8 + rnd() * (size - 12);
        ctx.strokeStyle = i % 3 ? "rgba(74, 130, 52, 0.55)" : "rgba(208, 236, 150, 0.7)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + 1, y - 5, x + (rnd() - 0.5) * 9, y - 8);
        ctx.stroke();
      }
      for (let i = 0; i < 26; i++) {
        ctx.fillStyle = ["#FFF6DC", "#F7B7C8", "#F6D55C"][i % 3]!;
        ctx.beginPath();
        ctx.arc(rnd() * size, rnd() * size, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
    });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2), new THREE.MeshToonMaterial({ map: grass, gradientMap: toonRamp() }));
    plane.position.set(V5_WIDTH / 2, 0, V5_HEIGHT / 2);
    plane.receiveShadow = true;
    this.scene.add(plane);
  }

  // Flat coloured slab lying on the grass
  private slab(points: Array<[number, number]>, height: number, color: string, y = 0): THREE.Mesh {
    const shape = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)));
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false }).rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshToonMaterial({ color, gradientMap: toonRamp() }));
    mesh.position.y = y;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    return mesh;
  }

  // Rounded blob outline for ponds, sand and rock
  private blob(cx: number, cz: number, rx: number, rz: number, seed: number, rough = 0.06): Array<[number, number]> {
    const rnd = dice(seed);
    const wobble = Array.from({ length: 5 }, () => rnd() * Math.PI * 2);
    return Array.from({ length: 48 }, (_, i) => {
      const a = (i / 48) * Math.PI * 2;
      const square = 1 / Math.pow(Math.pow(Math.abs(Math.cos(a)), 3.4) + Math.pow(Math.abs(Math.sin(a)), 3.4), 1 / 3.4);
      const k = square * (1 + rough * (Math.sin(a * 2 + wobble[0]!) + Math.sin(a * 5 + wobble[1]!) * 0.6));
      return [cx + Math.cos(a) * rx * k, cz + Math.sin(a) * rz * k];
    });
  }

  // Paved streets with kerbs, laid slab by slab
  private layRoads(): void {
    const paving = new Pile();
    const kerbs = new Pile();
    const rnd = dice(77);
    const wide = 86;
    const tones = ["#E3CFA4", "#DCC596", "#E9D8B2", "#D8BE8E", "#E5CD9C"];
    const strip = (x0: number, z0: number, x1: number, z1: number) => {
      const along = x1 > x0 ? "x" : "z";
      const len = along === "x" ? x1 - x0 : z1 - z0;
      const count = Math.round(len / 30);
      for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) {
        const a = (i + 0.5) * (len / count) + (k % 2 ? 7 : -7);
        const b = (k - 1) * (wide / 3);
        const tone = tones[Math.floor(rnd() * tones.length)]!;
        const l = len / count - 1.6;
        const w = wide / 3 - 1.6;
        if (along === "x") paving.box(l, 2 + rnd() * 0.5, w, x0 + a, 0.4, z0 + b, tone, 0, 0.99);
        else paving.box(w, 2 + rnd() * 0.5, l, x0 + b, 0.4, z0 + a, tone, 0, 0.99);
      }
    };
    const pad = 0;
    for (const gy of V5_ROWS) {
      const a = v5Ground(0, gy);
      const b = v5Ground(13, gy);
      this.slab([[a.x - 48, a.y - 48], [b.x + 48, a.y - 48], [b.x + 48, a.y + 48], [a.x - 48, a.y + 48]], 1.4, "#8D7754");
      strip(a.x + pad, a.y, b.x, b.y);
    }
    for (const gx of V5_COLS) {
      const a = v5Ground(gx, 0);
      const b = v5Ground(gx, 9);
      this.slab([[a.x - 48, a.y - 48], [a.x + 48, a.y - 48], [a.x + 48, b.y + 48], [a.x - 48, b.y + 48]], 1.3, "#8D7754");
      strip(a.x, a.y, b.x, b.y);
    }
    // Kerb stones stop short of each crossing
    const kerb = (x: number, z: number, len: number, along: "x" | "z") => {
      const n = Math.round(len / 40);
      for (let i = 0; i < n; i++) {
        const o = -len / 2 + (i + 0.5) * (len / n);
        kerbs.box(along === "x" ? len / n - 1.5 : 7, 6, along === "x" ? 7 : len / n - 1.5, x + (along === "x" ? o : 0), 0, z + (along === "z" ? o : 0), i % 2 ? "#BFB49E" : "#CFC5B0");
      }
    };
    for (const gy of V5_ROWS) for (let c = 0; c < 3; c++) {
      const a = v5Ground(V5_COLS[c]!, gy);
      const b = v5Ground(V5_COLS[c + 1]!, gy);
      for (const s of [-1, 1]) kerb((a.x + b.x) / 2, a.y + s * 48, b.x - a.x - 100, "x");
    }
    for (const gx of V5_COLS) for (let r = 0; r < 2; r++) {
      const a = v5Ground(gx, V5_ROWS[r]!);
      const b = v5Ground(gx, V5_ROWS[r + 1]!);
      for (const s of [-1, 1]) kerb(a.x + s * 48, (a.y + b.y) / 2, b.y - a.y - 100, "z");
    }
    // Stone discs that heroes stand on, ringed in their street's colour
    for (const node of MAP_V2) {
      const p = v5WorldPoint(node.id);
      if (!p) continue;
      const cross = node.type === "crossroads";
      const ring = node.type === "property" ? V5_DISTRICT_COLOR[node.district!] : KIND_FACE[node.type]?.color ?? "#A79A80";
      const r = cross ? 33 : 41;
      paving.add(new THREE.CylinderGeometry(r, r + 2.5, 6, 28), ring, place(p.x, 3.6, p.y), 0.8);
      paving.add(new THREE.CylinderGeometry(r - 5.5, r - 5.5, 7, 28), "#FBF1DA", place(p.x, 3.7, p.y), 1);
    }
    this.raise(paving, undefined, false);
    this.raise(kerbs, undefined, false);
  }

  // Slow rippling water shared by lake, river and sea
  private makeWater(): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      uniforms: { time: { value: 0 } },
      vertexShader: `
        varying vec2 at;
        void main() {
          vec4 p = modelMatrix * vec4(position, 1.0);
          at = p.xz;
          gl_Position = projectionMatrix * viewMatrix * p;
        }`,
      fragmentShader: `
        varying vec2 at;
        uniform float time;
        float wave(vec2 p, float s) {
          return sin(p.x * 0.031 * s + time * 0.7 + sin(p.y * 0.021 * s + time * 0.4) * 2.0) * sin(p.y * 0.037 * s - time * 0.5 + sin(p.x * 0.017 * s) * 2.0);
        }
        void main() {
          float w = wave(at, 1.0) + 0.5 * wave(at.yx + 40.0, 2.3);
          vec3 deep = vec3(0.10, 0.44, 0.54);
          vec3 mid = vec3(0.16, 0.58, 0.66);
          vec3 light = vec3(0.42, 0.79, 0.80);
          vec3 c = mix(deep, mid, smoothstep(-0.9, 0.2, w));
          c = mix(c, light, smoothstep(0.78, 0.84, w) * 0.75);
          c = mix(c, vec3(0.80, 0.95, 0.94), smoothstep(1.16, 1.24, w) * 0.45);
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
  }

  private pool(points: Array<[number, number]>, y: number): void {
    const shape = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)));
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), this.water);
    mesh.position.y = y;
    this.scene.add(mesh);
  }

  // Lake in the north-west blocks, the western river and the eastern sea
  private layWaterside(): void {
    const shrink = (pts: Array<[number, number]>, cx: number, cz: number, by: number): Array<[number, number]> =>
      pts.map(([x, z]) => {
        const d = Math.hypot(x - cx, z - cz) || 1;
        return [x - ((x - cx) / d) * by, z - ((z - cz) / d) * by];
      });
    const pond = (gx: number, gy: number, rx: number, ry: number, seed: number) => {
      const c = v5Ground(gx, gy);
      const bank = this.blob(c.x, c.y, rx * U, ry * U, seed, 0.03);
      this.slab(bank, 5, "#BDB29A");
      this.pool(shrink(bank, c.x, c.y, 9), 5.4);
    };
    pond(2.02, 1.52, 1.46, 0.98, 4);
    pond(5.95, 1.98, 1.42, 1.42, 9);
    pond(11.55, 1.55, 0.62, 0.5, 14);
    // River along the docks, and the open sea beyond the east wall
    const w = v5Ground(-2.15, 0).x;
    const river = (inset: number): Array<[number, number]> => {
      const east: Array<[number, number]> = [];
      const west: Array<[number, number]> = [];
      for (let i = 0; i <= 60; i++) {
        const z = -3000 + i * 130;
        const bend = Math.pow(Math.max(0, Math.abs(z - V5_HEIGHT / 2) - 760) / 900, 2) * 420;
        east.push([w - inset - bend * (z < 800 ? 1 : 0.5) + Math.sin(i * 1.1) * 7, z]);
        west.unshift([w - 560 + inset - bend + Math.sin(i * 0.8) * 40, z]);
      }
      return [...east, ...west];
    };
    this.slab(river(-12), 3, "#EBD9A4");
    this.pool(river(12), 3.4);
    // Two curling shores instead of a square bay
    const sea = v5Ground(14.75, 3.6);
    const shore = (inset: number): Array<[number, number]> => {
      const line: Array<[number, number]> = [];
      for (let i = 0; i <= 30; i++) {
        const t = i / 30;
        line.push([sea.x + inset - 700 * Math.pow(Math.max(0, 0.5 - t) * 2, 2) + Math.sin(i * 0.9) * 9, -2600 + t * (sea.y + 2600 - 60)]);
      }
      for (let i = 1; i <= 30; i++) line.push([sea.x + 70 + i * 140, sea.y - inset + Math.sin(i * 0.7) * 34 - i * i * 0.9]);
      line.push([sea.x + 4300, -2600]);
      return line;
    };
    this.slab(shore(-14), 3, "#EBD9A4");
    this.pool(shore(14), 3.4);
    const isle = v5Ground(15.9, 0.05);
    this.slab(this.blob(isle.x, isle.y, 1.32 * U, 1.75 * U, 21, 0.05), 6, "#EBD9A4");
    this.slab(this.blob(isle.x, isle.y, 1.14 * U, 1.55 * U, 21, 0.05), 8, "#8FC46A");
    const crag = v5Ground(15.95, 7.1);
    this.slab(this.blob(crag.x, crag.y, 1.42 * U, 2.75 * U, 33, 0.05), 5, "#6D6258");
    this.slab(this.blob(crag.x, crag.y, 1.26 * U, 2.55 * U, 33, 0.05), 6.5, "#83756A");

    // Causeway parapets and piers across the lake
    const bridge = new Pile();
    const from = v5Ground(4, 0.55);
    const to = v5Ground(4, 3.4);
    for (const s of [-1, 1]) {
      const x = from.x + s * 50;
      bridge.box(5, 5, to.y - from.y, x, 16, (from.y + to.y) / 2, RAIL);
      for (let z = from.y; z <= to.y + 1; z += (to.y - from.y) / 11) {
        bridge.box(8, 23, 8, x, 0, z, "#E8E2D3");
        bridge.ball(4.6, x, 25, z, "#F7F2E6");
      }
    }
    this.raise(bridge);

    // Lily pads, lotus and boats
    const pads = new Pile();
    const rnd = dice(18);
    for (const [gx, gy, r] of [[1.2, 1.1, 0.4], [2.9, 2.0, 0.4], [5.2, 1.2, 0.5], [6.8, 2.7, 0.45], [11.5, 1.5, 0.3]] as const) {
      const c = v5Ground(gx, gy);
      for (let i = 0; i < 9; i++) {
        const x = c.x + (rnd() - 0.5) * 2 * r * U;
        const z = c.y + (rnd() - 0.5) * 2 * r * U;
        pads.add(new THREE.CylinderGeometry(7 + rnd() * 5, 7, 1.4, 10, 1, false, 0, 5.6), i % 2 ? "#4E9A58" : "#6BB267", place(x, 7, z, rnd() * 6), 1);
        if (i % 3 === 0) for (let k = 0; k < 6; k++) pads.add(new THREE.ConeGeometry(3, 11, 4), k % 2 ? "#F7A9C4" : "#FBD0DE", place(x + Math.cos(k) * 3.4, 12, z + Math.sin(k) * 3.4, -k).multiply(new THREE.Matrix4().makeRotationZ(-0.45)));
      }
    }
    this.raise(pads, undefined, false);
    const boat = riverBoat();
    for (const [gx, gy, turn] of [[5.4, 2.55, 0.9], [2.4, 1.3, 2.2], [-2.75, 2.2, 0.1], [-3.3, 5.6, -0.15], [-2.8, 8.2, 0.2], [18.1, 0.8, 0.6], [17.7, -2.1, 2.4]] as const) {
      const p = v5Ground(gx, gy);
      this.boats.push(this.raise(boat, place(p.x, 3, p.y, turn, 1.15), false));
    }
    // Timber docks on the river
    const dock = new Pile();
    for (const gy of [1, 3, 5, 7]) {
      const p = v5Ground(-2.25, gy);
      for (let i = 0; i < 9; i++) dock.box(13, 3.4, 58, p.x - 52 + i * 14, 9, p.y, i % 2 ? "#A9774A" : "#B98755");
      for (const z of [-26, 26]) for (const x of [-52, -10]) dock.post(3, 22, p.x + x, 0, p.y + z, "#6B4A30", 6);
      dock.box(18, 16, 18, p.x + 40, 11, p.y - 12, "#B98755");
      dock.box(15, 14, 15, p.x + 42, 11, p.y + 12, "#A9774A");
    }
    this.raise(dock);
  }

  // One building beside each rule tile, facing its street
  private raiseLandmarks(): void {
    const make: Partial<Record<NodeKind, () => Pile>> = {
      shop: shopHouse,
      bank: bankHouse,
      minigame: arenaStage,
      shrine: () => shrinePavilion(),
      trap: trapDen,
      start: () => archway("#C9402F", "#B5382B", 100),
    };
    for (const stop of v5Stops()) {
      const spot = v5PlotAnchor(stop.id);
      const front = v5LotFacing(stop.id);
      const build = make[stop.type];
      if (!spot || !front || !build) continue;
      const pile = build();
      this.landmarks.set(stop.id, { group: this.raise(pile, place(spot.x, 0, spot.y, Math.atan2(front.x, front.y))), height: heightOf(pile) });
    }
    // Lake stops stand on the causeway, so their buildings rise from the water beside it
    const waterside: Array<[string, Pile, number, number, number]> = [
      ["湖心亭", archway("#4C9AD8", "#F1EBDD", 92), 4.98, 1.0, -Math.PI / 2],
      ["仙人坛", shrinePavilion("#4FB3A2"), 3.02, 1.9, Math.PI / 2],
      ["九曲桥畔", arenaStage(), 5.0, 2.95, -Math.PI / 2],
    ];
    const plinths = new Pile();
    for (const [name, pile, gx, gy, turn] of waterside) {
      const stop = v5Stops().find((entry) => entry.name === name)!;
      const p = v5Ground(gx, gy);
      plinths.box(118, 9, 112, p.x, 0, p.y, "#CFC6B4");
      this.landmarks.set(stop.id, { group: this.raise(pile, place(p.x, 7, p.y, turn, 0.92)), height: heightOf(pile) });
    }
    this.raise(plinths);
    const jail = v5Ground(-0.86, 9.86);
    const jailStop = v5Stops().find((stop) => stop.type === "jail")!;
    const cells = jailHouse();
    this.landmarks.set(jailStop.id, { group: this.raise(cells, place(jail.x, 0, jail.y, (Math.PI * 3) / 4)), height: heightOf(cells) });
  }

  // Walls, gate and the big sights that fill the middle of each block
  private raiseCentrepieces(): void {
    const wall = new Pile();
    const course = (x0: number, z0: number, x1: number, z1: number) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const flat = z0 === z1;
      wall.box(flat ? len : 26, 40, flat ? 26 : len, (x0 + x1) / 2, 0, (z0 + z1) / 2, "#A6A9A6");
      wall.box(flat ? len : 30, 3, flat ? 30 : len, (x0 + x1) / 2, 20, (z0 + z1) / 2, "#8E9293");
      const n = Math.round(len / 27);
      for (let i = 0; i < n; i++) {
        const o = -len / 2 + (i + 0.5) * (len / n);
        for (const s of [-1, 1]) wall.box(flat ? 15 : 6, 10, flat ? 6 : 15, (x0 + x1) / 2 + (flat ? o : s * 10), 40, (z0 + z1) / 2 + (flat ? s * 10 : o), "#BCC0BD");
      }
    };
    const sw = v5Ground(-1.75, 10.75);
    const se = v5Ground(14.62, 10.75);
    const gate = v5Ground(6, 10.75);
    const ne = v5Ground(14.62, -1.75);
    course(sw.x, sw.y, gate.x - 130, sw.y);
    course(gate.x + 130, sw.y, se.x, sw.y);
    course(ne.x, ne.y, se.x, v5Ground(0, 4.6).y);
    course(se.x, v5Ground(0, 9.4).y, se.x, se.y);
    course(sw.x, ne.y, ne.x, ne.y);
    for (const [x, z] of [[sw.x, sw.y], [se.x, se.y], [ne.x, ne.y], [sw.x, ne.y]] as const) {
      wall.box(74, 58, 74, x, 0, z, "#9A9E9D");
      for (let i = -2; i <= 2; i++) for (const s of [-1, 1]) {
        wall.box(10, 11, 7, x + i * 15.6, 58, z + s * 33, "#BCC0BD");
        wall.box(7, 11, 10, x + s * 33, 58, z + i * 15.6, "#BCC0BD");
      }
      wall.merge(gardenPavilion("#46566B"), place(x, 58, z, 0, 0.8));
    }
    this.raise(wall);
    this.raiseSight("gate", cityGate(), 6, 10.75, 135);

    const at = (gx: number, gy: number, turn = 0, scale = 1) => {
      const p = v5Ground(gx, gy);
      return place(p.x, 0, p.y, turn, scale);
    };
    const court = (gx: number, gy: number, w: number, d: number, tone: string, edge: string) => {
      const p = v5Ground(gx, gy);
      const pad = new Pile();
      pad.box(w * U, 2.6, d * U, p.x, 0, p.y, edge, 0, 1);
      const cols = Math.round((w * U) / 34);
      const rows = Math.round((d * U) / 34);
      for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
        pad.box((w * U - 14) / cols - 1.5, 3.4, (d * U - 14) / rows - 1.5, p.x - (w * U - 14) / 2 + (i + 0.5) * ((w * U - 14) / cols), 0, p.y - (d * U - 14) / 2 + (j + 0.5) * ((d * U - 14) / rows), (i + j) % 2 ? tone : tint(tone, 0.03), 0, 1);
      }
      this.raise(pad, undefined, false);
    };
    // 钟楼 square
    court(6.5, 7.05, 3.5, 2.7, "#DCCFB2", "#A7977A");
    this.raiseSight("bell", bellTower(), 6.5, 7.0, 92, 0.92);
    const stalls = ["#E8453C", "#2E86DE", "#F4B400", "#27AE60", "#E58FB0", "#8E4CB8"];
    [[5.1, 6.05], [5.1, 7.0], [5.1, 7.95], [7.9, 6.05], [7.9, 7.0], [7.9, 7.95]].forEach(([gx, gy], i) => this.raise(marketStall(stalls[i]!), at(gx!, gy!, i < 3 ? Math.PI / 2 : -Math.PI / 2, 1.1)));
    // Temple quarter
    court(1.5, 6.5, 2.0, 3.0, "#D6D2C4", "#9FA39A");
    this.raiseSight("pagoda", templePagoda(), 1.5, 6.25, 66, 0.95);
    this.raise(archway("#C9402F", "#B5382B", 92), at(1.5, 7.75));
    // Scholars' garden
    this.raise(gardenPavilion("#C94F7C"), at(10.35, 1.45, 0.3, 1.1));
    // Parade ground
    court(11.5, 6.6, 1.9, 3.3, "#E6CB94", "#B58E55");
    const drill = new Pile();
    for (let i = 0; i < 6; i++) {
      const x = i % 2 ? 62 : -62;
      const z = -140 + Math.floor(i / 2) * 138;
      drill.post(2.4, 78, x, 0, z, RED_POLE);
      drill.box(30, 36, 1.8, x + 16, 40, z, i % 2 ? "#2E6FB0" : "#C9402F");
      drill.box(12, 12, 2.6, x + 16, 52, z, "#FFF0D0");
    }
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Matrix4().makeTranslation(-44 + i * 44, 34, -168).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
      drill.add(new THREE.CylinderGeometry(16, 16, 4, 18), "#FFF3D2", m.clone(), 1);
      drill.add(new THREE.CylinderGeometry(10, 10, 5, 18), "#E8453C", m.clone(), 1);
      drill.add(new THREE.CylinderGeometry(4, 4, 6, 12), "#F2BE3E", m, 1);
      drill.box(3, 26, 3, -44 + i * 44, 0, -170, "#7A4A2A");
    }
    for (const x of [-52, 52]) {
      drill.add(new THREE.ConeGeometry(44, 54, 6), "#F1E4C6", place(x, 27, 150, 0.3), 0.8);
      drill.add(new THREE.ConeGeometry(17, 21, 6), "#C9402F", place(x, 46, 150, 0.3), 0.9);
    }
    this.raise(drill, at(11.5, 6.6));

    // 侠客岛 pavilion and 恶人谷 crags
    this.raise(archway("#4C9AD8", "#F1EBDD", 96), at(15.85, -1.25, 0.2, 0.8));
    this.raise(gardenPavilion("#3FA7C9"), at(15.85, 0.15, 0, 0.95));
    const crags = new Pile();
    const rnd = dice(91);
    for (let i = 0; i < 34; i++) {
      const a = (i / 34) * Math.PI * 2;
      const h = 50 + rnd() * 80;
      const c = v5Ground(15.95 + Math.cos(a) * 1.32, 7.1 + Math.sin(a) * 2.62);
      // Low rocks on the town side keep the path in view
      const low = Math.cos(a) < -0.2 ? 0.4 : 0.8;
      crags.add(new THREE.ConeGeometry(24 + rnd() * 16, h * low, 5), i % 3 ? "#6E6378" : "#574D62", place(c.x, (h * low) / 2, c.y, rnd() * 6), 0.72);
    }
    this.raise(crags);
    // Walkways through both side zones
    const path = new Pile();
    for (const ids of [["E0", "E1", "E2", "E3", "E4", "E5"], ["H0", "H1", "H2", "H3"]]) for (let i = 0; i < ids.length - 1; i++) {
      const a = v5WorldPoint(ids[i]!)!;
      const b = v5WorldPoint(ids[i + 1]!)!;
      const turn = Math.atan2(b.x - a.x, b.y - a.y);
      path.box(30, 8.6, Math.hypot(b.x - a.x, b.y - a.y), (a.x + b.x) / 2, 0, (a.y + b.y) / 2, ids[0] === "E0" ? "#A79482" : "#E7D6A8", turn, 1);
    }
    this.raise(path, undefined, false);
  }

  // Trees, bamboo, lamps and rocks wherever there is spare ground
  private plantTown(): void {
    const rnd = dice(2024);
    const taken: Array<{ x: number; y: number; r: number }> = [];
    for (const stop of v5Stops()) {
      const lot = v5PlotAnchor(stop.id);
      if (lot) taken.push({ x: lot.x, y: lot.y, r: 74 });
    }
    const block = (gx: number, gy: number, r: number) => {
      const p = v5Ground(gx, gy);
      taken.push({ x: p.x, y: p.y, r: r * U });
    };
    block(-0.86, 9.86, 0.75);
    block(6, 10.75, 1.15);
    block(10.35, 1.45, 0.45);
    const free = (x: number, y: number, r: number): boolean => {
      const gx = (x - v5Ground(0, 0).x) / U;
      const gy = (y - v5Ground(0, 0).y) / U;
      if (gx > -0.5 && gx < 13.5) for (const row of V5_ROWS) if (Math.abs(gy - row) < 0.46 + r / U) return false;
      if (gy > -0.5 && gy < 9.5) for (const col of V5_COLS) if (Math.abs(gx - col) < 0.46 + r / U) return false;
      if (gx > 0.4 && gx < 3.6 && gy > 0.42 && gy < 2.62) return false;
      if (gx > 4.4 && gx < 7.5 && gy > 0.4 && gy < 3.55) return false;
      if (gx > 10.8 && gx < 12.3 && gy > 0.95 && gy < 2.15) return false;
      if (gx > 4.65 && gx < 8.35 && gy > 5.6 && gy < 8.5) return false;
      if (gx > 0.4 && gx < 2.6 && gy > 4.9 && gy < 8.1) return false;
      if (gx > 10.5 && gx < 12.5 && gy > 4.85 && gy < 8.4) return false;
      return taken.every((spot) => Math.hypot(spot.x - x, spot.y - y) > spot.r + r);
    };
    const groups: Record<string, THREE.Matrix4[]> = { peach: [], leaf: [], pine: [], willow: [], bamboo: [], rock: [], cherry: [] };
    const drop = (kind: string, gx: number, gy: number, size: number, r = 14) => {
      const p = v5Ground(gx, gy);
      if (!free(p.x, p.y, r)) return;
      groups[kind]!.push(place(p.x, 0, p.y, rnd() * 6.28, size));
      taken.push({ x: p.x, y: p.y, r: r * 0.9 });
    };
    // Inside the walls: small trees, kept low so they never hide the street
    for (let i = 0; i < 900; i++) {
      const gx = -1.5 + rnd() * 15.9;
      const gy = -1.5 + rnd() * 12;
      const nearLake = gx > 0 && gx < 8 && gy < 4;
      const kind = nearLake ? (rnd() < 0.6 ? "willow" : "peach") : gx > 9.3 && gy < 4 ? (rnd() < 0.5 ? "bamboo" : "cherry") : ["leaf", "peach", "pine", "leaf", "rock"][Math.floor(rnd() * 5)]!;
      drop(kind, gx, gy, 0.62 + rnd() * 0.3);
    }
    // Woods outside the north and south walls
    for (let i = 0; i < 520; i++) {
      const north = rnd() < 0.55;
      const gx = -2 + rnd() * 16.4;
      const gy = north ? -2.3 - rnd() * 5.5 : 11.4 + rnd() * 5.5;
      drop(rnd() < 0.55 ? "pine" : rnd() < 0.5 ? "leaf" : "peach", gx, gy, 0.95 + rnd() * 0.75, 20);
    }
    for (const [gx, gy] of [[15.0, -0.2], [16.75, 0.2], [15.1, 1.45], [16.6, 1.35], [16.6, -1.2], [15.0, -1.3]] as const) {
      const p = v5Ground(gx, gy);
      groups.peach!.push(place(p.x, 6, p.y, rnd() * 6, 0.8));
    }
    this.scatter(roundTree("#F5A3BE", 5, true), groups.peach!);
    this.scatter(roundTree("#FBCBD9", 8, true), groups.cherry!);
    this.scatter(roundTree("#5FA64A", 3), groups.leaf!);
    this.scatter(pineTree(), groups.pine!);
    this.scatter(willowTree(), groups.willow!);
    this.scatter(bambooClump(), groups.bamboo!);
    this.scatter(boulder("#9B9A92", 2), groups.rock!);
    // Lamps at the corners of every crossing
    const lamps: THREE.Matrix4[] = [];
    for (const gx of V5_COLS) for (const gy of V5_ROWS) for (const [sx, sy, turn] of [[-1, -1, -Math.PI / 4], [1, 1, (Math.PI * 3) / 4]] as const) {
      const p = v5Ground(gx + sx * 0.47, gy + sy * 0.47);
      lamps.push(place(p.x, 0, p.y, turn, 1.1));
    }
    this.scatter(streetLantern(), lamps, 1.2);
  }

  // Ink-wash mountains closing the view on every side
  private raiseHills(): void {
    const hills = new Pile();
    const rnd = dice(404);
    const c = { x: V5_WIDTH / 2, y: V5_HEIGHT / 2 };
    for (let i = 0; i < 46; i++) {
      const a = (i / 46) * Math.PI * 2 + rnd() * 0.1;
      const far = 2350 + rnd() * 900;
      const h = 380 + rnd() * 560;
      hills.add(new THREE.ConeGeometry(260 + rnd() * 240, h, 7, 3), ["#7FA795", "#8FB5A3", "#6F988B"][i % 3]!, place(c.x + Math.cos(a) * far * 1.15, h / 2 - 20, c.y + Math.sin(a) * far, rnd() * 6), 1.25);
    }
    this.raise(hills, undefined, false);
  }

  // Square-holed copper coin standing on its edge
  private coinShape(): THREE.BufferGeometry {
    const shape = new THREE.Shape();
    shape.absarc(0, 0, 12, 0, Math.PI * 2, false);
    const hole = new THREE.Path();
    hole.moveTo(-4, -4);
    hole.lineTo(-4, 4);
    hole.lineTo(4, 4);
    hole.lineTo(4, -4);
    hole.closePath();
    shape.holes.push(hole);
    return new Pile()
      .add(new THREE.ExtrudeGeometry(shape, { depth: 3.4, bevelEnabled: false, curveSegments: 9 }).translate(0, 0, -1.7), "#F0A23C", undefined, 0.8)
      .add(new THREE.TorusGeometry(11, 1.5, 4, 18), "#FFD27A", undefined, 0.9)
      .build();
  }

  // Drifting blossom across the whole town
  private makePetals(): THREE.Points {
    const rnd = dice(6);
    const n = 420;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) pos.set([rnd() * V5_WIDTH, rnd() * 260, rnd() * V5_HEIGHT], i * 3);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { time: { value: 0 }, size: { value: 8 } },
      vertexShader: `
        uniform float time;
        uniform float size;
        varying float spin;
        void main() {
          vec3 p = position;
          float t = time * 16.0 + position.x;
          p.y = 260.0 - mod(260.0 - position.y + t, 260.0);
          p.x += sin(time * 0.8 + position.z) * 26.0 + (260.0 - p.y) * 0.35;
          p.z += cos(time * 0.6 + position.x) * 20.0;
          spin = time * 2.0 + position.x;
          vec4 v = viewMatrix * vec4(p, 1.0);
          gl_PointSize = size * projectionMatrix[1][1] * 420.0 / -v.z;
          gl_Position = projectionMatrix * v;
        }`,
      fragmentShader: `
        varying float spin;
        void main() {
          vec2 q = gl_PointCoord - 0.5;
          float c = cos(spin), s = sin(spin);
          q = vec2(q.x * c - q.y * s, (q.x * s + q.y * c) * 2.1);
          if (length(q) > 0.46) discard;
          gl_FragColor = vec4(1.0, 0.72, 0.82, 0.9);
        }`,
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    this.scene.add(points);
    return points;
  }

  // ---------------------------------------------------------------- tile faces

  // One readable face per tile, always turned toward the viewer
  private layTileFaces(): THREE.Mesh {
    this.faceIds = MAP_V2.filter((node) => v5WorldPoint(node.id)).map((node) => node.id);
    const geometry = new THREE.BufferGeometry();
    const n = this.faceIds.length;
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 12), 3));
    const uv = new Float32Array(n * 8);
    const index: number[] = [];
    const rows = this.atlas.height / CELL;
    for (let i = 0; i < n; i++) {
      const u0 = (i % ATLAS_COLS) / ATLAS_COLS;
      const v1 = 1 - Math.floor(i / ATLAS_COLS) / rows;
      const u1 = u0 + 1 / ATLAS_COLS;
      const v0 = v1 - 1 / rows;
      uv.set([u0, v1, u1, v1, u0, v0, u1, v0], i * 8);
      index.push(i * 4, i * 4 + 2, i * 4 + 1, i * 4 + 1, i * 4 + 2, i * 4 + 3);
    }
    geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    geometry.setIndex(index);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: this.atlasTexture, transparent: true, polygonOffset: true, polygonOffsetFactor: -2 }));
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    return mesh;
  }

  // Swing the tile faces round with the camera
  private turnFaces(yaw: number): void {
    if (Math.abs(yaw - this.faceYaw) < 0.002) return;
    this.faceYaw = yaw;
    const at = this.faces.geometry.getAttribute("position") as THREE.BufferAttribute;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    this.faceIds.forEach((id, i) => {
      const p = v5WorldPoint(id)!;
      const r = nodeById(id).type === "crossroads" ? 27 : 35.5;
      [[-r, -r], [r, -r], [-r, r], [r, r]].forEach(([x, z], k) => at.setXYZ(i * 4 + k, p.x + x! * c + z! * s, 7.7, p.y - x! * s + z! * c));
    });
    at.needsUpdate = true;
  }

  // Repaint any tile whose owner or level changed
  private paintFaces(plots: Map<string, PlotLook>): void {
    const ctx = this.atlas.getContext("2d")!;
    let changed = false;
    this.faceIds.forEach((id, i) => {
      const plot = plots.get(id);
      const look = plot ? plot.owner + ":" + plot.level + ":" + (plot.price ?? "") : "x";
      if (this.faceLook.get(id) === look) return;
      this.faceLook.set(id, look);
      changed = true;
      const node = nodeById(id);
      const x = (i % ATLAS_COLS) * CELL;
      const y = Math.floor(i / ATLAS_COLS) * CELL;
      ctx.save();
      ctx.clearRect(x, y, CELL, CELL);
      ctx.translate(x + CELL / 2, y + CELL / 2);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const kind = KIND_FACE[node.type];
      if (plot && plot.owner !== null) {
        disc(ctx, 62, SEAT_COLOR[plot.owner]!);
        ctx.fillStyle = "#FFFDF2";
        ctx.strokeStyle = "rgba(43, 30, 23, 0.85)";
        ctx.lineWidth = 9;
        ctx.lineJoin = "round";
        ctx.font = wuxiaFont(62);
        const glyph = LEVEL_GLYPH[Math.min(4, plot.level)] ?? "地";
        ctx.strokeText(glyph, 0, -8);
        ctx.fillText(glyph, 0, -8);
        for (let k = 0; k < 4; k++) {
          ctx.beginPath();
          ctx.arc(-27 + k * 18, 40, 6.5, 0, Math.PI * 2);
          ctx.fillStyle = k < plot.level ? "#FFE66B" : "rgba(43, 30, 23, 0.45)";
          ctx.fill();
        }
      } else if (plot) {
        ctx.fillStyle = "#2B1E17";
        ctx.font = wuxiaFont(44);
        ctx.fillText(String(plot.price ?? node.basePrice ?? ""), 0, -6);
        ctx.font = wuxiaFont(24);
        ctx.fillStyle = tint(V5_DISTRICT_COLOR[node.district!], -0.12);
        ctx.fillText("待售", 0, 32);
      } else if (kind) {
        // Cream face and coloured sign: a filled disc always means an owned plot
        disc(ctx, 62, "#FBF1DA");
        ctx.fillStyle = kind.color;
        ctx.font = wuxiaFont(78);
        ctx.fillText(kind.glyph, 0, 3);
      } else {
        // Crossing: a plain compass star
        ctx.fillStyle = "#B7A078";
        for (let k = 0; k < 4; k++) {
          ctx.rotate(Math.PI / 2);
          ctx.beginPath();
          ctx.moveTo(0, -46);
          ctx.lineTo(12, -12);
          ctx.lineTo(-12, -12);
          ctx.fill();
        }
      }
      ctx.restore();
    });
    if (changed) this.atlasTexture.needsUpdate = true;
  }

  // ---------------------------------------------------------------- live state

  // Shared shape for an owner and level, or an unsold plot in its street colour
  private plotShape(look: PlotLook): { body: THREE.BufferGeometry; height: number } {
    const node = nodeById(look.nodeId);
    const key = look.owner === null ? "sale:" + node.district : look.owner + ":" + look.level;
    const known = this.plotGeo.get(key);
    if (known) return known;
    const size = LOT_SIZE * U;
    const color = look.owner === null ? V5_DISTRICT_COLOR[node.district!] : SEAT_COLOR[look.owner]!;
    const pile = plotPad(color, look.owner !== null, size);
    pile.merge(look.owner === null ? plotForSale(color) : plotBuilding(look.owner, look.level), place(0, 4, 0, 0, look.owner === null ? 1 : 0.95));
    const made = { body: pile.build(), height: heightOf(pile) };
    this.plotGeo.set(key, made);
    return made;
  }

  // Match every plot to the presented owners and levels
  syncPlots(looks: PlotLook[], time: number, instant: boolean): void {
    const byId = new Map(looks.map((look) => [look.nodeId, look]));
    for (const look of looks) {
      const key = look.owner + ":" + look.level;
      let plot = this.plots.get(look.nodeId);
      if (plot?.look === key) continue;
      const spot = v5PlotAnchor(look.nodeId);
      const front = v5LotFacing(look.nodeId);
      if (!spot || !front) continue;
      const shape = this.plotShape(look);
      if (!plot) {
        const group = new THREE.Group();
        const body = new THREE.Mesh(shape.body, this.solid);
        body.castShadow = true;
        body.receiveShadow = true;
        group.add(body, new THREE.Mesh(shape.body, this.outline));
        group.applyMatrix4(place(spot.x, 0, spot.y, Math.atan2(front.x, front.y)));
        this.scene.add(group);
        plot = { look: key, group, height: shape.height, popAt: -9 };
        this.plots.set(look.nodeId, plot);
      } else {
        for (const child of plot.group.children) (child as THREE.Mesh).geometry = shape.body;
        plot.look = key;
        plot.height = shape.height;
        if (!instant) plot.popAt = time;
      }
      this.shadowDirty = true;
    }
    for (const plot of this.plots.values()) {
      const t = (time - plot.popAt) / 0.7;
      if (t < 0 || t > 1.2) continue;
      // Spring up out of the ground, overshoot, then settle
      const grow = t >= 1 ? 1 : 1 - Math.pow(2, -9 * t) * Math.cos(t * 9.5);
      plot.group.scale.set(1 + (1 - grow) * 0.25, Math.max(0.05, grow), 1 + (1 - grow) * 0.25);
      this.shadowDirty = true;
    }
    this.paintFaces(byId);
  }

  // Picture of one plot's building for the deed sheet, drawn between two frames
  picture(look: PlotLook): string {
    const key = (look.owner ?? nodeById(look.nodeId).district) + ":" + look.level;
    const kept = this.pictures.get(key);
    if (kept) return kept;
    const shape = this.plotShape(look);
    const stage = new THREE.Scene();
    stage.background = new THREE.Color("#BFE3E6");
    const sun = new THREE.DirectionalLight("#FFE9C2", 2.6);
    sun.position.set(-3, 5, 4);
    const lawn = new THREE.Mesh(new THREE.CircleGeometry(150, 40), new THREE.MeshBasicMaterial({ color: "#9CCB6B" }));
    lawn.rotation.x = -Math.PI / 2;
    lawn.position.y = -1;
    stage.add(new THREE.HemisphereLight("#FFF6E2", "#9DB787", 1.7), sun, lawn, new THREE.Mesh(shape.body, this.solid), new THREE.Mesh(shape.body, this.outline));
    const source = this.renderer.domElement;
    const cropW = Math.min(source.width, source.height * 1.6);
    const cropH = cropW / 1.6;
    const tall = Math.max(118, shape.height * 0.88 + 62);
    const half = { x: (tall * 1.6 * source.width) / cropW / 2, y: (tall * source.height) / cropH / 2 };
    const camera = new THREE.OrthographicCamera(-half.x, half.x, half.y, -half.y, 1, 2000);
    camera.position.set(420, 420, 620);
    camera.lookAt(0, shape.height * 0.42, 0);
    this.renderer.render(stage, camera);
    const card = document.createElement("canvas");
    card.width = 480;
    card.height = 300;
    card.getContext("2d")!.drawImage(source, (source.width - cropW) / 2, (source.height - cropH) / 2, cropW, cropH, 0, 0, 480, 300);
    const url = card.toDataURL("image/png");
    this.pictures.set(key, url);
    lawn.geometry.dispose();
    (lawn.material as THREE.Material).dispose();
    return url;
  }

  // Height of whatever stands beside a tile
  heightAt(nodeId: string): number {
    return this.plots.get(nodeId)?.height ?? this.landmarks.get(nodeId)?.height ?? 0;
  }

  // Everything tall enough to hide a hero
  obstacles(): Array<{ id: string; x: number; y: number; half: number; height: number }> {
    const beside = v5Stops().flatMap((stop) => {
      const lot = v5PlotAnchor(stop.id);
      const mark = this.landmarks.get(stop.id)?.group.position;
      if (!lot && !mark) return [];
      return [{ id: stop.id, x: lot?.x ?? mark!.x, y: lot?.y ?? mark!.z, half: 50, height: 0 }];
    });
    return [...beside, ...this.sights.map(({ id, x, y, half, height }) => ({ id, x, y, half, height }))];
  }

  // Raise one of the big sights and remember it for see-through
  private raiseSight(name: string, pile: Pile, gx: number, gy: number, half: number, scale = 1): void {
    const p = v5Ground(gx, gy);
    const group = this.raise(pile, place(p.x, 0, p.y, 0, scale));
    this.sights.push({ id: "big:" + name, x: p.x, y: p.y, half, height: heightOf(pile) * scale, group });
  }

  // Ghost the buildings that stand between the viewer and a hero
  fade(ids: Set<string>): void {
    const set = (group: THREE.Group, on: boolean) => {
      const [body, line] = group.children as THREE.Mesh[];
      if ((body!.material === this.glass) === on) return;
      body!.material = on ? this.glass : this.solid;
      line!.material = on ? this.shell : this.outline;
      // The shell goes after the solid town and before the glass
      line!.renderOrder = on ? 2 : 0;
      body!.renderOrder = on ? 3 : 0;
    };
    for (const [id, plot] of this.plots) set(plot.group, ids.has(id));
    for (const [id, mark] of this.landmarks) set(mark.group, ids.has(id));
    for (const sight of this.sights) set(sight.group, ids.has(sight.id));
  }

  // Spin the coins still lying on the road
  syncCoins(ids: Iterable<string>, time: number): void {
    let i = 0;
    for (const id of ids) {
      const p = v5WorldPoint(id);
      if (!p || i >= 90) continue;
      const m = place(p.x + 27, 21 + Math.sin(time * 2.6 + p.x) * 3, p.y - 27, time * 1.8 + p.y);
      this.coinMesh.setMatrixAt(i, m);
      this.coinInk.setMatrixAt(i, m);
      i++;
    }
    for (const mesh of [this.coinMesh, this.coinInk]) {
      mesh.count = i;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  // Scrolls, pouches and roadblocks as upright pictures
  syncThings(list: RoadThing[], time: number): void {
    const seen = new Set<string>();
    for (const thing of list) {
      const p = v5WorldPoint(thing.nodeId);
      if (!p) continue;
      seen.add(thing.key);
      let sprite = this.things.get(thing.key);
      if (!sprite) {
        const texture = new THREE.CanvasTexture(thing.image);
        texture.colorSpace = THREE.SRGBColorSpace;
        sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, alphaTest: 0.2 }));
        sprite.scale.set(thing.size, thing.size, 1);
        this.scene.add(sprite);
        this.things.set(thing.key, sprite);
      }
      sprite.position.set(p.x, 12 + thing.size * 0.5 + Math.sin(time * 3 + p.x) * 4, p.y);
    }
    for (const [key, sprite] of this.things) {
      if (seen.has(key)) continue;
      this.scene.remove(sprite);
      sprite.material.map?.dispose();
      sprite.material.dispose();
      this.things.delete(key);
    }
  }

  // Lower the sharpness when a device cannot keep up
  setQuality(ratio: number): void {
    const next = Math.min(window.devicePixelRatio || 1, 2) * ratio;
    if (Math.abs(next - this.pixelRatio) < 0.05) return;
    this.pixelRatio = next;
    this.sizeKey = "";
  }

  // Draw one frame from the board's camera
  render(view: TownView, time: number): void {
    const key = view.width + "x" + view.height;
    if (key !== this.sizeKey) {
      this.sizeKey = key;
      this.renderer.setPixelRatio(this.pixelRatio);
      this.renderer.setSize(view.width, view.height, false);
    }
    const dist = eyeDistance(view);
    const flat = dist * Math.cos(view.pitch);
    this.camera.position.set(view.x + Math.sin(view.yaw) * flat, dist * Math.sin(view.pitch), view.y + Math.cos(view.yaw) * flat);
    this.camera.lookAt(view.x, 0, view.y);
    this.camera.aspect = view.width / view.height;
    this.camera.near = Math.max(20, dist * 0.2);
    this.camera.far = dist + 6000;
    this.camera.updateProjectionMatrix();
    // Slide the picture so the look-at point clears the HUD
    this.camera.projectionMatrix.elements[8] = (-2 * view.shiftX) / view.width;
    this.camera.projectionMatrix.elements[9] = (2 * view.shiftY) / view.height;
    this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
    const fog = this.scene.fog as THREE.Fog;
    fog.near = dist + 1500;
    fog.far = dist + 5200;
    this.turnFaces(view.yaw);
    this.water.uniforms.time!.value = time;
    const petals = this.petals.material as THREE.ShaderMaterial;
    petals.uniforms.time!.value = time;
    petals.uniforms.size!.value = (9 * focalPx(view) * this.pixelRatio) / 420 / this.camera.projectionMatrix.elements[5]!;
    this.walkFolk(time);
    this.boats.forEach((boat, i) => {
      boat.position.y = 3 + Math.sin(time * 1.3 + i) * 1.6;
      boat.rotation.z = Math.sin(time * 0.9 + i * 2) * 0.035;
    });
    if (this.shadowDirty) {
      this.renderer.shadowMap.needsUpdate = true;
      this.shadowDirty = false;
    }
    this.renderer.render(this.scene, this.camera);
  }

  // Townsfolk stroll round the squares and never step on the road
  private raiseFolk(): void {
    const p = (gx: number, gy: number) => v5Ground(gx, gy);
    const loops: Array<{ x: number; y: number; rx: number; ry: number; n: number; pace: number }> = [
      { ...p(6.5, 7.02), rx: 1.02 * U, ry: 1.06 * U, n: 6, pace: 17 },
      { ...p(1.5, 6.5), rx: 0.82 * U, ry: 1.2 * U, n: 4, pace: 13 },
      { ...p(11.5, 6.6), rx: 0.4 * U, ry: 0.8 * U, n: 5, pace: 26 },
    ];
    loops.forEach((loop, l) => {
      for (let i = 0; i < loop.n; i++) {
        const group = this.raise(townFolk(l === 2 ? 4 : (i + l) % 4), undefined, false);
        this.folk.push({ group, loop, start: i / loop.n + (l === 2 ? 0 : 0.07 * (i % 2)), back: l !== 2 && i % 3 === 2 });
      }
    });
  }

  // Walk everyone along the rounded rectangle of their square
  private walkFolk(time: number): void {
    for (const one of this.folk) {
      const { loop, group } = one;
      const round = 4 * (loop.rx + loop.ry);
      const at = (d: number): [number, number] => {
        let s = ((d % round) + round) % round;
        for (const [ax, ay, dx, dy, len] of [[-1, -1, 1, 0, 2 * loop.rx], [1, -1, 0, 1, 2 * loop.ry], [1, 1, -1, 0, 2 * loop.rx], [-1, 1, 0, -1, 2 * loop.ry]] as const) {
          if (s <= len) return [loop.x + ax * loop.rx + dx * s, loop.y + ay * loop.ry + dy * s];
          s -= len;
        }
        return [loop.x, loop.y];
      };
      const way = one.back ? -1 : 1;
      const d = one.start * round + way * time * loop.pace;
      const [x, y] = at(d);
      const [nx, ny] = at(d + way * 9);
      const step = time * loop.pace * 0.42 + one.start * 20;
      group.position.set(x, 3.4 + Math.abs(Math.sin(step)) * 2.2, y);
      group.rotation.set(0, Math.atan2(nx - x, ny - y), Math.sin(step) * 0.07);
    }
  }

  // Free the graphics memory when the match closes
  dispose(): void {
    this.cast.dispose();
    this.scene.traverse((item) => {
      const mesh = item as THREE.Mesh;
      mesh.geometry?.dispose();
      const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
      for (const material of materials) {
        (material as THREE.MeshBasicMaterial).map?.dispose();
        material.dispose();
      }
    });
    this.renderer.dispose();
  }
}

const RAIL = "#D9D2C2";
const RED_POLE = "#8E2F24";

// Filled tile face
function disc(ctx: CanvasRenderingContext2D, r: number, color: string): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
}

// Tallest point of a pile
function heightOf(pile: Pile): number {
  const geometry = pile.build();
  geometry.computeBoundingBox();
  const high = geometry.boundingBox!.max.y;
  geometry.dispose();
  return high;
}
