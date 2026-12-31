import { useEffect, useMemo, useRef, useState } from "react";
import { DICE_MACHINES } from "../data/diceMachines.ts";
import { soundEngine } from "../audio/soundEngine.ts";
import { PARRY_SHARE, diceSpan, prospectOf } from "../engine/index.ts";
import type { AimGrip, GameState, ParryGrade, PlayerState } from "../engine/types.ts";
import { portraitUrl } from "../renderer/assetLoader.ts";

// Seconds for the dice needle to cross one number
const CELL_SEC = DICE_MACHINES.bar.secondsPerNumber;

// Position of a needle that runs to the end and back, 0 to 1
function sweep(seconds: number, oneWay: number): number {
  const t = (seconds / oneWay) % 2;
  return t < 1 ? t : 2 - t;
}

export interface AimHandle {
  stop: () => void;
}

// Aiming bar: a needle runs over the numbers, and stopping it picks the throw
export function AimGauge({ state, player, handle, onLook, onDone }: {
  state: GameState;
  player: PlayerState;
  handle: { current: AimHandle | null };
  onLook: (nodeId: string | null) => void;
  onDone: (aim: number, grip: AimGrip) => void;
}) {
  const span = useMemo(() => diceSpan(player), [player]);
  const cells = useMemo(
    () => Array.from({ length: span.max - span.min + 1 }, (_, i) => ({ n: span.min + i, ...prospectOf(state, player, span.min + i) })),
    [state, player, span],
  );
  const needle = useRef<HTMLElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const [result, setResult] = useState<{ aim: number; grip: AimGrip } | null>(null);
  const latest = useRef({ onLook, onDone });
  latest.current = { onLook, onDone };

  useEffect(() => {
    const born = performance.now();
    let at = 0;
    let over = -1;
    let frame = 0;
    let timer = 0;
    let stopped = false;
    const tick = () => {
      if (stopped) return;
      at = sweep((performance.now() - born) / 1000, cells.length * CELL_SEC);
      if (needle.current) needle.current.style.left = at * 100 + "%";
      const now = Math.min(cells.length - 1, Math.floor(at * cells.length));
      if (now !== over) {
        over = now;
        row.current?.querySelectorAll(".aim-cell").forEach((cell, i) => cell.classList.toggle("on", i === now));
        latest.current.onLook(cells[now]!.nodeId);
      }
      frame = requestAnimationFrame(tick);
    };
    tick();
    handle.current = {
      stop: () => {
        if (stopped) return;
        stopped = true;
        at = sweep((performance.now() - born) / 1000, cells.length * CELL_SEC);
        if (needle.current) needle.current.style.left = at * 100 + "%";
        const index = Math.min(cells.length - 1, Math.floor(at * cells.length));
        const off = Math.abs(at * cells.length - index - 0.5);
        const grip: AimGrip = off < 0.17 ? "sharp" : off < 0.36 ? "close" : "loose";
        const aim = cells[index]!.n;
        row.current?.querySelectorAll(".aim-cell").forEach((cell, i) => cell.classList.toggle("on", i === index));
        latest.current.onLook(cells[index]!.nodeId);
        soundEngine.play(grip === "sharp" ? "collect_gold" : "item_cast");
        setResult({ aim, grip });
        timer = window.setTimeout(() => latest.current.onDone(aim, grip), grip === "sharp" ? 620 : 420);
      },
    };
    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      handle.current = null;
      latest.current.onLook(null);
    };
  }, [cells, handle]);

  return (
    <div className={"aim-gauge" + (result ? " done " + result.grip : "")} role="group" aria-label="瞄准点数" onPointerDown={() => handle.current?.stop()}>
      <p className="aim-title">
        {result ? (result.grip === "sharp" ? "神准！瞄定 " + result.aim : result.grip === "close" ? "不错，瞄向 " + result.aim : "手滑了…") : "停在哪格，就往哪格走"}
      </p>
      <div className="aim-row" ref={row}>
        {cells.map((cell) => (
          <span key={cell.n} className={"aim-cell " + cell.tone}>
            {cell.fork ? <em>岔</em> : null}
            <b>{cell.n}</b>
            <small>{cell.text}</small>
          </span>
        ))}
        <i className="aim-needle" ref={needle} />
      </div>
      <p className="aim-hint">{result ? (result.grip === "sharp" ? "看客赏银 +60" : result.grip === "close" ? "多半能中" : "全凭运气") : cells.some((cell) => cell.fork) ? "停在格子正中最准 ·「岔」要在路口选对方向" : "停在格子正中最准"}</p>
    </div>
  );
}

