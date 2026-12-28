import { useEffect, useMemo, useRef, useState } from "react";
import { soundEngine } from "../audio/soundEngine.ts";
import { HEROES, heroById } from "../data/characters.ts";
import { itemById } from "../data/items.ts";
import { BUILDING_NAMES, MAP_V1, tileDef } from "../data/mapV1.ts";
import { shrineById } from "../data/shrines.ts";
import {
  applyCommand,
  chooseAiCommand,
  createGame,
  netWorth,
  normalizeCheat,
  startMatch,
} from "../engine/index.ts";
import type { GameCommand, GameMode, GameState, HeroId, ItemId, LudingBet, PulseGrade } from "../engine/types.ts";
import { AnimQueue, type AnimSpeed } from "../renderer/animQueue.ts";
import { drawBoard, isoPoint, makeFx, pushCoins, pushPopup, startHop, tickFx, type BoardFx } from "../renderer/isoBoard.ts";
import { preloadAssets } from "../renderer/assetLoader.ts";
import { markForPlayer, Portrait, StandeeArt } from "./portraits.tsx";
import type { GameEvent } from "../engine/types.ts";

type SeatDraft = { heroId: HeroId; isAI: boolean };

const UNLOCK_KEY = "jy_dongfang_unlocked";

// Root client: title, match, and victory
export function App() {
  const [screen, setScreen] = useState<"title" | "game">("title");
  const [unlocked, setUnlocked] = useState(() => localStorage.getItem(UNLOCK_KEY) === "1");
  const [state, setState] = useState<GameState | null>(null);
  const [toast, setToast] = useState("");

  useEffect(() => {
    void preloadAssets();
  }, []);

  // Unlock 东方不败 after a win or the Kuihua cheat
  function unlockDongfang() {
    localStorage.setItem(UNLOCK_KEY, "1");
    setUnlocked(true);
  }

  if (screen === "title" || !state) {
    return (
      <TitleScreen
        unlocked={unlocked}
        onUnlock={unlockDongfang}
        onStart={(draft, mode, seed) => {
          soundEngine.unlock();
          const created = createGame({
            seed,
            mode,
            dongfangUnlocked: unlocked,
            players: draft.map((seat) => ({ heroId: seat.heroId, isAI: seat.isAI })),
          });
          setState(startMatch(created).state);
          setScreen("game");
        }}
      />
    );
  }

  return (
    <GameScreen
      state={state}
      toast={toast}
      setToast={setToast}
      onState={setState}
      onWin={() => unlockDongfang()}
      onExit={() => {
        setScreen("title");
        setState(null);
      }}
      onRematch={() => {
        const seats = state.players.map((p) => ({ heroId: p.heroId, isAI: p.isAI }));
        const created = createGame({
          seed: (state.seed + 17) >>> 0,
          mode: state.mode,
          dongfangUnlocked: true,
          players: seats,
        });
        setState(startMatch(created).state);
      }}
    />
  );
}

