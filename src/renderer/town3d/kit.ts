import * as THREE from "three";

// One pile of coloured triangles that becomes a single draw call
export class Pile {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private edge: number[] = [];

  // Add a primitive in one colour, darker toward its foot so shapes sit on the ground
  add(geometry: THREE.BufferGeometry, color: string | THREE.Color, matrix?: THREE.Matrix4, foot = 0.86): this {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    if (matrix) flat.applyMatrix4(matrix);
    flat.computeVertexNormals();
    const p = flat.getAttribute("position") as THREE.BufferAttribute;
    const n = flat.getAttribute("normal") as THREE.BufferAttribute;
    const own = flat.getAttribute("color") as THREE.BufferAttribute | undefined;
    flat.computeBoundingBox();
    const box = flat.boundingBox!;
    const high = Math.max(0.001, box.max.y - box.min.y);
    const base = new THREE.Color(color as THREE.ColorRepresentation);
    // Outline normals are averaged across a shape's shared corners, so the ink line has no gaps
    const shared = new Map<string, THREE.Vector3>();
    const keyAt = (i: number) => p.getX(i).toFixed(1) + "," + p.getY(i).toFixed(1) + "," + p.getZ(i).toFixed(1);
    for (let i = 0; i < p.count; i++) {
      const key = keyAt(i);
      const sum = shared.get(key) ?? new THREE.Vector3();
      sum.x += n.getX(i);
      sum.y += n.getY(i);
      sum.z += n.getZ(i);
      shared.set(key, sum);
    }
    for (let i = 0; i < p.count; i++) {
      this.pos.push(p.getX(i), p.getY(i), p.getZ(i));
      this.nor.push(n.getX(i), n.getY(i), n.getZ(i));
      const tone = foot + (1.04 - foot) * ((p.getY(i) - box.min.y) / high);
      const r = own ? own.getX(i) : base.r;
      const g = own ? own.getY(i) : base.g;
      const b = own ? own.getZ(i) : base.b;
      this.col.push(r * tone, g * tone, b * tone);
      const e = shared.get(keyAt(i))!;
      const len = e.length() || 1;
      this.edge.push(e.x / len, e.y / len, e.z / len);
    }
    return this;
  }

  box(w: number, h: number, d: number, x: number, y: number, z: number, color: string, turn = 0, foot = 0.86): this {
    return this.add(new THREE.BoxGeometry(w, h, d), color, place(x, y + h / 2, z, turn), foot);
  }

  post(r: number, h: number, x: number, y: number, z: number, color: string, sides = 8, top = r): this {
    return this.add(new THREE.CylinderGeometry(top, r, h, sides), color, place(x, y + h / 2, z));
  }

  ball(r: number, x: number, y: number, z: number, color: string, squash = 1, detail = 1): this {
    return this.add(new THREE.IcosahedronGeometry(r, detail), color, place(x, y, z).multiply(new THREE.Matrix4().makeScale(1, squash, 1)), 0.7);
  }

  // Append another pile under a transform
  merge(other: Pile, matrix: THREE.Matrix4): this {
    const v = new THREE.Vector3();
    const turn = new THREE.Matrix3().getNormalMatrix(matrix);
    for (let i = 0; i < other.pos.length; i += 3) {
      v.set(other.pos[i]!, other.pos[i + 1]!, other.pos[i + 2]!).applyMatrix4(matrix);
      this.pos.push(v.x, v.y, v.z);
      v.set(other.nor[i]!, other.nor[i + 1]!, other.nor[i + 2]!).applyMatrix3(turn).normalize();
      this.nor.push(v.x, v.y, v.z);
      v.set(other.edge[i]!, other.edge[i + 1]!, other.edge[i + 2]!).applyMatrix3(turn).normalize();
      this.edge.push(v.x, v.y, v.z);
      this.col.push(other.col[i]!, other.col[i + 1]!, other.col[i + 2]!);
    }
    return this;
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    geometry.setAttribute("edge", new THREE.Float32BufferAttribute(this.edge, 3));
    geometry.computeBoundingSphere();
    return geometry;
  }
}

// Position with a turn about the vertical
export function place(x: number, y: number, z: number, turn = 0, scale = 1): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn),
    new THREE.Vector3(scale, scale, scale),
  );
}

// Repeatable random numbers, so the town looks the same every visit
export function dice(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Lighten or darken a hex colour
export function tint(color: string, by: number): string {
  const c = new THREE.Color(color);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s, Math.min(0.96, Math.max(0.03, hsl.l + by)));
  return "#" + c.getHexString();
}