// Dodge at a rival's gate: one needle, there and back, and one tap
const PARRY_SEC = 1.15;
const PARRY_WAIT = 1.1;

export function ParryPanel({ state, player, onDone }: { state: GameState; player: PlayerState; onDone: (grade: ParryGrade) => void }) {
  const pending = state.pending?.kind === "parry" ? state.pending : null;
  const [mark] = useState(() => 0.34 + Math.random() * 0.5);
  const [grade, setGrade] = useState<ParryGrade | null>(null);
  const needle = useRef<HTMLElement>(null);
  const tap = useRef<() => void>(() => undefined);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const born = performance.now() + PARRY_WAIT * 1000;
    let frame = 0;
    let timer = 0;
    let over = false;
    const finish = (next: ParryGrade) => {
      over = true;
      soundEngine.play(next === "perfect" ? "collect_gold" : next === "good" ? "item_cast" : "pay_toll");
      setGrade(next);
      timer = window.setTimeout(() => done.current(next), 850);
    };
    const place = () => {
      const seconds = (performance.now() - born) / 1000;
      const at = seconds <= 0 ? 0 : sweep(seconds, PARRY_SEC);
      if (needle.current) needle.current.style.left = at * 100 + "%";
      return { seconds, at };
    };
    const tick = () => {
      if (over) return;
      if (place().seconds >= PARRY_SEC * 2) finish("none");
      else frame = requestAnimationFrame(tick);
    };
    tick();
    tap.current = () => {
      if (over) return;
      const { seconds, at } = place();
      if (seconds <= 0) return;
      const off = Math.abs(at - mark);
      finish(off < 0.045 ? "perfect" : off < 0.14 ? "good" : "miss");
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== " " && event.key !== "Enter") return;
      event.preventDefault();
      if (!event.repeat) tap.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      over = true;
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
    };
  }, [mark]);

  if (!pending) return null;
  const owner = state.players[pending.ownerId]!;
  const due = Math.round(pending.toll * (grade ? PARRY_SHARE[grade] : 1));
  return (
    <div className={"parry" + (grade ? " " + grade : "")} role="dialog" aria-label="化解过路费" onPointerDown={() => tap.current()}>
      <div className="parry-card">
        <div className="parry-duel">
          <img className={"parry-face s" + player.id} src={portraitUrl(player.heroId)} alt={player.name} />
          <div className="parry-toll">
            <small>{owner.name} 收过路费</small>
            <b>{grade && due !== pending.toll ? <s>{pending.toll}</s> : null}{due}两</b>
          </div>
          <img className={"parry-face s" + owner.id} src={portraitUrl(owner.heroId)} alt={owner.name} />
        </div>
        <div className="parry-bar">
          <i className="parry-good" style={{ left: (mark - 0.14) * 100 + "%", width: "28%" }} />
          <i className="parry-perfect" style={{ left: (mark - 0.045) * 100 + "%", width: "9%" }} />
          <i className="aim-needle" ref={needle} />
        </div>
        <p className="parry-say">
          {grade === "perfect" ? "妙招化解！只付两成" : grade === "good" ? "卸去几分力，付六成" : grade === "miss" ? "招式落空，多付两成" : grade === "none" ? "照价付账" : "指针进金区时点一下！"}
        </p>
        {grade ? null : <button type="button" className="p12-btn vermilion parry-btn">化解</button>}
      </div>
    </div>
  );
}
