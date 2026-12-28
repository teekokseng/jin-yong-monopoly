interface Petal {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  spin: number;
  size: number;
  sway: number;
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

// Living town atmosphere: canal shimmer, petals, and lantern halos
export class TownAtmosphere {
  petals: Petal[] = [];

  constructor() {
    for (let i = 0; i < 16; i++) this.petals.push(this.spawnPetal(true));
  }

  // Fresh drifting petal, optionally scattered across the town
  spawnPetal(scatter: boolean): Petal {
    return {
      x: scatter ? Math.random() * 1280 : -20 - Math.random() * 40,
      y: scatter ? Math.random() * 720 : Math.random() * 720,
      vx: 18 + Math.random() * 22,
      vy: 8 + Math.random() * 14,
      rot: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      size: 3.2 + Math.random() * 3.4,
      sway: Math.random() * Math.PI * 2,
    };
  }

  // Drift petals on a light breeze and recycle them at the map edge
  tick(dt: number): void {
    for (const petal of this.petals) {
      petal.sway += dt * 1.6;
      petal.x += (petal.vx + Math.sin(petal.sway) * 10) * dt;
      petal.y += (petal.vy + Math.cos(petal.sway * 0.7) * 6) * dt;
      petal.rot += petal.spin * dt;
      if (petal.x > 1300 || petal.y > 740) Object.assign(petal, this.spawnPetal(false));
    }
  }

  // Soft sunlit ripples clipped to the turquoise canal
  drawCanal(ctx: CanvasRenderingContext2D, time: number): void {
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

  // Warm pulsing halos on the painted street lanterns
  drawLanterns(ctx: CanvasRenderingContext2D, time: number): void {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < LANTERNS.length; i++) {
      const lamp = LANTERNS[i]!;
      const pulse = 0.16 + 0.1 * Math.sin(time * 2.1 + i * 0.7);
      const glow = ctx.createRadialGradient(lamp.x, lamp.y, 2, lamp.x, lamp.y, 22);
      glow.addColorStop(0, "rgba(255, 196, 84, " + (pulse + 0.18) + ")");
      glow.addColorStop(0.45, "rgba(255, 140, 48, " + pulse + ")");
      glow.addColorStop(1, "rgba(255, 120, 32, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(lamp.x, lamp.y, 22, 0, Math.PI * 2);
      ctx.fill();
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
      ctx.fillStyle = "rgba(244, 164, 184, 0.78)";
      ctx.beginPath();
      ctx.ellipse(0, 0, petal.size, petal.size * 0.55, 0, 0, Math.PI * 2);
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
