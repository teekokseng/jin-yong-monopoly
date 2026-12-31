import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { MACHINE_MAX, bestGoal, isPowered, jackpotOf, prospectOf } from "../engine/index.ts";
import type { GameState, PlayerState, Spin } from "../engine/types.ts";
import type { MachineRoom, MachineView } from "../machines/room.d.ts";

const loadRoom = (): Promise<MachineRoom> => import("../machines/room.js").then((module) => module.machineRoom());

// Build the machines ahead of the first throw, so pulling them up later is quick
export function warmMachines(): void {
  void loadRoom().catch(() => undefined);
}

const START: MachineView = { phase: "idle", say: "机台就位…", live: [], choices: [], canLeave: true };

// Full-screen dice machine: choose a goal, then hit it by timing
export function MachinePlay({ state, player, machine, onDone, onLeave, onFail }: {
  state: GameState;
  player: PlayerState;
  machine: Spin["machine"];
  onDone: (spin: Spin) => void;
  onLeave: () => void;
  onFail: () => void;
}) {
  const cells = useMemo(() => Array.from({ length: MACHINE_MAX }, (_, i) => ({ n: i + 1, ...prospectOf(state, player, i + 1) })), [state, player]);
  const [goal, setGoal] = useState(() => bestGoal(state, player, machine));
  const [gold, setGold] = useState(false);
  const [view, setView] = useState<MachineView>(START);
  const [room, setRoom] = useState<MachineRoom | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const latest = useRef({ onDone, onLeave, onFail });
  latest.current = { onDone, onLeave, onFail };

  useEffect(() => {
    let gone = false;
    let opened: MachineRoom | null = null;
    loadRoom().then((ready) => {
      if (gone || !host.current) return;
      host.current.append(ready.canvas);
      opened = ready;
      ready.open(machine, {
        goal,
        goalText: cells[goal - 1]!.text,
        pot: jackpotOf(state),
        charge: player.charge ?? 0,
        powered: isPowered(player),
        gold: false,
        onView: setView,
        onDone: (spin) => latest.current.onDone(spin),
      });
      setRoom(ready);
      if (new URLSearchParams(window.location.search).get("debug") === "1") (window as Window & { __machine?: MachineRoom }).__machine = ready;
    }).catch(() => {
      if (!gone) latest.current.onFail();
    });
    return () => {
      gone = true;
      opened?.close();
    };
    // The machine opens once for each throw
  }, []);

  // Tell the camera how much room the controls take
  useLayoutEffect(() => {
    const box = panel.current;
    if (!room || !box) return;
    const measure = () => {
      const side = getComputedStyle(box).getPropertyValue("--side").trim() === "1";
      room.setInsets(side ? box.offsetWidth : 0, side ? 0 : box.offsetHeight);
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(box);
    if (host.current) watch.observe(host.current);
    return () => watch.disconnect();
  }, [room]);

  const idle = view.phase === "idle";

  function aimAt(n: number) {
    if (!idle) return;
    setGoal(n);
    room?.setGoal(n, cells[n - 1]!.text);
  }

  function pickBall(on: boolean) {
    if (!idle) return;
    setGold(on);
    room?.setGold(on);
  }

  // The machine answers the keyboard before the board does
  const keys = useRef<(event: KeyboardEvent) => void>(() => undefined);
  keys.current = (event) => {
    const { key } = event;
    if (key === "Tab" || event.ctrlKey || event.metaKey || event.altKey) return;
    event.stopImmediatePropagation();
    // Enter on a focused button presses that button
    if (key === "Enter" && event.target instanceof HTMLButtonElement) return;
    if (key === " " || key === "Enter") {
      event.preventDefault();
      if (!event.repeat) room?.act();
    } else if (key === "Escape" && view.canLeave) onLeave();
    else if (key === "ArrowRight" || key === "ArrowLeft") aimAt(((goal - 1 + (key === "ArrowRight" ? 1 : MACHINE_MAX - 1)) % MACHINE_MAX) + 1);
    else if (view.phase === "rolling" && !event.repeat && ["1", "2", "3"].includes(key)) room?.stop(Number(key) - 1);
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => keys.current(event);
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  // Timing counts from the press, not the release; a click without a pointer comes from the keyboard
  const press = (run: () => void) => ({
    onPointerDown: (event: React.PointerEvent) => {
      if (event.button === 0) run();
    },
    onClick: (event: React.MouseEvent) => {
      if (event.detail === 0) run();
    },
  });

  return (
    <div className={"machine-play " + machine} role="dialog" aria-label={machine === "wheel" ? "江湖转盘" : "パチスロ"}>
      <div className="machine-host" ref={host} onPointerDown={(event) => room?.tap(event.clientX, event.clientY)} />
      <div className="machine-panel" ref={panel}>
        <div className="machine-top">
          {view.canLeave ? <button type="button" className="machine-back" onClick={onLeave}>看地图</button> : null}
          <p className="machine-say" role="status">{view.say}</p>
        </div>
        <div className="machine-goals" role="group" aria-label="选择目标点数">
          {cells.map((cell) => (
            <button key={cell.n} type="button" className={"machine-goal " + cell.tone} aria-pressed={cell.n === goal} disabled={!idle} onClick={() => aimAt(cell.n)}>
              <b>{cell.n}</b>
              <small>{cell.text}</small>
              {cell.fork ? <em>岔</em> : null}
            </button>
          ))}
        </div>
        {view.phase === "choose" ? (
          <div className="machine-row">
            {view.choices.map((symbol) => (
              <button key={symbol} type="button" className="machine-btn stop" onClick={() => room?.choose(symbol)}>
                {symbol}
                <small>{cells[Number(symbol) - 1]?.text ?? { 宝: "彩池", 金: "赏银", 滑: "掉银", 停: "1步", 再: "再射", "×2": "翻倍" }[symbol]}</small>
              </button>
            ))}
          </div>
        ) : (
          <div className="machine-row">
            <button type="button" className="machine-btn lever" disabled={!room || !idle} {...press(() => room?.pull())}>拉杆</button>
            {machine === "pachislot"
              ? [0, 1, 2].map((i) => <button key={i} type="button" className="machine-btn stop" disabled={!view.live[i]} {...press(() => room?.stop(i))}>停{i + 1}</button>)
              : [false, true].map((on) => (
                  <button key={String(on)} type="button" className={"machine-btn ball" + (on ? " gold" : "")} aria-pressed={gold === on} disabled={!idle} onClick={() => pickBall(on)}>
                    {on ? "金珠" : "铁珠"}
                    <small>{on ? "赏银×2" : "攒侠气"}</small>
                  </button>
                ))}
          </div>
        )}
      </div>
    </div>
  );
}
