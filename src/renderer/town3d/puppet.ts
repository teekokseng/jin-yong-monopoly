import * as THREE from "three";
import { HERO_ART, type Art, type ArtId, type Leg, type Loose, type P } from "./heroArt.ts";
import { clearPaper } from "./paperCut.ts";
import type { FigurePose, Gesture } from "./hero3d.ts";

// Height of a hero in the town, whatever the size of the painting
const TALL = 100;
const COLS = 24;
const ROWS = 32;

interface Sheet {
  open: THREE.CanvasTexture;
  shut: THREE.CanvasTexture | null;
  body: THREE.CanvasTexture | null;
  legs: THREE.CanvasTexture[];
  w: number;
  h: number;
}

const sheets = new Map<Art, Promise<Sheet>>();
const images = new Map<string, Promise<HTMLImageElement>>();

const soft = (from: number, to: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

// Walk like hand-drawn frames: rest on each key pose (stride, knee up, stride, knee up), then change quickly
const HELD = 0.5;
export function keyPose(gait: number): number {
  const at = Math.floor(gait + 0.5);
  const off = gait + 0.5 - at;
  return at - 1 + soft(0, 1 - HELD, off) * 0.88 + off * 0.12;
}

// How a blow is timed: a long gather, a snap, a long hold, then back
const STRIKE = { gather: 0.42, hold: 0.95, end: 1.12 };
const CALM = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const RECOIL = { flash: 0.12, hold: 0.55, end: 0.75 };

function load(url: string): Promise<HTMLImageElement> {
  let wait = images.get(url);
  if (!wait) {
    wait = new Promise((done, fail) => {
      const image = new Image();
      image.onload = () => done(image);
      image.onerror = () => fail(new Error("missing " + url));
      image.src = url;
    });
    images.set(url, wait);
  }
  return wait;
}

function sheetCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return { canvas, ctx: canvas.getContext("2d", { willReadFrequently: true })! };
}

