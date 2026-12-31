import { getImage, getStandee, miniStageLqipUrl, miniStageUrl } from "../renderer/assetLoader.ts";
import type { MiniStage } from "./arcade.ts";
import { RACE_LENGTH, type ArcadeSim } from "./arcadeSim.ts";

const DROP_COLOR = { gold: "#f2b830", big: "#ffd75e", chicken: "#c9842a", bomb: "#3a3550" };

// Plain picture version for a device without 3D graphics
export class FlatStage implements MiniStage {
  private ctx: CanvasRenderingContext2D | null;
  private ranks: string[] | null = null;

  constructor(private canvas: HTMLCanvasElement, private sim: ArcadeSim) {
    this.ctx = canvas.getContext("2d");
  }

  private frame(): { scale: number; ox: number; oy: number } {
    const scale = Math.min(this.canvas.clientWidth / 1600, this.canvas.clientHeight / 900);
    return { scale, ox: (this.canvas.clientWidth - 1600 * scale) / 2, oy: (this.canvas.clientHeight - 900 * scale) / 2 };
  }

  private spot(index: number): { x: number; y: number } {
    const racer = this.sim.racers[index]!;
    if (this.ranks) return { x: 380 + this.ranks.indexOf(String(racer.id)) * 280, y: 720 };
    if (this.sim.gameId === "catch_gold") return { x: racer.x, y: 760 };
    if (this.sim.gameId === "flag_reflex") return { x: 380 + index * 280, y: 720 };
    return { x: 120 + (Math.min(racer.x, RACE_LENGTH) / RACE_LENGTH) * 1360, y: 470 + index * 95 - racer.jumpZ * 2 };
  }

  logicalX(clientX: number): number {
    const { scale, ox } = this.frame();
    return (clientX - this.canvas.getBoundingClientRect().left - ox) / scale;
  }

  screenOf(id: number): { x: number; y: number } | null {
    const at = this.spot(this.sim.racers.findIndex((racer) => racer.id === id));
    const { scale, ox, oy } = this.frame();
    return { x: ox + at.x * scale, y: oy + (at.y - 180) * scale };
  }

  react(): void {}

  podium(rankings: string[]): void {
    this.ranks = rankings;
  }

  draw(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.floor(this.canvas.clientWidth * dpr));
    this.canvas.height = Math.max(1, Math.floor(this.canvas.clientHeight * dpr));
    const { scale, ox, oy } = this.frame();
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * ox, dpr * oy);
    const back = getImage(miniStageUrl()) ?? getImage(miniStageLqipUrl());
    if (back) ctx.drawImage(back, 0, 0, 1600, 900);
    this.sim.racers.forEach((racer, index) => {
      const { x, y } = this.spot(index);
      const img = getStandee(racer.heroId);
      if (img) ctx.drawImage(img, x - 60, y - 154, 120, 154);
    });
    if (this.ranks || this.sim.gameId === "flag_reflex") return;
    for (const drop of this.sim.drops) {
      ctx.fillStyle = DROP_COLOR[drop.kind];
      ctx.beginPath();
      ctx.arc(drop.x, drop.y, drop.kind === "big" ? 34 : 24, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  dispose(): void {}
}