// Title, seats, mode, and cheat entry
function TitleScreen({
  unlocked,
  onUnlock,
  onStart,
}: {
  unlocked: boolean;
  onUnlock: () => void;
  onStart: (seats: SeatDraft[], mode: GameMode, seed: number) => void;
}) {
  const roster = HEROES.filter((h) => !h.hidden || unlocked);
  const [count, setCount] = useState(4);
  const [mode, setMode] = useState<GameMode>("quick");
  const [cheat, setCheat] = useState("");
  const [note, setNote] = useState(unlocked ? "东方不败已出山。" : "赢下一局，或输入葵花宝典，可请出东方不败。");
  const [seats, setSeats] = useState<SeatDraft[]>([
    { heroId: "guojing", isAI: false },
    { heroId: "huangrong", isAI: true },
    { heroId: "yangguo", isAI: true },
    { heroId: "linghuchong", isAI: true },
  ]);

  // Apply a title-screen cheat
  function submitCheat() {
    const key = normalizeCheat(cheat);
    if (key === "KUIHUA") {
      onUnlock();
      setNote("葵花宝典现世，东方不败加入名册。");
      soundEngine.unlock();
      soundEngine.play("cheat_unlock");
    } else if (key) {
      setNote("这句秘籍要进了江湖再念。");
    } else {
      setNote("没有这句秘籍。");
    }
  }

  return (
    <div className="title-screen">
      <header className="hero-banner">
        <p className="eyebrow">一九九八 · 晴日江湖</p>
        <h1>金庸大富翁</h1>
        <p className="sub">襄阳江湖卷 · 一至四人 · 人机同席</p>
      </header>
      <div className="title-grid">
        <section className="panel">
          <h2>入座</h2>
          <div className="row">
            {[1, 2, 3, 4].map((n) => (
              <button key={n} className={count === n ? "chip on" : "chip"} onClick={() => setCount(n)}>
                {n} 人
              </button>
            ))}
          </div>
          <div className="showcase-grid">
            {seats.slice(0, count).map((seat, i) => {
              const hero = heroById(seat.heroId);
              return (
                <article className="showcase-card" key={i} style={{ borderColor: hero.color }}>
                  <div className="scroll-frame" style={{ boxShadow: "inset 0 0 0 3px " + hero.color }}>
                    <StandeeArt heroId={seat.heroId} className="showcase-standee" />
                  </div>
                  <strong>
                    {i + 1} 号 · {hero.name}
                  </strong>
                  <em>{hero.title}</em>
                  <div className="tag buff">{hero.buffName}</div>
                  <p className="tag-text">{hero.buffText}</p>
                  <div className="tag debuff">{hero.debuffName}</div>
                  <p className="tag-text">{hero.debuffText}</p>
                  <div className="row wrap">
                    {roster.map((option) => (
                      <button
                        key={option.id}
                        className={seat.heroId === option.id ? "chip on" : "chip"}
                        onClick={() => setSeats((prev) => prev.map((s, idx) => (idx === i ? { ...s, heroId: option.id } : s)))}
                      >
                        {option.name}
                      </button>
                    ))}
                  </div>
                  <button
                    className="chip"
                    onClick={() => setSeats((prev) => prev.map((s, idx) => (idx === i ? { ...s, isAI: !s.isAI } : s)))}
                  >
                    {seat.isAI ? "电脑" : "玩家"}
                  </button>
                </article>
              );
            })}
          </div>
        </section>
        <section className="panel">
          <h2>局制</h2>
          <div className="row">
            <button className={mode === "quick" ? "chip on" : "chip"} onClick={() => setMode("quick")}>
              三十回合快局
            </button>
            <button className={mode === "bankruptcy" ? "chip on" : "chip"} onClick={() => setMode("bankruptcy")}>
              破产决胜
            </button>
          </div>
          <p className="hint">快局比身家，破产局战至最后一位侠客。钱庄存款不怕劫富济贫与吸星大法。</p>
          <h2>秘籍</h2>
          <div className="row">
            <input value={cheat} onChange={(e) => setCheat(e.target.value)} placeholder="KUIHUA / 葵花宝典" />
            <button className="btn" onClick={submitCheat}>
              念咒
            </button>
          </div>
          <p className="hint">{note}</p>
          <button className="btn big" onClick={() => onStart(count === 1 ? [seats[0]!, { heroId: "huangrong", isAI: true }] : seats.slice(0, count), mode, Date.now() % 100000)}>
            开局
          </button>
        </section>
      </div>
    </div>
  );
}