// Texture with a thin ink line round the shape, like everything else in the town
function textureOf(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const { canvas: shade, ctx } = sheetCanvas(canvas.width, canvas.height);
  ctx.drawImage(canvas, 0, 0);
  ctx.globalCompositeOperation = "source-in";
  ctx.fillStyle = "#1d110b";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const inked = sheetCanvas(canvas.width, canvas.height);
  const wide = canvas.height / 230;
  for (let i = 0; i < 12; i++) inked.ctx.drawImage(shade, Math.cos((i * Math.PI) / 6) * wide, Math.sin((i * Math.PI) / 6) * wide);
  inked.ctx.drawImage(canvas, 0, 0);
  const texture = new THREE.CanvasTexture(inked.canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.premultiplyAlpha = true;
  return texture;
}

// Paint lids over open eyes, in the skin colour beside each one
function closeEyes(ctx: CanvasRenderingContext2D, eyes: NonNullable<Art["eyes"]>): void {
  for (const [x, y, rx, ry] of eyes) {
    const under = ctx.getImageData(Math.round(x - rx * 0.2), Math.round(y + ry + 4), 5, 3).data;
    let r = 0;
    let g = 0;
    let b = 0;
    for (let i = 0; i < under.length; i += 4) {
      r += under[i]!;
      g += under[i + 1]!;
      b += under[i + 2]!;
    }
    const n = under.length / 4;
    ctx.save();
    ctx.filter = "blur(1.2px)";
    ctx.fillStyle = `rgb(${r / n},${g / n},${b / n})`;
    ctx.beginPath();
    ctx.ellipse(x, y, rx + 1.5, ry + 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = "#2a1812";
    ctx.lineCap = "round";
    ctx.lineWidth = Math.max(2.6, rx * 0.24);
    ctx.beginPath();
    ctx.ellipse(x, y - ry * 0.05, rx * 0.95, ry * 0.42, 0, Math.PI * 0.08, Math.PI * 0.92);
    ctx.stroke();
  }
}

function trace(ctx: CanvasRenderingContext2D, points: P[]): void {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

// Drop loose crumbs left when a leg is cut away from the robe
function sweepCrumbs(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const image = ctx.getImageData(0, 0, w, h);
  const d = image.data;
  const part = new Int32Array(w * h);
  const sizes = [0];
  for (let s = 0; s < part.length; s++) {
    if (part[s] || d[s * 4 + 3]! < 40) continue;
    const mark = sizes.length;
    let size = 0;
    const queue = [s];
    part[s] = mark;
    while (queue.length) {
      const i = queue.pop()!;
      size += 1;
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= part.length || part[j] || d[j * 4 + 3]! < 40) continue;
        part[j] = mark;
        queue.push(j);
      }
    }
    sizes.push(size);
  }
  const most = Math.max(...sizes);
  for (let i = 0; i < part.length; i++) if (sizes[part[i]!]! < most * 0.02) d[i * 4 + 3] = 0;
  ctx.putImageData(image, 0, 0);
}

// Split a painting into body and legs once, and keep the pieces
function sheetOf(art: Art): Promise<Sheet> {
  let wait = sheets.get(art);
  if (!wait) {
    wait = load(art.url).then((image) => {
      const [sx, sy, w, h] = art.cell ?? [0, 0, image.naturalWidth, image.naturalHeight];
      const whole = sheetCanvas(w, h);
      whole.ctx.drawImage(image, sx, sy, w, h, 0, 0, w, h);
      if (art.holes) clearPaper(whole.ctx, w, h, art.holes);
      let shut: THREE.CanvasTexture | null = null;
      if (art.eyes) {
        const lids = sheetCanvas(w, h);
        lids.ctx.drawImage(whole.canvas, 0, 0);
        closeEyes(lids.ctx, art.eyes);
        shut = textureOf(lids.canvas);
      }
      const legs: THREE.CanvasTexture[] = [];
      let body: THREE.CanvasTexture | null = null;
      if (art.legs) {
        const rest = sheetCanvas(w, h);
        rest.ctx.drawImage(whole.canvas, 0, 0);
        for (const one of art.legs) {
          const piece = sheetCanvas(w, h);
          piece.ctx.save();
          trace(piece.ctx, one.cut);
          piece.ctx.clip();
          piece.ctx.drawImage(whole.canvas, 0, 0);
          piece.ctx.restore();
          // The leg carries on up under the robe, so nothing opens when it swings
          const limb = sheetCanvas(w, h);
          const high = Math.min(...one.cut.map((p) => p[1]));
          const rise = (high - one.hip[1]) * 1.1;
          const steps = Math.max(4, Math.round(rise / 2));
          for (let i = steps; i > 0; i--) {
            const t = i / steps;
            limb.ctx.save();
            limb.ctx.beginPath();
            limb.ctx.rect(0, 0, w, one.knee[1] + 4 - rise * t);
            limb.ctx.clip();
            limb.ctx.drawImage(piece.canvas, (one.hip[0] - one.knee[0]) * t * 0.7, -rise * t);
            limb.ctx.restore();
          }
          limb.ctx.drawImage(piece.canvas, 0, 0);
          legs.push(textureOf(limb.canvas));
          rest.ctx.save();
          rest.ctx.globalCompositeOperation = "destination-out";
          trace(rest.ctx, one.cut);
          rest.ctx.fill();
          rest.ctx.lineWidth = h / 110;
          rest.ctx.lineJoin = "round";
          rest.ctx.stroke();
          rest.ctx.restore();
        }
        sweepCrumbs(rest.ctx, w, h);
        body = textureOf(rest.canvas);
      }
      return { open: textureOf(whole.canvas), shut, body, legs, w, h };
    });
    sheets.set(art, wait);
  }
  return wait;
}

// Get every painting of a hero ready ahead of the first step
export function warmHero(id: ArtId): void {
  for (const art of Object.values(HERO_ART[id]) as Art[]) void sheetOf(art).catch(() => undefined);
}

function clothMaterial(ghost: boolean, flash: { value: number }): THREE.MeshBasicMaterial {
  const cloth = new THREE.MeshBasicMaterial({ transparent: true, premultipliedAlpha: true, side: THREE.DoubleSide, alphaTest: 0.02, depthWrite: true, fog: false, toneMapped: false, opacity: ghost ? 0.5 : 1 });
  // A blow turns the whole figure white for a moment
  cloth.onBeforeCompile = (shader) => {
    shader.uniforms.flash = flash;
    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", "uniform float flash;\nvoid main() {")
      .replace("#include <dithering_fragment>", "#include <dithering_fragment>\n  gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(gl_FragColor.a), flash);");
  };
  return cloth;
}

function shadowMaterial(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color: "#1c0f08", transparent: true, side: THREE.DoubleSide, alphaTest: 0.35, depthWrite: true, fog: false, toneMapped: false, opacity: 0.4 });
}

