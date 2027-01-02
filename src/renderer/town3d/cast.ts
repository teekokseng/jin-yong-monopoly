import * as THREE from "three";
import type { Expression } from "../../engine/types.ts";
import type { BoardFigure, FigureId, Gesture } from "./hero3d.ts";
import { hasFigurine } from "../figurineLook.ts";
import { Figurine } from "./figurine.ts";
import { Puppet } from "./puppet.ts";

export interface CastLook {
  key: string;
  id: FigureId;
  x: number;
  y: number;
  // Height of the ground here, and of the feet above it
  floor: number;
  up: number;
  heading: number;
  walking: boolean;
  gait: number;
  leaping: boolean;
  gliding?: boolean;
  mood: Expression;
  effort?: number;
  size: number;
  squashX?: number;
  squashY?: number;
  // 0 while warped away
  shown?: number;
  glow?: string;
  ghost?: boolean;
}

export interface GroundRing {
  x: number;
  y: number;
  r: number;
  width: number;
  color: string;
  alpha: number;
  floor?: number;
}

export interface Silk {
  key: string;
  color: string;
  points: Array<{ x: number; y: number; up: number; fade: number }>;
}

const SILK_POINTS = 48;

// Everyone who walks: heroes, the monk and their shadows, ground rings and silk trails
export class Cast {
  private figures = new Map<string, { figure: BoardFigure; shade: THREE.Mesh; id: FigureId }>();
  private rings: THREE.Mesh[] = [];
  private silks = new Map<string, THREE.Mesh>();
  private disc = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  private last = 0;
  // Where the camera looks from; the painted heroes always face it
  lens = { yaw: 0, pitch: 0.2 };

  constructor(private scene: THREE.Scene) {}

  sync(list: CastLook[], time: number): void {
    const dt = Math.max(0, Math.min(0.1, time - this.last));
    this.last = time;
    const seen = new Set<string>();
    for (const look of list) {
      seen.add(look.key);
      let entry = this.figures.get(look.key);
      if (entry && entry.id !== look.id) {
        this.drop(look.key);
        entry = undefined;
      }
      if (!entry) {
        const figure = this.makeFigure(look);
        const shade = new THREE.Mesh(this.disc, this.shadeMaterial());
        shade.renderOrder = -1;
        this.scene.add(figure.group, figure.shadow, shade);
        entry = { figure, shade, id: look.id };
        this.figures.set(look.key, entry);
      }
      if (entry.figure instanceof Figurine && entry.figure.spritesFailed()) {
        this.drop(look.key);
        const figure = new Puppet(look.id, { glow: look.glow, ghost: look.ghost });
        const shade = new THREE.Mesh(this.disc, this.shadeMaterial());
        shade.renderOrder = -1;
        this.scene.add(figure.group, figure.shadow, shade);
        entry = { figure, shade, id: look.id };
        this.figures.set(look.key, entry);
      }
      const { figure, shade } = entry;
      const shown = look.shown ?? 1;
      figure.group.visible = shown > 0.04;
      figure.lens = this.lens;
      figure.pose({ heading: look.heading, walking: look.walking, gait: look.gait, up: look.up, leaping: look.leaping, gliding: look.gliding, mood: look.mood, time, effort: look.effort }, dt);
      const size = look.size * (0.25 + 0.75 * shown);
      figure.group.position.set(look.x, look.floor + look.up, look.y);
      figure.group.scale.set(size * (look.squashX ?? 1), size * (look.squashY ?? 1), size * (look.squashX ?? 1));
      const thin = Math.max(0.35, 1 - look.up / 130);
      shade.position.set(look.x, look.floor + 0.7, look.y);
      shade.scale.set(17 * look.size * thin, 1, 12 * look.size * thin);
      figure.layShadow(look.floor, (look.ghost ? 0.14 : 0.36) * thin * shown);
      (shade.material as THREE.ShaderMaterial).uniforms.alpha!.value = (look.ghost ? 0.12 : 0.26) * thin * shown;
    }
    for (const key of [...this.figures.keys()]) if (!seen.has(key)) this.drop(key);
  }

  figureOf(key: string): BoardFigure | undefined {
    return this.figures.get(key)?.figure;
  }

  gesture(key: string, kind: Gesture): void {
    this.figures.get(key)?.figure.play(kind);
  }

  // Figurine billboard when the sprite set exists; paper puppet otherwise
  private makeFigure(look: CastLook): BoardFigure {
    if (look.id !== "saodiseng" && hasFigurine(look.id)) return new Figurine(look.id, { ghost: look.ghost });
    return new Puppet(look.id, { glow: look.glow, ghost: look.ghost });
  }

