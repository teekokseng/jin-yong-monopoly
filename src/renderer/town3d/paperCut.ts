import type { P } from "./heroArt.ts";

// Clear the white paper left between an arm and the body, spreading from marked spots
export function clearPaper(ctx: CanvasRenderingContext2D, w: number, h: number, spots: P[]): void {
  const image = ctx.getImageData(0, 0, w, h);
  const d = image.data;
  const white = (i: number) => d[i * 4 + 3]! > 20 && Math.min(d[i * 4]!, d[i * 4 + 1]!, d[i * 4 + 2]!) > 236;
  const gone = new Uint8Array(w * h);
  for (const [sx, sy] of spots) {
    let start = -1;
    for (let r = 0; r <= 9 && start < 0; r++) {
      for (let y = sy - r; y <= sy + r && start < 0; y++) for (let x = sx - r; x <= sx + r; x++) {
        if (x < 0 || y < 0 || x >= w || y >= h || !white(y * w + x)) continue;
        start = y * w + x;
        break;
      }
    }
    if (start < 0 || gone[start]) continue;
    const queue = [start];
    gone[start] = 1;
    while (queue.length) {
      const i = queue.pop()!;
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= w * h || gone[j] || !white(j)) continue;
        gone[j] = 1;
        queue.push(j);
      }
    }
  }
  for (let i = 0; i < gone.length; i++) {
    if (gone[i]) d[i * 4 + 3] = 0;
    else {
      // Pale fringe next to cleared paper fades out with it
      const near = gone[i - 1] || gone[i + 1] || gone[i - w] || gone[i + w];
      const pale = Math.min(d[i * 4]!, d[i * 4 + 1]!, d[i * 4 + 2]!);
      if (near && pale > 120) d[i * 4 + 3] = Math.round(d[i * 4 + 3]! * (1 - (pale - 120) / 135));
    }
  }
  ctx.putImageData(image, 0, 0);
}