// Turn a point about another, clockwise on the page
function spin(p: [number, number], about: P, angle: number): void {
  if (!angle) return;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const x = p[0] - about[0];
  const y = p[1] - about[1];
  p[0] = about[0] + x * c - y * s;
  p[1] = about[1] + x * s + y * c;
}

// How far along a hanging piece a point is, and how firmly it belongs to it
function onLoose(p: P, one: Loose): { t: number; w: number } {
  const dx = one.b[0] - one.a[0];
  const dy = one.b[1] - one.a[1];
  const long = dx * dx + dy * dy;
  const t = Math.max(0, Math.min(1.05, ((p[0] - one.a[0]) * dx + (p[1] - one.a[1]) * dy) / long));
  const off = Math.hypot(p[0] - one.a[0] - dx * t, p[1] - one.a[1] - dy * t);
  return { t, w: soft(1.35, 0.7, off / one.r) };
}

interface Skin {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  // The same shape laid on the ground
  cast: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  at: Float32Array;
  holds: Float32Array;
}

// An original painting brought to life: it steps, breathes, blinks and lets its hair and robes swing
export class Puppet {
  readonly group = new THREE.Group();
  readonly shadow = new THREE.Group();
  private white = { value: 0 };
  private page = new THREE.Group();
  private body: Skin;
  private legs: Skin[];
  private art: Art | null = null;
  private sheet: Sheet | null = null;
  private flip = 1;
  private away = false;
  private swing = 0;
  private swingV = 0;
  private stepping = 0;
  private lean = 0;
  private lift = 0;
  private lastTime = 0;
  private lunging = false;
  private blinkAt = 1 + Math.random() * 3;
  private gesture: { kind: Gesture; at: number } | null = null;
  // Where the camera looks from, so the painting always faces it
  lens = { yaw: 0, pitch: 0.6 };

  constructor(readonly id: ArtId, private opts: { glow?: string; ghost?: boolean } = {}) {
    this.group.add(this.page);
    this.legs = [this.skin(0), this.skin(0.25)];
    this.body = this.skin(0.5);
    warmHero(id);
  }

