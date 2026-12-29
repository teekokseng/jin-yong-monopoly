import { WORLD_H, WORLD_W } from "../world/tilemap.ts";

interface Petal {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  spin: number;
  size: number;
  sway: number;
  tumble: number;
}

interface Ripple {
  x: number;
  y: number;
}

const CANAL: Array<{ x: number; y: number }> = [
  { x: 628, y: 18 },
  { x: 620, y: 52 },
  { x: 553, y: 78 },
  { x: 496, y: 108 },
  { x: 480, y: 148 },
  { x: 470, y: 198 },
  { x: 461, y: 238 },
  { x: 478, y: 272 },
  { x: 512, y: 300 },
  { x: 540, y: 328 },
  { x: 575, y: 352 },
  { x: 640, y: 368 },
  { x: 690, y: 400 },
  { x: 710, y: 450 },
  { x: 745, y: 500 },
  { x: 730, y: 545 },
  { x: 750, y: 575 },
  { x: 680, y: 600 },
  { x: 572, y: 622 },
  { x: 490, y: 650 },
  { x: 460, y: 680 },
  { x: 430, y: 710 },
];

const LANTERNS: Array<{ x: number; y: number }> = [
  { x: 58, y: 220 },
  { x: 70, y: 267 },
  { x: 170, y: 247 },
  { x: 184, y: 68 },
  { x: 367, y: 411 },
  { x: 37, y: 470 },
  { x: 565, y: 93 },
  { x: 746, y: 161 },
  { x: 788, y: 178 },
  { x: 826, y: 190 },
  { x: 944, y: 109 },
  { x: 980, y: 290 },
  { x: 1047, y: 269 },
  { x: 1066, y: 275 },
  { x: 1081, y: 358 },
  { x: 1153, y: 388 },
  { x: 1019, y: 646 },
  { x: 1137, y: 634 },
  { x: 1165, y: 625 },
  { x: 542, y: 653 },
];

// Open water on the 1560×1080 board: lotus ponds, moat, and the harbour
const V4_WATER: Ripple[] = [
  [446, 350], [477, 366], [507, 368], [442, 386], [406, 394], [439, 417], [471, 424], [417, 491], [377, 492],
  [393, 511], [381, 548], [447, 560], [410, 572], [367, 575], [466, 596], [496, 600], [397, 603], [427, 637],
  [387, 638], [450, 658], [675, 702], [612, 728], [638, 745], [97, 934], [19, 979], [50, 987], [88, 990],
  [76, 1012], [30, 1015], [60, 1031], [92, 1031], [10, 1042], [322, 1042], [181, 1044], [43, 1050], [92, 1057],
  [300, 1059], [159, 1061], [19, 1068], [117, 1070], [57, 1072], [190, 1073],
].map(([x, y]) => ({ x: x!, y: y! }));

// Red lanterns hanging on the 银库
const V4_LANTERNS = [[1128, 203], [1170, 215], [1282, 245], [1312, 262], [1432, 230]].map(([x, y]) => ({ x: x!, y: y! }));

// True on the large painted board, which has its own water and lanterns
function onV4(): boolean {
  return WORLD_W > 1280;
}

let glowSprite: HTMLCanvasElement | null = null;
let cloudSprite: HTMLCanvasElement | null = null;

// Radial falloff baked once so halos and clouds are a single blit per frame
function radialSprite(stops: Array<[number, string]>, blobs: Array<[number, number, number]>): HTMLCanvasElement {
  const sprite = document.createElement("canvas");
  sprite.width = 256;
  sprite.height = 256;
  const ctx = sprite.getContext("2d")!;
  for (const [x, y, r] of blobs) {
    const glow = ctx.createRadialGradient(x, y, 0, x, y, r);
    for (const [at, color] of stops) glow.addColorStop(at, color);
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 256, 256);
  }
  return sprite;
}

// Living town atmosphere: canal shimmer, petals, and lantern halos
export class TownAtmosphere {
  petals: Petal[] = [];
  windTime = 0;

  constructor() {
    for (let i = 0; i < 26; i++) this.petals.push(this.spawnPetal(true));
  }

  // Fresh drifting petal, optionally scattered across the town
  spawnPetal(scatter: boolean): Petal {
    return {
      x: scatter ? Math.random() * WORLD_W : -20 - Math.random() * 40,
      y: scatter ? Math.random() * WORLD_H : Math.random() * WORLD_H * 0.9,
      vx: 18 + Math.random() * 22,
      vy: 8 + Math.random() * 14,
      rot: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      size: 3.2 + Math.random() * 3.4,
      sway: Math.random() * Math.PI * 2,
      tumble: 1.4 + Math.random() * 2.2,
    };
  }

  // Drift petals on a gusting breeze and recycle them at the map edge
  tick(dt: number): void {
    this.windTime += dt;
    const gust = 1 + 0.7 * Math.max(0, Math.sin(this.windTime * 0.37)) * Math.sin(this.windTime * 0.9 + 1);
    for (const petal of this.petals) {
      petal.sway += dt * 1.6;
      petal.x += (petal.vx * gust + Math.sin(petal.sway) * 14) * dt;
      petal.y += (petal.vy + Math.cos(petal.sway * 0.7) * 6) * dt;
      petal.rot += petal.spin * dt;
      if (petal.x > WORLD_W + 20 || petal.y > WORLD_H + 20) Object.assign(petal, this.spawnPetal(false));
    }
  }