// Swept Chinese roof: concave slopes, tile ribs and corners that kick upward
export function sweptRoof(pile: Pile, spec: { w: number; d: number; h: number; ridge: number; lift: number; x?: number; y: number; z?: number; color: string; trim?: string; plain?: boolean }): void {
  const { w, d, h, ridge, lift, y, color } = spec;
  const ox = spec.x ?? 0;
  const oz = spec.z ?? 0;
  const trim = spec.trim ?? tint(color, -0.14);
  const rows = 5;
  const cols = Math.max(6, Math.round(Math.max(w, d) / 9) * 2);
  // Point on side `side`, `s` along it from corner to corner, `t` up the slope
  const at = (side: number, s: number, t: number): THREE.Vector3 => {
    const hx = w / 2 + (ridge / 2 - w / 2) * t;
    const hz = (d / 2) * (1 - t) + 0.6 * t;
    const kick = Math.pow(Math.abs(s), 4) * Math.pow(1 - t, 2);
    const out = 1 + 0.05 * kick;
    const up = h * Math.pow(t, 1.55) + lift * kick;
    if (side === 0) return new THREE.Vector3(ox + s * hx * out, y + up, oz + hz * out);
    if (side === 1) return new THREE.Vector3(ox + hx * out, y + up, oz - s * hz * out);
    if (side === 2) return new THREE.Vector3(ox - s * hx * out, y + up, oz - hz * out);
    return new THREE.Vector3(ox - hx * out, y + up, oz + s * hz * out);
  };
  const main = new THREE.Color(color);
  const dark = new THREE.Color(tint(color, spec.plain ? -0.03 : -0.075));
  const edge = new THREE.Color(trim);
  const pos: number[] = [];
  const col: number[] = [];
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, shade: THREE.Color) => {
    for (const p of [a, b, c]) {
      pos.push(p.x, p.y, p.z);
      col.push(shade.r, shade.g, shade.b);
    }
  };
  for (let side = 0; side < 4; side++) {
    for (let j = 0; j < cols; j++) {
      const s0 = -1 + (2 * j) / cols;
      const s1 = -1 + (2 * (j + 1)) / cols;
      for (let i = 0; i < rows; i++) {
        const a = at(side, s0, i / rows);
        const b = at(side, s1, i / rows);
        const c = at(side, s1, (i + 1) / rows);
        const e = at(side, s0, (i + 1) / rows);
        const shade = j % 2 ? main : dark;
        tri(a, b, c, shade);
        tri(a, c, e, shade);
      }
      // Eave lip, then the shaded underside
      const a = at(side, s0, 0);
      const b = at(side, s1, 0);
      const a2 = a.clone().setY(a.y - 4);
      const b2 = b.clone().setY(b.y - 4);
      tri(a2, b2, b, edge);
      tri(a2, b, a, edge);
      tri(a2, new THREE.Vector3(ox, y - 1, oz), b2, new THREE.Color("#5A3A26"));
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  pile.add(geometry, color, undefined, 0.94);
  // Ridge beam with upturned ends, and beads down each hip
  if (ridge > 6) {
    pile.box(ridge + 6, 5, 5, ox, y + h - 1, oz, trim);
    for (const sx of [-1, 1]) pile.box(5, 11, 5, ox + (sx * (ridge + 6)) / 2, y + h - 1, oz, trim);
  }
  for (let side = 0; side < 4; side++) {
    for (let i = 0; i < 4; i++) {
      const a = at(side, 1, i / 4);
      const b = at(side, 1, (i + 1) / 4);
      const mid = a.clone().add(b).multiplyScalar(0.5);
      const beam = new THREE.BoxGeometry(3.6, 3.6, a.distanceTo(b) + 1);
      const look = new THREE.Matrix4().lookAt(a, b, new THREE.Vector3(0, 1, 0));
      pile.add(beam, trim, new THREE.Matrix4().makeTranslation(mid.x, mid.y + 1, mid.z).multiply(look), 0.95);
    }
  }
}

let ramp: THREE.DataTexture | null = null;

// Three-step light ramp shared by every painted surface
export function toonRamp(): THREE.DataTexture {
  if (ramp) return ramp;
  const steps = [150, 205, 240, 255];
  const data = new Uint8Array(steps.length * 4);
  steps.forEach((value, i) => data.set([value, value, value, 255], i * 4));
  ramp = new THREE.DataTexture(data, steps.length, 1, THREE.RGBAFormat);
  ramp.minFilter = THREE.NearestFilter;
  ramp.magFilter = THREE.NearestFilter;
  ramp.needsUpdate = true;
  return ramp;
}

// Painted toon surface using the colours baked into a pile
export function paint(opacity = 1): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonRamp(), transparent: opacity < 1, opacity, depthWrite: opacity >= 1, side: THREE.DoubleSide });
}

// Ink outline: the same shape pushed out along its edges and drawn inside-out
export function ink(width = 1.7, opacity = 1): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    transparent: opacity < 1,
    depthWrite: opacity >= 1,
    uniforms: { width: { value: width }, opacity: { value: opacity } },
    vertexShader: `
      attribute vec3 edge;
      uniform float width;
      void main() {
        vec4 p = vec4(position + edge * width, 1.0);
        #ifdef USE_INSTANCING
          p = instanceMatrix * p;
        #endif
        gl_Position = projectionMatrix * modelViewMatrix * p;
      }`,
    fragmentShader: `
      uniform float opacity;
      void main() { gl_FragColor = vec4(0.10, 0.065, 0.045, opacity); }`,
  });
}