  private skin(z: number): Skin {
    const geometry = new THREE.BufferGeometry();
    const count = (COLS + 1) * (ROWS + 1);
    const at = new Float32Array(count * 3);
    const uv = new Float32Array(count * 2);
    const index: number[] = [];
    for (let r = 0; r <= ROWS; r++) for (let c = 0; c <= COLS; c++) {
      const i = r * (COLS + 1) + c;
      uv.set([c / COLS, 1 - r / ROWS], i * 2);
      if (r < ROWS && c < COLS) index.push(i, i + COLS + 1, i + 1, i + 1, i + COLS + 1, i + COLS + 2);
    }
    geometry.setAttribute("position", new THREE.BufferAttribute(at, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    geometry.setIndex(index);
    const mesh = new THREE.Mesh(geometry, clothMaterial(!!this.opts.ghost, this.white));
    mesh.frustumCulled = false;
    mesh.position.z = z;
    mesh.renderOrder = 2 + z;
    mesh.visible = false;
    this.page.add(mesh);
    const cast = new THREE.Mesh(geometry, shadowMaterial());
    cast.frustumCulled = false;
    cast.matrixAutoUpdate = false;
    cast.renderOrder = -0.5 - z / 10;
    cast.visible = false;
    this.shadow.add(cast);
    return { mesh, cast, at, holds: new Float32Array(0) };
  }

  play(kind: Gesture): void {
    this.gesture = { kind, at: this.lastTime };
  }

  // Lay the figure's own outline on the ground, away from the sun
  layShadow(floor: number, strength: number): void {
    this.group.updateMatrixWorld(true);
    // A flat figure seen along the light would throw only a line, so keep some depth to it
    const ahead = { x: -Math.sin(this.lens.yaw), z: -Math.cos(this.lens.yaw) };
    let sx = 0.5;
    let sz = -0.28;
    const deep = sx * ahead.x + sz * ahead.z;
    const want = Math.abs(deep) < 0.3 ? 0.3 * (deep < 0 ? -1 : 1) : deep;
    sx += ahead.x * (want - deep);
    sz += ahead.z * (want - deep);
    const lay = new THREE.Matrix4();
    for (const [i, skin] of [this.body, ...this.legs].entries()) {
      const y = floor + 0.7 - i * 0.07;
      lay.set(1, sx, 0, -sx * floor, 0, 0, 0, y, 0, sz, 1, -sz * floor, 0, 0, 0, 1);
      skin.cast.matrix.multiplyMatrices(lay, skin.mesh.matrixWorld);
      skin.cast.visible = skin.mesh.visible && this.group.visible && strength > 0.02;
      skin.cast.material.opacity = strength;
      skin.cast.material.alphaTest = strength * 0.5;
      if (skin.cast.material.map !== skin.mesh.material.map) {
        const fresh = !skin.cast.material.map;
        skin.cast.material.map = skin.mesh.material.map;
        if (fresh) skin.cast.material.needsUpdate = true;
      }
    }
  }

  // Props belong to the painting already
  hold(): void {}

  // Swap paintings, working out what each point of the page belongs to
  private wear(art: Art, sheet: Sheet): void {
    this.art = art;
    this.sheet = sheet;
    const bits = [...(art.arms ?? []), ...(art.loose ?? [])];
    const holds = new Float32Array((COLS + 1) * (ROWS + 1) * (2 + bits.length * 2));
    let n = 0;
    for (let r = 0; r <= ROWS; r++) for (let c = 0; c <= COLS; c++) {
      const p: P = [(c / COLS) * sheet.w, (r / ROWS) * sheet.h];
      const head = art.head;
      const headHold = head ? soft(1.2, 0.88, Math.hypot((p[0] - head[0]) / head[2], (p[1] - head[1]) / head[3])) : 0;
      holds[n++] = headHold;
      holds[n++] = art.waist && art.neck ? soft(art.waist[1] + 20, art.neck[1], p[1]) : 0;
      for (const one of bits) {
        const { t, w } = onLoose(p, one);
        holds[n++] = t;
        holds[n++] = art.arms?.includes(one) ? w * (1 - headHold) : w;
      }
    }
    this.body.holds = holds;
  }

  private pick(input: FigurePose, moving: boolean): Art {
    const set = HERO_ART[this.id];
    if (moving || this.lunging) return (this.away ? set.back : set.walk) ?? set.rest;
    if (input.mood === "happy" && set.happy) return set.happy;
    if (input.mood === "shocked" && set.shocked) return set.shocked;
    if (input.mood === "dizzy" && set.dizzy) return set.dizzy;
    // Standing still keeps the side that was showing on the way in
    if (this.away && set.back && input.mood === "idle") return set.back;
    return set.rest;
  }

  pose(input: FigurePose, dt: number): void {
    const { time } = input;
    this.lastTime = time;
    const air = input.leaping || !!input.gliding;
    const moving = input.walking || air;
    // Setting off cuts any gesture short
    if (input.walking) this.gesture = null;
    const since = this.gesture ? time - this.gesture.at : 0;
    const hitting = this.gesture?.kind === "strike" || this.gesture?.kind === "throw";
    this.lunging = hitting && !moving && since >= STRIKE.gather && since < STRIKE.hold;
    const step = Math.min(0.05, Math.max(0, dt));
    // Which way this heading goes on screen
    const across = Math.sin(input.heading - this.lens.yaw);
    const toward = Math.cos(input.heading - this.lens.yaw);
    if (toward < -0.3) this.away = true;
    else if (toward > -0.1) this.away = false;
    const art = this.pick(input, moving);
    if (art !== this.art) {
      void sheetOf(art).then((sheet) => {
        if (this.pick(input, moving) === art) this.wear(art, sheet);
      }).catch(() => undefined);
    }
    if (!this.art || !this.sheet) return;
    const now = this.art;
    const want = Math.abs(across) > 0.12 ? (Math.sign(across) === now.face ? 1 : -1) : this.flip;
    if (want !== this.flip) {
      this.flip = want;
    }
    this.stepping = mix(this.stepping, input.walking && !air ? 1 : 0, 1 - Math.exp(-step * 30));
    const effort = input.effort ?? 1;
    const front = now.face === -1 ? 1 : -1;

    // Hair and cloth trail behind on a spring
    const goal = moving || this.lunging ? 0.17 * effort * front + Math.sin(time * 5) * 0.02 : Math.sin(time * 1.5 + this.id.length) * 0.025;
    for (let i = 0; i < 2; i++) {
      this.swingV += ((goal - this.swing) * 120 - this.swingV * 9) * (step / 2);
      this.swing += this.swingV * (step / 2);
    }

    const phase = (keyPose(input.gait) * Math.PI) / 2;
    const k = TALL / (now.sole - now.top);
    const breath = Math.sin(time * 2.2 + this.id.length);
    const sway = Math.sin(time * 1.05 + this.id.length * 2);
    let headTurn = sway * 0.018 + breath * 0.005;
    let headDrop = breath * 0.8;
    let chestTurn = -sway * 0.008;
    let puff = breath * 0.009;
    let arm = breath * 0.025;
    let jump = 0;
    let tilt = 0;
    let squash = 1;
    const s = this.stepping;
    if (s > 0.01) {
      headTurn = mix(headTurn, -0.02 * front, s);
      headDrop = mix(headDrop, 0, s);
      chestTurn = mix(chestTurn, Math.cos(phase) * 0.02, s);
      arm = mix(arm, Math.cos(phase) * 0.42 * effort, s);
      tilt = -0.035 * effort * front * s;
    }
    if (air) {
      tilt = -0.13 * front;
      headTurn = 0.06 * front;
      arm = 0.5;
    }
    if (!moving) {
      if (input.mood === "happy") {
        const beat = Math.abs(Math.sin(time * 6));
        jump = beat * 11;
        squash = 1 - 0.09 * Math.pow(1 - beat, 4);
        tilt = Math.sin(time * 6) * 0.05;
      } else if (input.mood === "shocked") tilt = Math.sin(time * 36) * 0.022;
      else if (input.mood === "dizzy") {
        tilt = Math.sin(time * 3) * 0.1;
        headTurn = Math.cos(time * 3) * 0.1;
      }
    }
    // Whole-body gestures
    if (this.gesture) {
      const { kind, at } = this.gesture;
      const long = hitting ? STRIKE.end : kind === "recoil" ? RECOIL.end : kind === "catch" ? 0.32 : 0.6;
      const u = (time - at) / long;
      if (u >= 1 || u < 0) this.gesture = null;
      else {
        const hit = Math.sin(u * Math.PI);
        if (kind === "strike" || kind === "throw") {
          if (since < STRIKE.gather) {
            // Draw back and hold
            const wind = soft(0, 0.16, since);
            tilt += front * 0.12 * wind;
            arm += 0.75 * wind;
            squash *= 1 + 0.02 * wind;
          } else if (since < STRIKE.hold) {
            tilt -= front * 0.17;
            arm = -0.55;
          } else tilt -= front * 0.17 * (1 - soft(STRIKE.hold, STRIKE.end, since));
        } else if (kind === "recoil") {
          const back = since < RECOIL.hold ? 1 : 1 - soft(RECOIL.hold, RECOIL.end, since);
          tilt += front * 0.17 * back;
          arm += 0.5 * back;
          squash *= 1 - 0.04 * back;
        } else {
          jump += hit * 12;
          arm += 0.7 * hit;
          squash *= 1 + 0.05 * hit;
        }
      }
    }
    this.white.value = this.gesture?.kind === "recoil" && since < RECOIL.flash && !CALM ? 0.9 : 0;
    // Blows land at once; everything else eases
    this.lean = this.lunging || this.white.value > 0 ? tilt : mix(this.lean, tilt, 1 - Math.exp(-step * 18));

    // Legs: each swings from the hip, folds at the knee and keeps its sole level
    let ground = 0;
    // The back painting was drawn mid-stride, so standing brings its feet together
    const lunge = this.lunging;
    const standing = !moving && !lunge && now === HERO_ART[this.id].back;
    const walking = (s > 0.02 || air || standing || lunge) && !!now.legs;
    const hold = air || standing || lunge ? 1 : s;
    if (walking) {
      const reach = (now.stride ?? 0.3) * (air || lunge ? 1.2 : mix(0.75, 1.12, Math.min(1, effort)));
      // As the legs trade places so do the hips, or the second stride would come out narrower than the first
      const trade = air || standing || lunge ? 0 : ((1 - Math.cos(phase)) / 2) * s * 0.7;
      const soles: number[] = [];
      const lifts: number[] = [];
      now.legs!.forEach((leg, i) => {
        const side = i === 0 ? 1 : -1;
        const still = Math.atan2(leg.hip[0] - leg.sole[0], leg.sole[1] - leg.hip[1]);
        const swing = lunge ? side : Math.cos(phase) * side;
        const up = air ? (side * front > 0 ? 0.75 : 0.5) : lunge ? (side * front > 0 ? 0.35 : 0) : Math.max(0, -Math.sin(phase) * side * front) * 1.15 * (standing ? s : 1);
        const goalTurn = air ? side * reach : standing ? mix(side * 0.1, swing * reach, s) : swing * reach;
        const hip = (goalTurn - still) * hold + up * 0.3 * front;
        const knee = -up * 0.95 * front * hold;
        const foot = air ? -0.35 * front : -(hip + knee) * 0.62 + up * 0.12 * front;
        const other = now.legs![1 - i]!;
        soles.push(this.bend(this.legs[i]!, leg, hip, knee, foot, k, (other.hip[0] - leg.hip[0]) * trade));
        lifts.push(Math.min(1, up * 2));
      });
      const low = Math.max(...soles);
      // Both soles meet the same ground line unless that knee is up
      this.legs.forEach((skin, i) => { skin.mesh.position.y = air ? 0 : -Math.min(9 / k, low - soles[i]!) * k * (1 - lifts[i]!) * hold; });
      ground = air ? 0 : low - now.sole;
    }
    this.lift = mix(this.lift, ground, air ? 0.2 : 1);

    this.shape(now, k, { headTurn, headDrop, chestTurn, puff, arm, time, moving });
    const blink = !!this.sheet.shut && !walking && this.blinking(time);
    this.dress(this.body, walking ? this.sheet.body! : blink ? this.sheet.shut! : this.sheet.open, true);
    this.legs.forEach((skin, i) => this.dress(skin, this.sheet!.legs[i] ?? this.sheet!.open, walking));

    // Turning swaps the drawing at once, as in hand-drawn sprites
    this.page.scale.set(this.flip, squash / Math.max(0.55, Math.cos(this.lens.pitch) * 0.55 + 0.45), 1);
    this.page.position.y = jump + this.lift * k;
    this.page.rotation.z = -this.lean * this.flip;
    this.group.rotation.y = this.lens.yaw;
  }

  private blinking(time: number): boolean {
    if (time > this.blinkAt + 0.14) this.blinkAt = time + 1.4 + Math.random() * 3;
    return time > this.blinkAt;
  }

  private dress(skin: Skin, map: THREE.Texture, on: boolean): void {
    skin.mesh.visible = on;
    if (skin.mesh.material.map === map) return;
    const fresh = !skin.mesh.material.map;
    skin.mesh.material.map = map;
    if (fresh) skin.mesh.material.needsUpdate = true;
  }

  // Place one leg; returns how low its sole reaches on the page
  private bend(skin: Skin, leg: Leg, hip: number, knee: number, foot: number, k: number, aside: number): number {
    const { w, h } = this.sheet!;
    const art = this.art!;
    const long = leg.sole[1] - leg.hip[1];
    const shin = Math.hypot(leg.ankle[0] - leg.knee[0], leg.ankle[1] - leg.knee[1]) || 1;
    const dx = (leg.ankle[0] - leg.knee[0]) / shin;
    const dy = (leg.ankle[1] - leg.knee[1]) / shin;
    const move = (p: [number, number]) => {
      const y = p[1];
      // The foot is whatever lies past the ankle, and the toe sticking out in front of it
      const past = (p[0] - leg.ankle[0]) * dx + (p[1] - leg.ankle[1]) * dy;
      const out = Math.abs((p[0] - leg.ankle[0]) * dy - (p[1] - leg.ankle[1]) * dx);
      spin(p, leg.ankle, foot * soft(-long * 0.08, long * 0.08, past + Math.max(0, out - long * 0.13) * 0.8));
      spin(p, leg.knee, knee * soft(leg.knee[1] - long * 0.14, leg.knee[1] + long * 0.14, y));
      spin(p, leg.hip, hip);
      p[0] += aside;
    };
    for (let r = 0, n = 0; r <= ROWS; r++) for (let c = 0; c <= COLS; c++, n += 3) {
      const p: [number, number] = [(c / COLS) * w, (r / ROWS) * h];
      move(p);
      skin.at[n] = (p[0] - art.mid) * k;
      skin.at[n + 1] = (art.sole - p[1]) * k;
    }
    skin.mesh.geometry.getAttribute("position").needsUpdate = true;
    const sole: [number, number] = [leg.sole[0], leg.sole[1]];
    move(sole);
    return sole[1];
  }

  // Bend the body page: arms and cloth first, then the head, then the chest that carries them
  private shape(art: Art, k: number, by: { headTurn: number; headDrop: number; chestTurn: number; puff: number; arm: number; time: number; moving: boolean }): void {
    const { w, h } = this.sheet!;
    const arms = art.arms ?? [];
    const loose = art.loose ?? [];
    const px = 1 / k / 5;
    const holds = this.body.holds;
    let n = 0;
    for (let r = 0, v = 0; r <= ROWS; r++) for (let c = 0; c <= COLS; c++, v += 3) {
      const p: [number, number] = [(c / COLS) * w, (r / ROWS) * h];
      const head = holds[n++]!;
      const chest = holds[n++]!;
      arms.forEach((one, i) => {
        const t = holds[n++]!;
        const hold = holds[n++]!;
        if (hold > 0) spin(p, one.a, (i ? -1 : 1) * by.arm * (one.free ?? 1) * hold * soft(0, 0.45, t));
      });
      loose.forEach((one, i) => {
        const t = holds[n++]!;
        const hold = holds[n++]!;
        if (hold <= 0) return;
        if (one.fire) {
          p[0] += Math.sin(by.time * 6 - t * 7 + i) * 9 * t * hold;
          p[1] -= Math.sin(by.time * 4.3 + i) * 7 * t * hold;
          return;
        }
        const wave = Math.sin(by.time * (by.moving ? 6 : 1.8) - t * 3.4 + i * 1.3) * (by.moving ? 0.045 : 0.022);
        // Anything hanging streams back; anything pointing up nods the other way
        const down = one.b[1] >= one.a[1] ? -1 : 1;
        spin(p, one.a, (this.swing * down * 0.75 + wave) * (one.free ?? 1) * hold * Math.pow(t, 1.3));
      });
      if (art.neck && head > 0) {
        spin(p, art.neck, by.headTurn * head);
        p[1] += by.headDrop * px * 5 * 0.2 * head;
      }
      if (art.waist && chest > 0) {
        spin(p, art.waist, by.chestTurn * chest);
        p[1] -= by.puff * (art.waist[1] - p[1]) * chest;
        p[0] += (p[0] - art.waist[0]) * by.puff * 0.6 * chest * (1 - head);
      }
      this.body.at[v] = (p[0] - art.mid) * k;
      this.body.at[v + 1] = (art.sole - p[1]) * k;
    }
    this.body.mesh.geometry.getAttribute("position").needsUpdate = true;
  }

  dispose(): void {
    for (const skin of [this.body, ...this.legs]) {
      skin.mesh.geometry.dispose();
      skin.mesh.material.dispose();
      skin.cast.material.dispose();
    }
    this.group.removeFromParent();
    this.shadow.removeFromParent();
  }
}