  // Soft sunlit ripples clipped to the turquoise canal
  drawCanal(ctx: CanvasRenderingContext2D, time: number): void {
    if (onV4()) {
      this.drawWater(ctx, time);
      return;
    }
    ctx.save();
    clipCanal(ctx);
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < 18; i++) {
      const u = (i / 18 + time * 0.045) % 1;
      const point = sampleCanal(u);
      const glint = 0.12 + 0.1 * Math.sin(time * 2.4 + i);
      ctx.fillStyle = "rgba(255, 248, 214, " + glint + ")";
      ctx.beginPath();
      ctx.ellipse(point.x + Math.sin(time * 1.7 + i) * 6, point.y, 11, 3.2, -0.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Sun glints that open, slide, and close on the ponds and harbour
  drawWater(ctx: CanvasRenderingContext2D, time: number): void {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    ctx.strokeStyle = "#CFF6FF";
    V4_WATER.forEach((spot, i) => {
      const life = (time * (0.24 + (i % 5) * 0.03) + i * 0.37) % 1;
      const open = Math.sin(Math.PI * life);
      const x = spot.x + (life - 0.5) * 12;
      const half = 2 + 7 * open;
      ctx.globalAlpha = 0.5 * open * open;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x - half, spot.y);
      ctx.quadraticCurveTo(x, spot.y - 2.4 * open, x + half, spot.y);
      ctx.moveTo(x - half * 0.5 + 4, spot.y + 4.5);
      ctx.quadraticCurveTo(x + 4, spot.y + 3, x + half * 0.5 + 4, spot.y + 4.5);
      ctx.stroke();
    });
    ctx.restore();
  }

  // Warm halos on the painted lanterns, flickering out of step
  drawLanterns(ctx: CanvasRenderingContext2D, time: number): void {
    glowSprite ??= radialSprite([[0, "rgba(255, 204, 104, 1)"], [0.4, "rgba(255, 140, 48, 0.5)"], [1, "rgba(255, 120, 32, 0)"]], [[128, 128, 128]]);
    const lamps = onV4() ? V4_LANTERNS : LANTERNS;
    const reach = onV4() ? 38 : 22;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    lamps.forEach((lamp, i) => {
      const flicker = Math.sin(time * 2.1 + i * 1.7) * 0.6 + Math.sin(time * 5.3 + i * 2.9) * 0.4;
      const r = reach * (1 + 0.07 * flicker);
      ctx.globalAlpha = 0.36 + 0.1 * flicker;
      ctx.drawImage(glowSprite!, lamp.x - r, lamp.y - r, r * 2, r * 2);
    });
    ctx.restore();
  }

  // Broad cloud shadows sliding over the town
  drawCloudShadows(ctx: CanvasRenderingContext2D, time: number): void {
    cloudSprite ??= radialSprite([[0, "rgba(24, 40, 62, 0.5)"], [0.55, "rgba(24, 40, 62, 0.24)"], [1, "rgba(24, 40, 62, 0)"]], [[96, 120, 90], [158, 140, 92], [126, 98, 84]]);
    ctx.save();
    ctx.globalAlpha = 0.3;
    for (let i = 0; i < 3; i++) {
      const w = 560 + i * 90;
      const h = w * 0.55;
      const span = WORLD_W + w * 2;
      const x = ((time * (13 + i * 3) + i * span * 0.36) % span) - w;
      const y = WORLD_H * (0.12 + i * 0.3) - h / 2 + Math.sin(time * 0.05 + i) * 30;
      ctx.drawImage(cloudSprite, x, y, w, h);
    }
    ctx.restore();
  }

  // Tiny peach petals drifting across the painted town
  drawPetals(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    for (const petal of this.petals) {
      ctx.save();
      ctx.translate(petal.x, petal.y);
      ctx.rotate(petal.rot);
      // Tumbling shows the pale back of the petal for half of each turn
      const face = Math.cos(petal.sway * petal.tumble);
      ctx.scale(1, 0.25 + 0.75 * Math.abs(face));
      ctx.fillStyle = face > 0 ? "rgba(246, 160, 184, 0.86)" : "rgba(255, 214, 224, 0.86)";
      ctx.beginPath();
      ctx.moveTo(-petal.size, 0);
      ctx.quadraticCurveTo(-petal.size * 0.2, -petal.size * 0.95, petal.size, -petal.size * 0.18);
      ctx.lineTo(petal.size * 0.72, 0);
      ctx.lineTo(petal.size, petal.size * 0.18);
      ctx.quadraticCurveTo(-petal.size * 0.2, petal.size * 0.95, -petal.size, 0);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }
}

// Clip drawing to a ribbon around the painted canal
function clipCanal(ctx: CanvasRenderingContext2D): void {
  const left: Array<{ x: number; y: number }> = [];
  const right: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < CANAL.length; i++) {
    const prev = CANAL[Math.max(0, i - 1)]!;
    const next = CANAL[Math.min(CANAL.length - 1, i + 1)]!;
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * 26;
    const ny = (dx / len) * 26;
    left.push({ x: CANAL[i]!.x + nx, y: CANAL[i]!.y + ny });
    right.push({ x: CANAL[i]!.x - nx, y: CANAL[i]!.y - ny });
  }
  ctx.beginPath();
  ctx.moveTo(left[0]!.x, left[0]!.y);
  for (let i = 1; i < left.length; i++) ctx.lineTo(left[i]!.x, left[i]!.y);
  for (let i = right.length - 1; i >= 0; i--) ctx.lineTo(right[i]!.x, right[i]!.y);
  ctx.closePath();
  ctx.clip();
}

// Point along the canal centerline at normalized distance u
function sampleCanal(u: number): { x: number; y: number } {
  const clamped = Math.min(0.999, Math.max(0, u));
  const scaled = clamped * (CANAL.length - 1);
  const i = Math.floor(scaled);
  const t = scaled - i;
  const a = CANAL[i]!;
  const b = CANAL[Math.min(CANAL.length - 1, i + 1)]!;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}