  private drop(key: string): void {
    const entry = this.figures.get(key);
    if (!entry) return;
    entry.figure.dispose();
    entry.shade.removeFromParent();
    (entry.shade.material as THREE.Material).dispose();
    this.figures.delete(key);
  }

  private shadeMaterial(): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { alpha: { value: 0.4 } },
      vertexShader: `varying vec2 at; void main() { at = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `varying vec2 at; uniform float alpha; void main() { gl_FragColor = vec4(0.16, 0.09, 0.05, alpha * smoothstep(1.0, 0.45, length(at))); }`,
    });
  }

  // Coloured hoops lying on the ground, under everybody's feet
  drawRings(list: GroundRing[]): void {
    list.forEach((ring, i) => {
      let mesh = this.rings[i];
      if (!mesh) {
        mesh = new THREE.Mesh(this.disc, new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          uniforms: { color: { value: new THREE.Color() }, inner: { value: 0.8 }, alpha: { value: 1 } },
          vertexShader: `varying vec2 at; void main() { at = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
          fragmentShader: `varying vec2 at; uniform vec3 color; uniform float inner; uniform float alpha;
            void main() {
              float d = length(at);
              float soft = fwidth(d) * 1.2;
              float hoop = smoothstep(inner - soft, inner + soft, d) * smoothstep(1.0, 1.0 - soft * 2.0, d);
              gl_FragColor = vec4(color, alpha * hoop);
              #include <colorspace_fragment>
            }`,
        }));
        this.scene.add(mesh);
        this.rings.push(mesh);
      }
      mesh.visible = ring.alpha > 0.01 && ring.r > 0.5;
      const outer = ring.r + ring.width / 2;
      mesh.position.set(ring.x, (ring.floor ?? 7.6) + 0.35 + i * 0.03, ring.y);
      mesh.scale.set(outer, 1, outer);
      const u = (mesh.material as THREE.ShaderMaterial).uniforms;
      (u.color!.value as THREE.Color).set(ring.color);
      u.inner!.value = Math.max(0, (ring.r - ring.width / 2) / outer);
      u.alpha!.value = ring.alpha;
    });
    for (let i = list.length; i < this.rings.length; i++) this.rings[i]!.visible = false;
  }

  // Silk left hanging in the air behind a run
  drawSilks(list: Silk[], time: number): void {
    const seen = new Set<string>();
    for (const silk of list) {
      seen.add(silk.key);
      let mesh = this.silks.get(silk.key);
      if (!mesh) {
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(SILK_POINTS * 6), 3).setUsage(THREE.DynamicDrawUsage));
        g.setAttribute("look", new THREE.BufferAttribute(new Float32Array(SILK_POINTS * 4), 2).setUsage(THREE.DynamicDrawUsage));
        const index: number[] = [];
        for (let i = 0; i < SILK_POINTS - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
        g.setIndex(index);
        mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          uniforms: { color: { value: new THREE.Color(silk.color) } },
          vertexShader: `attribute vec2 look; varying vec2 at; void main() { at = look; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
          fragmentShader: `varying vec2 at; uniform vec3 color;
            void main() {
              float core = smoothstep(0.42, 0.2, abs(at.x));
              gl_FragColor = vec4(mix(color, vec3(1.0, 0.95, 0.78), core * 0.8), at.y * at.y * 0.75);
              #include <colorspace_fragment>
            }`,
        }));
        mesh.frustumCulled = false;
        this.scene.add(mesh);
        this.silks.set(silk.key, mesh);
      }
      const points = silk.points.slice(-SILK_POINTS);
      mesh.visible = points.length > 2;
      if (!mesh.visible) continue;
      const pos = mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
      const look = mesh.geometry.getAttribute("look") as THREE.BufferAttribute;
      points.forEach((point, i) => {
        const half = 9 * point.fade;
        const flutter = Math.sin(time * 12 - i * 0.55) * 5 * (1 - point.fade);
        const mid = point.up - 7 * (1 - point.fade) + flutter;
        pos.setXYZ(i * 2, point.x, mid - half, point.y);
        pos.setXYZ(i * 2 + 1, point.x, mid + half, point.y);
        look.setXY(i * 2, -1, point.fade);
        look.setXY(i * 2 + 1, 1, point.fade);
      });
      pos.needsUpdate = true;
      look.needsUpdate = true;
      mesh.geometry.setDrawRange(0, (points.length - 1) * 6);
    }
    for (const [key, mesh] of this.silks) if (!seen.has(key)) mesh.visible = false;
  }

  dispose(): void {
    for (const key of [...this.figures.keys()]) this.drop(key);
  }
}
