// Drive the hero animator frame by frame and check that a run reads as one fluid movement.
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
let passed = 0;
function check(ok, label) {
  if (!ok) throw new Error("motion check failed: " + label);
  passed += 1;
}

const ROUTE = [{ x: 0, y: 0 }, { x: 100, y: -10 }, { x: 190, y: -50 }, { x: 240, y: -130 }, { x: 240, y: -230 }];

// Play a whole roll and record what each frame shows
function run(CharacterAnimator, fps, mult) {
  const hero = new CharacterAnimator({ heroId: "guojing", x: 0, y: 0, unit: 1.6 });
  const frames = [];
  const landed = [];
  let i = 1;
  const next = () => {
    const at = i;
    hero.hopTo(ROUTE[i - 1], ROUTE[i], { next: ROUTE[i + 1], durationMs: 600, onLand: () => landed.push({ at, x: hero.state.x, y: hero.state.y }) });
    i += 1;
  };
  next();
  for (let f = 0; f < fps * 6; f++) {
    const before = { ...hero.state };
    hero.update(1000 / fps, mult);
    if (!hero.busy && i < ROUTE.length) next();
    const s = hero.state;
    frames.push({
      speed: (Math.hypot(s.x - before.x, s.y - before.y) * fps) / mult,
      dz: Math.abs(s.jumpZ - before.jumpZ),
      x: s.x, y: s.y, z: s.jumpZ, scaleY: s.scaleY, bend: s.bend, busy: hero.busy, walking: hero.walking, facing: s.facing, gait: s.gait,
    });
  }
  return { frames, landed };
}

try {
  const { CharacterAnimator } = await server.ssrLoadModule("/src/renderer/animation-runtime-v2.ts");
  for (const [fps, mult] of [[60, 1], [30, 1], [60, 2], [60, 3]]) {
    const tag = " at " + fps + "fps ×" + mult;
    const { frames, landed } = run(CharacterAnimator, fps, mult);
    const end = frames.findIndex((frame) => !frame.walking);
    check(end > 0, "the run finishes" + tag);
    const cruise = frames.slice(Math.ceil(end * 0.2), Math.floor(end * 0.85)).map((frame) => frame.speed);
    const slow = Math.min(...cruise);
    const fast = Math.max(...cruise);
    if (process.argv.includes("--print")) {
      console.log(tag, "speed", slow.toFixed(0), "-", fast.toFixed(0), "max dz", Math.max(...frames.map((f) => f.dz)).toFixed(1), "settle", frames.slice(end).map((f) => f.scaleY.toFixed(2)).slice(0, 40).join(" "));
      if (fps === 60 && mult === 1) console.log(frames.slice(0, end + 30).filter((_, k) => k % 6 === 0).map((f) => [f.x, f.y, f.speed, f.z, f.bend, f.gait].map((n) => n.toFixed(1)).join("\t") + "\t" + f.scaleY.toFixed(2)).join("\n"));
    }
    check(slow > fast * 0.75, "the hero never brakes between tiles" + tag);
    check(landed.length === ROUTE.length - 1, "every tile reports its landing" + tag);
    check(landed.every((hit) => hit.x === ROUTE[hit.at].x && hit.y === ROUTE[hit.at].y), "the curve passes through every tile" + tag);
    check(Math.max(...frames.slice(0, end).map((frame) => frame.z)) < 4, "the feet stay on the ground to the last tile" + tag);
    const last = frames.at(-1);
    check(last.x === 240 && last.y === -230 && last.z === 0, "the hero rests on the landing tile" + tag);
    const settle = frames.slice(end, end + 40);
    check(Math.min(...settle.map((frame) => frame.scaleY)) < 0.99 && Math.min(...settle.map((frame) => frame.scaleY)) > 0.9, "the hero settles softly on arrival" + tag);
    check(frames.every((frame) => frame.scaleY > 0.7 && frame.scaleY < 1.3 && Math.abs(frame.bend) <= 16), "springs stay stable" + tag);
    check(frames[Math.ceil(0.1 * fps)].x > 0, "the hero is moving within 100ms of the tap" + tag);
  }
  console.log("verify-motion passed " + passed + " checks");
} finally {
  await server.close();
}
