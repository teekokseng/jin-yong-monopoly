import * as THREE from "three";
import { getImage, queueDecodedImage } from "../assetLoader.ts";
import { FIG_ANCHOR_X, FIG_ANCHOR_Y, FIG_BODY, FIG_CANVAS, FIG_STILL_PX, figurinePageReady, figurineStillUrls, figurineUrl, figurineWalkUrls, pickFigurine, whenFigurinePageReady, type FigDir } from "../figurineLook.ts";
import type { FigurePose, Gesture } from "./hero3d.ts";

const textures = new Map<string, THREE.Texture>();

// Turn a decoded sprite into a colour texture
function textureOf(url: string, image: HTMLImageElement): THREE.Texture {
  const had = textures.get(url);
  if (had) return had;
  const texture = new THREE.Texture(image);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  textures.set(url, texture);
  return texture;
}

// Decode one figurine sprite through the shared four-wide image queue
function load(url: string): Promise<HTMLImageElement | null> {
  return queueDecodedImage(url).then((image) => {
    if (image) textureOf(url, image);
    return image;
  });
}

// Fetch the standing stills first, then the walk cycles through the same queue
export function warmFigurine(): void {
  for (const url of figurineStillUrls()) void load(url);
  whenFigurinePageReady(() => {
    for (const url of figurineWalkUrls()) void load(url);
  });
}

// Camera-facing 郭靖 figurine: 8-way stills, a 10 fps walk, and a planted foot anchor
export class Figurine {
  readonly group = new THREE.Group();
  readonly shadow = new THREE.Group();
  lens = { yaw: 0, pitch: 0.6 };
  private page = new THREE.Group();
  private mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private lastDir: FigDir | undefined;
  private hop = 0;
  private hopAt = -1;
  private lastTime = 0;
  private ready = false;

  constructor(private opts: { ghost?: boolean } = {}) {
    const plane = FIG_CANVAS * (FIG_BODY / FIG_STILL_PX);
    const geometry = new THREE.PlaneGeometry(plane, plane);
    const material = new THREE.MeshBasicMaterial({
      transparent: true,
      side: THREE.DoubleSide,
      alphaTest: 0.08,
      depthWrite: true,
      fog: false,
      toneMapped: false,
      opacity: opts.ghost ? 0.5 : 1,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2.5;
    // Plant the midpoint between the feet on the ground
    this.mesh.position.set((FIG_CANVAS / 2 - FIG_ANCHOR_X) * (plane / FIG_CANVAS), (FIG_ANCHOR_Y - FIG_CANVAS / 2) * (plane / FIG_CANVAS), 0);
    this.page.add(this.mesh);
    this.group.add(this.page);
    this.mesh.visible = false;
    warmFigurine();
  }

  // Short hop for a cheer, catch, or throw; the still itself stays the same
  play(kind: Gesture): void {
    if (kind === "recoil" || kind === "strike" || kind === "throw" || kind === "cheer" || kind === "catch") this.hopAt = this.lastTime;
  }

  // The town already draws its own ground ellipse under the feet
  layShadow(_floor: number, _strength: number): void {}

  // Figurines carry their props in the painting
  hold(): void {}

  // Face the camera, pick the 8-way still or walk frame, and keep the feet planted
  pose(input: FigurePose, _dt: number): void {
    this.lastTime = input.time;
    const rel = input.heading - this.lens.yaw;
    const pick = pickFigurine(rel, input.walking || input.leaping || !!input.gliding, input.time, this.lastDir);
    this.lastDir = pick.dir;
    let texture = textures.get(pick.url);
    if (!texture) {
      const walkReady = !pick.walk || figurinePageReady();
      const image = walkReady ? getImage(pick.url) : null;
      if (image) texture = textureOf(pick.url, image);
      else if (walkReady) void load(pick.url);
      // Hold the matching still until the walk frame is decoded, so the first step never blanks
      if (!texture && pick.walk) {
        const still = figurineUrl("guojing-fig-" + pick.dir + ".webp");
        texture = textures.get(still);
        if (!texture) {
          const stillImage = getImage(still);
          if (stillImage) texture = textureOf(still, stillImage);
        }
      }
    }
    if (texture) {
      if (this.mesh.material.map !== texture) {
        this.mesh.material.map = texture;
        this.mesh.material.needsUpdate = true;
      }
      this.ready = true;
    }
    this.mesh.visible = this.ready;
    if (this.hopAt >= 0) {
      const u = (input.time - this.hopAt) / 0.42;
      this.hop = u >= 0 && u < 1 ? Math.sin(u * Math.PI) * 10 : 0;
      if (u >= 1) this.hopAt = -1;
    } else this.hop = 0;
    const moodHop = !input.walking && input.mood === "happy" ? Math.abs(Math.sin(input.time * 6)) * 8 : 0;
    this.page.scale.set(pick.scale, pick.scale, 1);
    this.page.position.y = pick.bob + this.hop + moodHop;
    this.group.rotation.y = this.lens.yaw;
  }

  // Drop the billboard; shared textures stay in the cache
  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.group.removeFromParent();
    this.shadow.removeFromParent();
  }
}