// Main match table
function GameScreen({
  state,
  toast,
  setToast,
  onState,
  onWin,
  onExit,
  onRematch,
}: {
  state: GameState;
  toast: string;
  setToast: (s: string) => void;
  onState: (s: GameState) => void;
  onWin: () => void;
  onExit: () => void;
  onRematch: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fxRef = useRef<BoardFx>(makeFx());
  const queueRef = useRef(new AnimQueue());
  const stateRef = useRef(state);
  const [speed, setSpeed] = useState<AnimSpeed>(1);
  const [cheatOpen, setCheatOpen] = useState(false);
  const [cheat, setCheat] = useState("");
  const [targetItem, setTargetItem] = useState<ItemId | null>(null);
  const [muted, setMuted] = useState(false);
  const wonRef = useRef(false);
  const aiStamp = useRef("");
  const [cutIn, setCutIn] = useState<{ heroId: HeroId; text: string } | null>(null);
  stateRef.current = state;

  const current = state.players[state.currentPlayer]!;
  const humanTurn = !current.isAI && state.phase !== "GAME_OVER";

  // Dispatch a command, play sounds, and keep the latest state
  function dispatch(cmd: GameCommand) {
    const result = applyCommand(stateRef.current, cmd);
    const rejected = result.events.find((e) => e.type === "reject");
    if (rejected) {
      setToast(rejected.message);
      return;
    }
    for (const event of result.events) {
      if (event.type !== "step_hop") soundEngine.playEvent(event.type);
      if (event.type === "step_hop" && event.playerId !== undefined) {
        const mover = result.state.players[event.playerId];
        const to = event.tile ?? mover?.position ?? 0;
        const from = fxRef.current.hopTo[event.playerId] ?? ((to + 27) % 28);
        startHop(fxRef.current, event.playerId, from, to);
      }
      if (event.amount) {
        pushPopup(fxRef.current, 420, 180, event.amount);
        if (event.amount > 0) pushCoins(fxRef.current, 420, 220);
      }
      if (event.playerId !== undefined && event.message) {
        fxRef.current.bubble = { playerId: event.playerId, text: event.message.slice(0, 18), life: 1600 };
      }
    }
    const reaction = pickCutIn(result.state, result.events);
    if (reaction) {
      setCutIn(reaction);
      window.setTimeout(() => setCutIn((cur) => (cur === reaction ? null : cur)), 800);
    }
    if (result.state.lastDice.length) fxRef.current.dice = result.state.lastDice;
    onState(result.state);
  }

  // Space rolls for the human seat
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      e.preventDefault();
      const s = stateRef.current;
      const p = s.players[s.currentPlayer];
      if (!p || p.isAI) return;
      if (s.phase === "PRE_ROLL" || s.phase === "AWAITING_ROLL") dispatch({ type: "ROLL_DICE", playerId: p.id });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Let the computer act after a short beat
  useEffect(() => {
    if (state.phase === "GAME_OVER") {
      if (!wonRef.current) {
        wonRef.current = true;
        onWin();
      }
      return;
    }
    const p = state.players[state.currentPlayer];
    if (!p?.isAI) return;
    const stamp = state.seq + ":" + state.phase + ":" + state.currentPlayer;
    if (aiStamp.current === stamp) return;
    const timer = window.setTimeout(() => {
      aiStamp.current = stamp;
      const cmd = chooseAiCommand(stateRef.current);
      dispatch(cmd);
      if (stateRef.current.pending?.kind === "minigame") setToast(p.name + " 正在比试，结果已定。");
    }, speed === 0 ? 30 : speed === 2 ? 180 : 420);
    return () => window.clearTimeout(timer);
  }, [state, speed]);

  // Canvas loop at device pixel ratio
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      const dt = Math.min(40, now - last);
      last = now;
      queueRef.current.tick(dt);
      tickFx(fxRef.current, dt);
      const dpr = Math.max(1, window.devicePixelRatio || 1);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawBoard(ctx, stateRef.current, fxRef.current, w, h, now);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    queueRef.current.setSpeed(speed);
  }, [speed]);

  useEffect(() => {
    soundEngine.setMini(state.pending?.kind === "minigame");
  }, [state.pending]);

  const rivals = state.players.filter((p) => p.alive && p.id !== current.id);

  return (
    <div className="game-screen">
      <div className="plaques">
        {state.players.map((p, i) => (
          <article key={p.id} className={"plaque p" + i + (state.currentPlayer === p.id ? " active" : "") + (p.alive ? "" : " out")}>
            <Portrait heroId={p.heroId} expression={p.expression} size={84} mark={markForPlayer(p)} />
            <div>
              <strong>
                {p.name}
                {p.isAI ? " · 电脑" : ""}
              </strong>
              <div>现金 {p.cash} 两</div>
              <div>钱庄 {p.bank} 两</div>
              <div className="items">{p.items.map((id) => itemById(id).name).join(" · ") || "行囊空空"}</div>
            </div>
          </article>
        ))}
      </div>

      <div className="board-wrap">
        <canvas ref={canvasRef} className="board" />
        <div className="hud">
          <span>
            第 {state.round} 回合 · {state.mode === "quick" ? "快局" : "破产局"}
          </span>
          <button className="chip" onClick={() => setSpeed(1)}>
            1×
          </button>
          <button className="chip" onClick={() => setSpeed(2)}>
            2×
          </button>
          <button className="chip" onClick={() => setSpeed(0)}>
            跳过
          </button>
          <button
            className="chip"
            onClick={() => {
              const next = !muted;
              setMuted(next);
              soundEngine.setMuted(next);
            }}
          >
            {muted ? "开声" : "静音"}
          </button>
          <button className="chip" onClick={() => soundEngine.setBgm(!soundEngine.bgmOn)}>
            乐
          </button>
          <button className="chip" onClick={() => soundEngine.setSfx(!soundEngine.sfxOn)}>
            效
          </button>
          <button className="chip" onClick={() => setCheatOpen((v) => !v)}>
            秘籍
          </button>
          <button className="chip" onClick={onExit}>
            回城
          </button>
        </div>
      </div>

      <footer className="dock">
        <div className="turn-line">
          {state.phase === "GAME_OVER" ? "对局结束" : "轮到 " + current.name + " · " + phaseLabel(state.phase)}
          {toast ? <em>{toast}</em> : null}
        </div>
        <div className="dock-row">
          <button
            className="dice-btn"
            disabled={!humanTurn || (state.phase !== "PRE_ROLL" && state.phase !== "AWAITING_ROLL")}
            onClick={() => dispatch({ type: "ROLL_DICE", playerId: current.id })}
          >
            掷骰
            <small>Space</small>
          </button>
          {current.heroId === "yangguo" ? (
            <button className="btn" disabled={!humanTurn} onClick={() => dispatch({ type: "USE_HERO_SKILL", playerId: current.id })}>
              神雕轻功
            </button>
          ) : null}
          <div className="fan">
            {current.items.map((id, idx) => (
              <button
                key={id + idx}
                className="card"
                title={itemById(id).name + "：" + itemById(id).text}
                disabled={!humanTurn}
                onClick={() => useCard(id)}
              >
                <b>{itemById(id).name}</b>
                <span>{itemById(id).price} 两</span>
              </button>
            ))}
          </div>
        </div>
        {cheatOpen ? (
          <div className="row">
            <input value={cheat} onChange={(e) => setCheat(e.target.value)} placeholder="SHOWMETHEGOLD / 富可敌国" />
            <button
              className="btn"
              onClick={() => {
                dispatch({ type: "SUBMIT_CHEAT", code: cheat, playerId: current.id });
                setCheat("");
              }}
            >
              发动
            </button>
          </div>
        ) : null}
      </footer>

      {cutIn ? (
        <div className="cutin" role="status">
          <StandeeArt heroId={cutIn.heroId} className="cutin-standee" />
          <div className="cutin-bubble">{cutIn.text}</div>
        </div>
      ) : null}

      {humanTurn && state.pending ? <ChoiceModal state={state} onCommand={dispatch} /> : null}
      {targetItem ? (
        <div className="modal-back">
          <div className="modal">
            <h3>选择对象 · {itemById(targetItem).name}</h3>
            {(itemById(targetItem).needsTarget === "rival_or_self" ? state.players.filter((p) => p.alive) : rivals).map((r) => (
              <button
                key={r.id}
                className="btn"
                onClick={() => {
                  dispatch({ type: "USE_ITEM", playerId: current.id, itemId: targetItem, targetPlayerId: r.id });
                  setTargetItem(null);
                }}
              >
                {r.name}
              </button>
            ))}
            <button className="chip" onClick={() => setTargetItem(null)}>
              取消
            </button>
          </div>
        </div>
      ) : null}

      {state.phase === "GAME_OVER" ? (
        <div className="modal-back">
          <div className="modal wide">
            <h2>江湖榜</h2>
            <ol>
              {state.players
                .slice()
                .sort((a, b) => netWorth(state, b) - netWorth(state, a))
                .map((p) => (
                  <li key={p.id}>
                    {p.name} · 身家 {netWorth(state, p)} 两 · 地产 {state.tiles.filter((t) => t.owner === p.id).length}
                    {state.winnerIds.includes(p.id) ? " · 胜" : ""}
                  </li>
                ))}
            </ol>
            <div className="row">
              <button className="btn big" onClick={onRematch}>
                再来一局
              </button>
              <button className="btn" onClick={onExit}>
                回城
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );

  // Use a fanned card, asking for a target when the item needs one
  function useCard(id: ItemId) {
    const def = itemById(id);
    if (def.needsTarget === "dice") {
      const face = Number(window.prompt("控步骰指定 1–6", "6"));
      dispatch({ type: "USE_ITEM", playerId: current.id, itemId: id, diceValue: face });
      return;
    }
    if (def.needsTarget === "rival" || def.needsTarget === "rival_or_self") {
      setTargetItem(id);
      return;
    }
    if (def.needsTarget === "tile" || def.needsTarget === "own_tile") {
      const tile = Number(window.prompt("格子编号 0–27", String(current.position)));
      dispatch({ type: "USE_ITEM", playerId: current.id, itemId: id, targetTile: tile });
      return;
    }
    dispatch({ type: "USE_ITEM", playerId: current.id, itemId: id });
  }
}

// Single-focus modal for the pending choice
function ChoiceModal({ state, onCommand }: { state: GameState; onCommand: (cmd: GameCommand) => void }) {
  const pending = state.pending!;
  const pid = state.currentPlayer;
  const player = state.players[pid]!;
  const [stake, setStake] = useState(500);
  const [bet, setBet] = useState<LudingBet>("big");

  if (pending.kind === "buy") {
    const def = tileDef(pending.tile);
    return (
      <Modal title={"购地 · " + def.name}>
        <div className="modal-hero">
          <Portrait heroId={player.heroId} expression={player.expression} size={96} mark={markForPlayer(player)} />
          <p>
            原价 {def.price} 两，你的价钱 {pending.price} 两。现有 {player.cash} 两。
          </p>
        </div>
        <div className="row">
          <button className="btn big" onClick={() => onCommand({ type: "BUY_PROPERTY", playerId: pid, accept: true })}>
            买下
          </button>
          <button className="btn" onClick={() => onCommand({ type: "BUY_PROPERTY", playerId: pid, accept: false })}>
            路过
          </button>
        </div>
      </Modal>
    );
  }
  if (pending.kind === "upgrade") {
    const def = tileDef(pending.tile);
    return (
      <Modal title={"升级 · " + def.name}>
        <p>
          升到 {BUILDING_NAMES[pending.nextLevel]}，花费 {pending.cost} 两。
        </p>
        <div className="row">
          <button className="btn big" onClick={() => onCommand({ type: "UPGRADE_PROPERTY", playerId: pid, accept: true })}>
            升级
          </button>
          <button className="btn" onClick={() => onCommand({ type: "UPGRADE_PROPERTY", playerId: pid, accept: false })}>
            暂缓
          </button>
        </div>
      </Modal>
    );
  }
  if (pending.kind === "shop") {
    return (
      <Modal title="藏宝阁">
        <div className="row wrap">
          {pending.offers.map((id) => (
            <button key={id} className="card" onClick={() => onCommand({ type: "SHOP_BUY", playerId: pid, itemId: id })}>
              <b>{itemById(id).name}</b>
              <span>{itemById(id).text}</span>
            </button>
          ))}
        </div>
        <button className="btn" onClick={() => onCommand({ type: "SHOP_BUY", playerId: pid, itemId: null })}>
          离开
        </button>
      </Modal>
    );
  }
  if (pending.kind === "bank") {
    return (
      <Modal title="大宋钱庄">
        <p>
          现金 {player.cash} · 存款 {player.bank}。存款不受劫富济贫、吸星、恶人谷与黑店侵害。
        </p>
        <div className="row wrap">
          <button className="btn" onClick={() => onCommand({ type: "BANK_ACTION", playerId: pid, action: "deposit", amount: 1000 })}>
            存 1000
          </button>
          <button className="btn" onClick={() => onCommand({ type: "BANK_ACTION", playerId: pid, action: "withdraw", amount: 1000 })}>
            取 1000
          </button>
          <button className="btn" onClick={() => onCommand({ type: "BANK_ACTION", playerId: pid, action: "half" })}>
            存一半
          </button>
          <button className="btn" onClick={() => onCommand({ type: "BANK_ACTION", playerId: pid, action: "all_in" })}>
            全存
          </button>
          <button className="btn" onClick={() => onCommand({ type: "BANK_ACTION", playerId: pid, action: "all_out" })}>
            全取
          </button>
          <button className="btn big" onClick={() => onCommand({ type: "BANK_ACTION", playerId: pid, action: "done" })}>
            离开
          </button>
        </div>
      </Modal>
    );
  }
  if (pending.kind === "station") {
    return (
      <Modal title="江湖驿站">
        <p>花 500 两驿传到任意非对手地，或歇脚领取 300 两。</p>
        <div className="row wrap">
          {MAP_V1.filter((t) => state.tiles[t.index]!.owner === null || state.tiles[t.index]!.owner === pid).map((t) => (
            <button key={t.index} className="chip" onClick={() => onCommand({ type: "STATION_ACTION", playerId: pid, action: "warp", tile: t.index })}>
              {t.name}
            </button>
          ))}
        </div>
        <button className="btn" onClick={() => onCommand({ type: "STATION_ACTION", playerId: pid, action: "rest" })}>
          歇脚 +300
        </button>
      </Modal>
    );
  }
  if (pending.kind === "shrine") {
    const shrine = shrineById(pending.shrineId);
    return (
      <Modal title={shrine.name}>
        <p>{shrine.intro}</p>
        <div className="scroll">
          {shrine.choices.map((choice, i) => (
            <button key={choice.id} className="btn" onClick={() => onCommand({ type: "SHRINE_CHOICE", playerId: pid, choice: i as 0 | 1 | 2 })}>
              {choice.label}
              <small>{choice.hint}</small>
            </button>
          ))}
        </div>
      </Modal>
    );
  }
  if (pending.kind === "minigame" && pending.game === "lingbo") {
    return <LingboModal onDone={(pulses) => onCommand({ type: "MINIGAME_COMPLETE", playerId: pid, pulses })} />;
  }
  return (
    <Modal title="鹿鼎骰盅 · 江湖押宝">
      <div className="row">
        {[500, 1000, 2000].map((n) => (
          <button key={n} className={stake === n ? "chip on" : "chip"} onClick={() => setStake(n)}>
            {n}
          </button>
        ))}
      </div>
      <div className="row">
        {(["big", "small", "triple"] as LudingBet[]).map((b) => (
          <button key={b} className={bet === b ? "chip on" : "chip"} onClick={() => setBet(b)}>
            {b === "big" ? "大 2×" : b === "small" ? "小 2×" : "豹子 6×"}
          </button>
        ))}
      </div>
      <button className="btn big" onClick={() => onCommand({ type: "MINIGAME_COMPLETE", playerId: pid, stake: player.cash >= stake ? stake : 0, bet })}>
        开盅
      </button>
    </Modal>
  );
}

// Five-pulse timing bar for 凌波点穴
function LingboModal({ onDone }: { onDone: (pulses: PulseGrade[]) => void }) {
  const [pulses, setPulses] = useState<PulseGrade[]>([]);
  const [pos, setPos] = useState(0);
  const dir = useRef(1);

  useEffect(() => {
    const id = window.setInterval(() => {
      setPos((p) => {
        let next = p + dir.current * 4;
        if (next >= 100 || next <= 0) dir.current *= -1;
        next = Math.max(0, Math.min(100, next));
        return next;
      });
    }, 30);
    return () => window.clearInterval(id);
  }, []);

  // Grade the marker and record one pulse
  function strike() {
    const grade: PulseGrade = pos > 42 && pos < 58 ? "gold" : pos > 30 && pos < 70 ? "green" : "miss";
    const next = [...pulses, grade];
    setPulses(next);
    soundEngine.play(grade === "miss" ? "minigame_lose" : "collect_gold");
    if (next.length >= 5) onDone(next);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        e.preventDefault();
        strike();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <Modal title="凌波点穴 · 气海冲关">
      <p>金区 +500，绿区 +250。五发全中另赠秘籍。点按或 Space。</p>
      <div className="bar" onClick={strike}>
        <i className="green" />
        <i className="gold" />
        <b style={{ left: pos + "%" }} />
      </div>
      <p>
        {pulses.map((p) => (p === "gold" ? "金" : p === "green" ? "绿" : "空")).join(" ") || "尚未出指"}
      </p>
    </Modal>
  );
}

// Modal chrome
function Modal({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="modal-back">
      <div className="modal">
        <h3>{title}</h3>
        {children}
      </div>
    </div>
  );
}

const CUTIN_TYPES = new Set([
  "guojing_daze",
  "huangrong_chicken",
  "huangrong_hungry",
  "yangguo_poison",
  "linghu_drunk",
  "linghu_inn",
  "weixiao_steal",
  "wuji_gift",
  "wuji_donate",
  "dongfang_skip",
  "hero_skill",
  "item_cast",
  "pass_start",
  "villain",
  "blackshop",
  "poison_trap",
]);

// Choose a signature reaction banner from the latest events
function pickCutIn(state: GameState, events: GameEvent[]): { heroId: HeroId; text: string } | null {
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i]!;
    const bigToll = event.type === "pay_toll" && Math.abs(event.amount ?? 0) >= 800;
    if (!CUTIN_TYPES.has(event.type) && !bigToll) continue;
    const player = event.playerId !== undefined ? state.players[event.playerId] : state.players[state.currentPlayer];
    if (!player) continue;
    if (event.type === "pass_start" && player.heroId !== "guojing") continue;
    return { heroId: player.heroId, text: event.message };
  }
  return null;
}

// Human-readable phase name
function phaseLabel(phase: GameState["phase"]): string {
  if (phase === "PRE_ROLL" || phase === "AWAITING_ROLL") return "请掷骰";
  if (phase === "AWAITING_CHOICE") return "请抉择";
  if (phase === "RESOLVING_LAND") return "落子中";
  if (phase === "CHECK_BANKRUPTCY") return "清算中";
  return "终局";
}

void useMemo;
void isoPoint;
