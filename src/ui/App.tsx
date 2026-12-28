import { useEffect, useRef, useState } from "react";
import { soundEngine } from "../audio/soundEngine.ts";
import { wuxiaAudio } from "../audio/wuxiaAudioV3.ts";
import { HEROES, heroById } from "../data/characters.ts";
import { itemById } from "../data/items.ts";
import { nodeById } from "../data/mapV2.ts";
import { computeToll, propertyAt } from "../engine/characters.ts";
import { nodeWorld } from "../world/tilemap.ts";
import { applyCommand, chooseAiCommand, createGame, normalizeCheat, startMatch } from "../engine/index.ts";
import type { GameCommand, GameEvent, GameMode, GameState, HeroId, ItemId, PlayerState } from "../engine/types.ts";
import { playArcade } from "../minigames/arcade.ts";
import {
  chestClosedUrl,
  chestOpenUrl,
  deedScrollUrl,
  heroPlinthUrl,
  medallionFrameUrl,
  portraitUrl,
  preloadAssets,
  preloadSecondaryAssets,
  shopCounterUrl,
  startSealUrl,
  titleBgUrl,
  titlePlaqueUrl,
  waxSealUrl,
} from "../renderer/assetLoader.ts";
import { WorldBoard } from "../renderer/worldBoard.ts";
import { ItemGlyph, StandeeArt } from "./portraits.tsx";
import { ClassicHud } from "./ClassicHud.tsx";

type SeatDraft = { heroId: HeroId; isAI: boolean };

const UNLOCK_KEY = "jy_dongfang_unlocked";

// Root client: title, match, and victory
export function App() {
  const [screen, setScreen] = useState<"title" | "game">("title");
  const [unlocked, setUnlocked] = useState(() => localStorage.getItem(UNLOCK_KEY) === "1");
  const [state, setState] = useState<GameState | null>(null);
  const [assetsReady, setAssetsReady] = useState(false);

  useEffect(() => {
    let opened = false;
    const openBoard = () => {
      if (opened) return;
      opened = true;
      setAssetsReady(true);
      void preloadSecondaryAssets();
    };
    const timer = window.setTimeout(openBoard, 4000);
    void preloadAssets().then(() => {
      window.clearTimeout(timer);
      openBoard();
    });
    return () => window.clearTimeout(timer);
  }, []);

  // Unlock 东方不败 after a win or the Kuihua cheat
  function unlockDongfang() {
    localStorage.setItem(UNLOCK_KEY, "1");
    setUnlocked(true);
  }

  if (!assetsReady) {
    return (
      <div className="load-gate">
        <b>金庸大富翁</b>
        <span>正在展开襄阳古镇…</span>
      </div>
    );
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
            players: draft.map((seat, index) => ({ heroId: index === 0 ? "guojing" : seat.heroId, isAI: seat.isAI })),
          });
          const started = startMatch(created).state;
          setState(started);
          setScreen("game");
        }}
      />
    );
  }

  return (
    <GameScreen
      state={state}
      onState={setState}
      onWin={() => unlockDongfang()}
      onExit={() => {
        setScreen("title");
        setState(null);
      }}
    />
  );
}

// Painted title and hero-select stage
function TitleScreen({
  unlocked,
  onUnlock,
  onStart,
}: {
  unlocked: boolean;
  onUnlock: () => void;
  onStart: (seats: SeatDraft[], mode: GameMode, seed: number) => void;
}) {
  const roster = HEROES.filter((hero) => !hero.hidden || unlocked);
  const [focus, setFocus] = useState<HeroId>("guojing");
  const [mode, setMode] = useState<GameMode>("bankruptcy");
  const [cheat, setCheat] = useState("");
  const [cheatOpen, setCheatOpen] = useState(false);
  const [note, setNote] = useState(unlocked ? "东方不败已出山。" : "赢下一局，或输入葵花宝典，可请出东方不败。");
  const [seats, setSeats] = useState<SeatDraft[]>([
    { heroId: "guojing", isAI: false },
    { heroId: "huangrong", isAI: true },
    { heroId: "yangguo", isAI: true },
    { heroId: "linghuchong", isAI: true },
  ]);
  const hero = heroById(focus);

  // Start the match from the seal, Enter, or Space
  function startMatchNow() {
    onStart(seats, mode, Date.now() % 100000);
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (cheatOpen) return;
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        startMatchNow();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cheatOpen, seats, mode]);

  // Apply a title-screen cheat
  function submitCheat() {
    const key = normalizeCheat(cheat);
    if (key === "GO2DONGFANG") {
      onUnlock();
      setNote("葵花宝典现世，东方不败加入名册。");
      soundEngine.unlock();
      soundEngine.play("cheat_unlock");
    } else if (key) setNote("这句秘籍要进了江湖再念。");
    else setNote("没有这句秘籍。");
  }

  return (
    <div className="title-stage" style={{ backgroundImage: "url(" + titleBgUrl() + ")" }}>
      <div className="title-top">
        <div className="title-plaque" style={{ backgroundImage: "url(" + titlePlaqueUrl() + ")" }}>
          <span>金庸大富翁</span>
        </div>
        <div className="title-tools">
          <button className="scroll-btn" onClick={() => soundEngine.setMuted(!soundEngine.muted)}>
            音律
          </button>
          <button className="scroll-btn" onClick={() => setCheatOpen((open) => !open)}>
            秘籍口令
          </button>
        </div>
      </div>
      {cheatOpen ? (
        <div className="cheat-scroll">
          <input value={cheat} onChange={(event) => setCheat(event.target.value)} placeholder="葵花宝典" />
          <button className="seal-btn" onClick={submitCheat}>
            念咒
          </button>
          <p>{note}</p>
        </div>
      ) : null}
      <div className="title-body">
        <div className="medallion-grid">
          {HEROES.map((entry) => {
            const locked = entry.hidden && !unlocked;
            return (
              <button
                key={entry.id}
                className={"medallion" + (focus === entry.id ? " on" : "") + (locked ? " locked" : "")}
                onClick={() => {
                  if (locked) return;
                  setFocus(entry.id);
                  setSeats((prev) => prev.map((seat, index) => (index === 0 ? { ...seat, heroId: entry.id } : seat)));
                }}
              >
                <span className="medallion-face">
                  <img src={portraitUrl(entry.id)} alt={entry.name} />
                  <img className="medallion-frame" src={medallionFrameUrl()} alt="" />
                </span>
                <em>{entry.name}</em>
              </button>
            );
          })}
          <div className="seat-pills">
            {seats.map((seat, index) => (
              <button
                key={index}
                className="seat-pill"
                onClick={() => setSeats((prev) => prev.map((entry, i) => (i === index ? { ...entry, isAI: index === 0 ? false : !entry.isAI } : entry)))}
              >
                {index + 1}P {seat.isAI ? "电脑" : "玩家"} · {heroById(seat.heroId).name}
              </button>
            ))}
            <span className="seat-pill on">1P vs 3 AI</span>
            <button className={"seat-pill" + (mode === "bankruptcy" ? " on" : "")} onClick={() => setMode("bankruptcy")}>
              目标 15,000两
            </button>
            <button className={"seat-pill" + (mode === "quick" ? " on" : "")} onClick={() => setMode("quick")}>
              30回合速战
            </button>
          </div>
        </div>
        <div className="spotlight">
          <div className="speech">{hero.banter[0]}</div>
          <StandeeArt heroId={focus} className="spotlight-standee" />
          <img className="plinth" src={heroPlinthUrl()} alt="" />
          <div className="jade-ribbon">{hero.buffName} · {hero.buffText}</div>
          <div className="orange-stamp">{hero.debuffName} · {hero.debuffText}</div>
        </div>
      </div>
      <button className="start-game" onClick={startMatchNow}>
        开始游戏
      </button>
    </div>
  );
}

// Full-screen match with canvas board and diegetic HUD
function GameScreen({
  state,
  onState,
  onWin,
  onExit,
}: {
  state: GameState;
  onState: (state: GameState) => void;
  onWin: () => void;
  onExit: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const miniRef = useRef<HTMLCanvasElement>(null);
  const boardRef = useRef(new WorldBoard());
  const stateRef = useRef(state);
  const [speed, setSpeed] = useState<1 | 2 | 3>(1);
  const [rolling, setRolling] = useState(false);
  const [diceFace, setDiceFace] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [holding, setHolding] = useState(false);
  const [toast, setToast] = useState("");
  const [overview, setOverview] = useState(false);
  const [shownSeat, setShownSeat] = useState(0);
  const pendingSync = useRef<{ state: GameState; events: GameEvent[] } | null>(null);
  const diceTimer = useRef(0);
  const holdTimer = useRef(0);
  const toastLock = useRef(false);
  const pendingToast = useRef("");
  const [targetItem, setTargetItem] = useState<ItemId | null>(null);
  const [cheat, setCheat] = useState("");
  const [cheatOpen, setCheatOpen] = useState(false);
  const [cutin, setCutin] = useState<{ heroId: HeroId; title: string } | null>(null);
  const [chestPick, setChestPick] = useState<number | null>(null);
  const [stamp, setStamp] = useState(false);
  const [demo, setDemo] = useState<"chest" | "mini" | null>(null);
  const [dicePick, setDicePick] = useState(false);
  const [bagOpen, setBagOpen] = useState(false);
  const [demoOpen, setDemoOpen] = useState(false);
  const player = state.players[shownSeat] ?? state.players[state.currentPlayer]!;
  const humanTurn = !state.players[state.currentPlayer]!.isAI && state.phase !== "GAME_OVER";
  const presenting = busy || rolling || holding;
  const canRoll = humanTurn && state.phase === "PRE_ROLL" && !presenting;
  const actionReady = !presenting;

  stateRef.current = state;
  boardRef.current.speed = speed;
  boardRef.current.camera.overview = overview;
  boardRef.current.showTurnMark = canRoll;

  // Hold the next turn so a rent toast stays readable
  function holdFor(ms: number) {
    window.clearTimeout(holdTimer.current);
    setHolding(true);
    holdTimer.current = window.setTimeout(() => setHolding(false), ms);
  }

  // Play queued hops after the dice callout, then release the turn
  function playBoard(next: GameState, events: GameEvent[]) {
    boardRef.current.sync(next, events);
    setBusy(true);
    const note = outcomeToast(next, events);
    if (note) pendingToast.current = note;
    if (next.phase === "AWAITING_DIRECTION") wuxiaAudio.playFork();
  }

  // Dispatch a command, play juice, and keep React state in sync
  function dispatch(cmd: GameCommand): boolean {
    let result = applyCommand(stateRef.current, cmd);
    if (result.events.some((event) => event.type === "reject")) {
      soundEngine.play("debuff_trigger");
      return false;
    }
    const opener = result.state.players[result.state.currentPlayer];
    if (
      result.state.phase === "AWAITING_DIRECTION" &&
      result.state.pending?.kind === "direction" &&
      opener &&
      opener.nodeId === "M0" &&
      opener.lastNodeId === null &&
      opener.turnsTaken === 1 &&
      result.state.pending.choices.includes("M1")
    ) {
      const walked = applyCommand(result.state, { type: "CHOOSE_DIRECTION", nextNodeId: "M1" });
      if (!walked.events.some((event) => event.type === "reject")) {
        result = { state: walked.state, events: result.events.concat(walked.events) };
      }
    }
    for (const event of result.events) soundEngine.playEvent(event.type);
    const acting = stateRef.current.currentPlayer;
    boardRef.current.followSeat = acting;
    setShownSeat(acting);
    const dice = result.events.find((event) => event.type === "dice_roll");
    if (dice) {
      setRolling(true);
      setDiceFace(dice.amount ?? result.state.lastSteps);
      setBusy(true);
      pendingSync.current = { state: result.state, events: result.events };
      window.clearTimeout(diceTimer.current);
      diceTimer.current = window.setTimeout(() => {
        const queued = pendingSync.current;
        pendingSync.current = null;
        setRolling(false);
        if (queued) playBoard(queued.state, queued.events);
      }, Math.round(600 / speed));
    } else {
      playBoard(result.state, result.events);
    }
    maybeCutin(result.state, result.events);
    onState(result.state);
    if (result.state.phase === "GAME_OVER") onWin();
    return true;
  }

  // 0.8s portrait cut-in for signature beats
  function maybeCutin(next: GameState, events: GameEvent[]) {
    const hit = events.find((event) => event.type === "SKILL_CUTIN");
    if (!hit) return;
    const heroId = next.players[hit.playerId ?? next.currentPlayer]?.heroId;
    if (!heroId) return;
    setCutin({ heroId, title: hit.message });
    window.setTimeout(() => setCutin(null), speed === 3 ? 280 : speed === 2 ? 450 : 800);
  }

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const board = boardRef.current;
    board.sync(stateRef.current, []);
    board.followSeat = stateRef.current.currentPlayer;
    let raf = 0;
    let last = performance.now();
    let bufW = 0;
    let bufH = 0;
    const loop = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      const viewW = canvas.clientWidth;
      const viewH = canvas.clientHeight;
      const nextW = Math.max(1, Math.floor(viewW * devicePixelRatio));
      const nextH = Math.max(1, Math.floor(viewH * devicePixelRatio));
      if (nextW !== bufW || nextH !== bufH) {
        canvas.width = nextW;
        canvas.height = nextH;
        bufW = nextW;
        bufH = nextH;
      }
      const ctx = canvas.getContext("2d")!;
      ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
      board.tick(stateRef.current, dt, viewW, viewH);
      board.draw(ctx, stateRef.current, viewW, viewH);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const animating = boardRef.current.isAnimating() || pendingSync.current !== null;
      setBusy((prev) => (prev === animating ? prev : animating));
      if (!animating && !rolling && !pendingToast.current && !toastLock.current) {
        setDiceFace(null);
        const seat = stateRef.current.currentPlayer;
        boardRef.current.followSeat = seat;
        setShownSeat((prev) => (prev === seat ? prev : seat));
      }
      if (!animating && !rolling) {
        if (pendingToast.current && !toastLock.current) {
          toastLock.current = true;
          setToast(pendingToast.current);
          pendingToast.current = "";
          const wait = Math.round(700 / speed);
          holdFor(wait);
          window.setTimeout(() => {
            setToast("");
            toastLock.current = false;
          }, wait);
        }
      }
    }, 80);
    return () => window.clearInterval(timer);
  }, [rolling, speed]);

  useEffect(() => {
    if (state.phase === "GAME_OVER") return;
    if (state.phase === "AWAITING_MINIGAME" && !state.players[state.currentPlayer]!.isAI) return;
    if (!state.players[state.currentPlayer]!.isAI) return;
    if (presenting) return;
    const timer = window.setTimeout(() => {
      if (boardRef.current.isAnimating() || pendingSync.current) return;
      const cmd = chooseAiCommand(stateRef.current);
      if (!dispatch(cmd)) {
        const phase = stateRef.current.phase;
        if (phase === "AWAITING_PASS_BANK") dispatch({ type: "PASS_BANK", mode: "SKIP" });
        else if (phase === "AWAITING_PASS_SHOP") dispatch({ type: "PASS_SHOP", action: "SKIP" });
        else if (phase === "AWAITING_LAND_CHOICE") dispatch({ type: "BUY_OR_UPGRADE", accept: false });
        else if (phase === "AWAITING_DIRECTION" && stateRef.current.pending?.kind === "direction") {
          dispatch({ type: "CHOOSE_DIRECTION", nextNodeId: stateRef.current.pending.choices[0]! });
        } else if (phase === "PRE_ROLL") dispatch({ type: "ROLL_DICE" });
      }
    }, Math.round(600 / speed));
    return () => window.clearTimeout(timer);
  }, [state, speed, presenting]);

  useEffect(() => {
    const demoMini = demo === "mini";
    const humanMini = state.phase === "AWAITING_MINIGAME" && state.pending?.kind === "minigame" && !state.players[state.currentPlayer]!.isAI && actionReady;
    if (!demoMini && !humanMini) return;
    const canvas = miniRef.current;
    if (!canvas) return;
    soundEngine.setMini(true);
    const gameId = demoMini ? "catch_gold" : state.pending && state.pending.kind === "minigame" ? state.pending.gameId : "catch_gold";
    const stop = playArcade(canvas, state, gameId, (result) => {
      soundEngine.setMini(false);
      if (demoMini) setDemo(null);
      else dispatch({ type: "MINIGAME_COMPLETE", gameId, rankings: result.rankings });
    });
    return () => {
      soundEngine.setMini(false);
      stop();
    };
  }, [state.phase, state.turnSerial, demo, actionReady]);

  useEffect(() => {
    // Keyboard: space rolls, M overview, C recenter, arrows pick forks, Esc skips
    function onKey(event: KeyboardEvent) {
      if (event.key === " " && canRoll) {
        event.preventDefault();
        roll();
      }
      if (event.key === "m" || event.key === "M") setOverview((open) => !open);
      if (event.key === "c" || event.key === "C") {
        boardRef.current.camera.dragX = 0;
        boardRef.current.camera.dragY = 0;
      }
      if (event.key === "Escape") {
        if (state.phase === "AWAITING_PASS_BANK") dispatch({ type: "PASS_BANK", mode: "SKIP" });
        if (state.phase === "AWAITING_PASS_SHOP") dispatch({ type: "PASS_SHOP", action: "SKIP" });
      }
      if (humanTurn && actionReady && state.phase === "AWAITING_DIRECTION" && state.pending?.kind === "direction") {
        const pick = arrowPick(state, event.key);
        if (pick) dispatch({ type: "CHOOSE_DIRECTION", nextNodeId: pick });
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state, humanTurn, canRoll, actionReady]);

  // Roll after the dice callout; the board walk starts once the number is shown
  function roll(steps?: number) {
    if (!canRoll && steps === undefined) return;
    soundEngine.unlock();
    soundEngine.play("dice_roll");
    setDicePick(false);
    dispatch({ type: "ROLL_DICE", cheatSteps: steps });
  }

  // Use a bag item, asking for a target when needed
  function useBagItem(itemId: ItemId) {
    const def = itemById(itemId);
    if (def.needsTarget === "none") dispatch({ type: "USE_ITEM", itemId });
    else if (def.needsTarget === "dice") setDicePick(true);
    else setTargetItem(itemId);
  }

  return (
    <div className="game-stage">
      <canvas
        ref={canvasRef}
        className="world-canvas"
        onPointerDown={(event) => {
          const canvas = canvasRef.current!;
          const rect = canvas.getBoundingClientRect();
          const world = boardRef.current.screenToWorld(event.clientX - rect.left, event.clientY - rect.top, rect.width, rect.height);
          const arrow = boardRef.current.hitArrow(state, world.x, world.y);
          if (arrow && humanTurn && actionReady) dispatch({ type: "CHOOSE_DIRECTION", nextNodeId: arrow });
        }}
        onPointerMove={(event) => {
          const canvas = canvasRef.current!;
          const rect = canvas.getBoundingClientRect();
          const world = boardRef.current.screenToWorld(event.clientX - rect.left, event.clientY - rect.top, rect.width, rect.height);
          boardRef.current.forkHover = boardRef.current.hitArrow(state, world.x, world.y);
        }}
      />

      <ClassicHud
        state={state}
        player={player}
        board={boardRef.current}
        humanTurn={humanTurn}
        canRoll={canRoll}
        rolling={rolling}
        dicePick={dicePick}
        bagOpen={bagOpen}
        speed={speed}
        overview={overview}
        status={turnStatus(state, player, canRoll, rolling, diceFace, presenting)}
        onRoll={() => roll()}
        onToggleBag={() => setBagOpen((open) => !open)}
        onToggleMute={() => soundEngine.setMuted(!soundEngine.muted)}
        onSpeed={setSpeed}
        onOverview={() => setOverview((open) => !open)}
        onUseItem={useBagItem}
      />

      {diceFace !== null && (rolling || busy) ? (
        <div className="dice-callout">
          <img src={"/assets-webp/ui/signifiers/dice-" + diceFace + ".webp"} alt="" />
          <span>掷出 {diceFace} 点！</span>
        </div>
      ) : null}

      {toast ? <div className="rent-toast">{toast}</div> : null}

      {(state.stepControl || dicePick) && humanTurn && state.phase === "PRE_ROLL" ? (
        <div className="step-strip">
          <b>控步骰</b>
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <button
              key={n}
              className="seal-btn"
              onClick={() => {
                if (dicePick) {
                  dispatch({ type: "USE_ITEM", itemId: "control_dice", chosenSteps: n });
                  setDicePick(false);
                } else roll(n);
              }}
            >
              {n}
            </button>
          ))}
          {dicePick ? (
            <button className="seal-btn" onClick={() => setDicePick(false)}>
              作罢
            </button>
          ) : null}
        </div>
      ) : null}

      {state.phase === "AWAITING_PASS_BANK" && humanTurn && actionReady ? (
        <div className="action-card">
          <h3>{nodeById(state.players[state.currentPlayer]!.nodeId).name}</h3>
          <p>路过银库，可以存取银两，也可以继续赶路。</p>
          <div className="action-row">
          <button onClick={() => dispatch({ type: "PASS_BANK", mode: "DEPOSIT", amount: 500 })}>存500</button>
          <button onClick={() => dispatch({ type: "PASS_BANK", mode: "DEPOSIT", amount: Math.floor(player.cash / 2) })}>存一半</button>
          <button onClick={() => dispatch({ type: "PASS_BANK", mode: "DEPOSIT", amount: player.cash })}>全存</button>
          <button onClick={() => dispatch({ type: "PASS_BANK", mode: "WITHDRAW", amount: 500 })}>取500</button>
          <button onClick={() => dispatch({ type: "PASS_BANK", mode: "WITHDRAW", amount: player.bank })}>全取</button>
          <button onClick={() => dispatch({ type: "PASS_BANK", mode: "SKIP" })}>继续赶路</button>
          </div>
        </div>
      ) : null}

      {state.phase === "AWAITING_PASS_SHOP" && state.pending?.kind === "shop" && humanTurn && actionReady ? (
        <div className="action-card">
          <h3>{nodeById(state.players[state.currentPlayer]!.nodeId).name}</h3>
          <p>点一件道具买下，或继续赶路。</p>
          <div className="action-row">
          {state.pending.offers.map((itemId) => (
            <button key={itemId} className="shop-card" onClick={() => dispatch({ type: "PASS_SHOP", action: "BUY", itemId })}>
              <ItemGlyph id={itemId} />
              {itemById(itemId).name} {itemById(itemId).price}
            </button>
          ))}
          {player.items[0] ? (
            <button onClick={() => dispatch({ type: "PASS_SHOP", action: "SELL", itemId: player.items[0] })}>卖出{itemById(player.items[0]).name}</button>
          ) : null}
          <button onClick={() => dispatch({ type: "PASS_SHOP", action: "SKIP" })}>继续赶路</button>
          </div>
        </div>
      ) : null}

      {state.phase === "AWAITING_LAND_CHOICE" && state.pending && humanTurn && actionReady ? (
        <div className="action-card">
          <h3>{nodeById(state.pending.kind === "buy" || state.pending.kind === "upgrade" ? state.pending.nodeId : "M0").name}</h3>
          {state.pending.kind === "buy" ? (
            <p>地价 {state.pending.price} 两 · 空地过路费约 {Math.round((nodeById(state.pending.nodeId).basePrice ?? 0) * 0.2)} 两</p>
          ) : (
            <p>
              升级 {state.pending.kind === "upgrade" ? state.pending.cost : 0} 两 · 升级后过路费{" "}
              {nextRent(state, state.pending.kind === "upgrade" ? state.pending.nodeId : "M0", state.pending.kind === "upgrade" ? state.pending.nextLevel : 1)} 两
            </p>
          )}
          <div className="action-row">
            <button
              className="buy-btn"
              onClick={() => {
                setStamp(true);
                window.setTimeout(() => setStamp(false), 400);
                dispatch({ type: "BUY_OR_UPGRADE", accept: true, levels: state.pending && state.pending.kind === "upgrade" && state.pending.maxLevels >= 2 ? 2 : 1 });
              }}
            >
              {state.pending.kind === "buy" ? "买下" : "升级地产"}
            </button>
            <button className="skip-btn" onClick={() => dispatch({ type: "BUY_OR_UPGRADE", accept: false })}>
              {state.pending.kind === "buy" ? "放弃" : "暂不升级"}
            </button>
          </div>
        </div>
      ) : null}

      {state.phase === "AWAITING_DIRECTION" && !state.players[state.currentPlayer]!.isAI ? (
        <div className="status-pill fork-pill">请选择前进方向！</div>
      ) : null}

      {state.phase === "AWAITING_DIRECTION" && !state.players[state.currentPlayer]!.isAI && actionReady && state.pending?.kind === "direction" ? (
        <ForkArrowButtons
          board={boardRef.current}
          canvas={canvasRef.current}
          fromId={state.players[state.currentPlayer]!.nodeId}
          choices={state.pending.choices}
          onPick={(nextNodeId) => dispatch({ type: "CHOOSE_DIRECTION", nextNodeId })}
        />
      ) : null}

      {(state.phase === "AWAITING_CHEST" && humanTurn && actionReady) || demo === "chest" ? (
        <div className="chest-stage">
          {[0, 1, 2].map((index) => (
            <button
              key={index}
              className={"chest-btn" + (chestPick === index ? " open" : "")}
              onClick={() => {
                setChestPick(index);
                window.setTimeout(() => {
                  if (demo === "chest") setDemo(null);
                  else dispatch({ type: "PICK_CHEST", index: index as 0 | 1 | 2 });
                  setChestPick(null);
                }, 650);
              }}
            >
              <img src={chestPick === index ? chestOpenUrl() : chestClosedUrl()} alt="宝箱" />
            </button>
          ))}
        </div>
      ) : null}

      {targetItem ? (
        <div className="target-strip">
          <b>选择目标</b>
          {itemById(targetItem).needsTarget === "tile"
            ? ["M0", "M3", "M9", "M11", "M14", "M18", "M21", "M22"].map((nodeId) => (
                <button key={nodeId} onClick={() => { dispatch({ type: "USE_ITEM", itemId: targetItem, targetNodeId: nodeId }); setTargetItem(null); }}>
                  {nodeById(nodeId).name}
                </button>
              ))
            : state.players
                .filter((seat) => seat.alive && seat.id !== player.id && !(player.heroId === "guojing" && seat.heroId === "huangrong"))
                .map((seat) => (
                  <button key={seat.id} onClick={() => { dispatch({ type: "USE_ITEM", itemId: targetItem, targetPlayerId: seat.id, edictMode: "demolish" }); setTargetItem(null); }}>
                    {seat.name}
                  </button>
                ))}
          <button onClick={() => setTargetItem(null)}>作罢</button>
        </div>
      ) : null}

      {cheatOpen ? (
        <div className="cheat-scroll play">
          <input value={cheat} onChange={(event) => setCheat(event.target.value)} />
          <button className="seal-btn" onClick={() => { dispatch({ type: "SUBMIT_CHEAT", code: cheat }); setCheat(""); }}>
            念咒
          </button>
        </div>
      ) : null}

      {cutin ? (
        <div className="cutin-banner">
          <img src={portraitUrl(cutin.heroId)} alt="" />
          <strong>{cutin.title}</strong>
        </div>
      ) : null}

      {(state.phase === "AWAITING_MINIGAME" && !state.players[state.currentPlayer]!.isAI && actionReady) || demo === "mini" ? <canvas ref={miniRef} className="mini-canvas" /> : null}

      {state.phase === "GAME_OVER" ? (
        <div className="victory-plaque">
          <h2>{state.players.find((seat) => seat.id === state.winnerIds[0])?.name ?? "侠客"} 一统江湖</h2>
          <button className="gold-seal" onClick={onExit}>
            再入江湖
          </button>
        </div>
      ) : null}
    </div>
  );
}

// One-line turn prompt for the top-center status pill
function turnStatus(
  state: GameState,
  player: PlayerState,
  canRoll: boolean,
  rolling: boolean,
  diceFace: number | null,
  presenting: boolean,
): string {
  if (state.phase === "AWAITING_DIRECTION" && !state.players[state.currentPlayer]!.isAI) return "请选择前进方向！";
  if (rolling && diceFace !== null) return player.name + " 掷出 " + diceFace + " 点！";
  if (presenting) return player.name + " 正在赶路…";
  if (player.isAI) return "【电脑·" + player.name + " 行动中】";
  if (canRoll) return "【轮到 " + player.name + " 行动】· 点击「掷骰子」或按空格键出发！";
  if (state.phase === "AWAITING_LAND_CHOICE") return "停在地产上：买下、升级，或先放弃。";
  if (state.phase === "AWAITING_PASS_BANK") return "大宋银库：存钱、取钱，或继续赶路。";
  if (state.phase === "AWAITING_PASS_SHOP") return "路过店铺：买一件道具，或继续赶路。";
  if (state.phase === "AWAITING_CHEST") return "奇遇宝箱：点一只箱子打开。";
  return "【轮到 " + player.name + " 行动】";
}

// Signed silver delta for an outcome toast
function silverDelta(amount: number | undefined): string {
  if (amount === undefined) return "";
  return (amount > 0 ? "+" : "") + amount + " 两";
}

// Clear outcome line for silver, property, chest, and rent beats
function outcomeToast(state: GameState, events: GameEvent[]): string {
  const toll = events.find((event) => event.type === "pay_toll");
  if (toll) {
    const owner = state.properties.find((prop) => prop.nodeId === toll.nodeId);
    const ownerName = owner && owner.owner !== null ? state.players[owner.owner]?.name ?? "对手" : "对手";
    const tile = toll.nodeId ? nodeById(toll.nodeId).name : "地产";
    return "路过" + ownerName + "的「" + tile + "」，付过路费 " + silverDelta(toll.amount ?? 0);
  }
  const reversed = events.find((event) => event.type === "reverse_rent");
  if (reversed) {
    const owner = state.properties.find((prop) => prop.nodeId === reversed.nodeId);
    const ownerName = owner && owner.owner !== null ? state.players[owner.owner]?.name ?? "对手" : "对手";
    return "斗转星移！" + ownerName + "反付过路费 " + silverDelta(Math.abs(reversed.amount ?? 0));
  }
  const buy = events.find((event) => event.type === "buy_land" || event.type === "upgrade_build");
  if (buy) {
    const who = buy.playerId !== undefined ? state.players[buy.playerId]?.name ?? "侠客" : "侠客";
    const tile = buy.nodeId ? nodeById(buy.nodeId).name : "地产";
    return who + (buy.type === "buy_land" ? " 买下 " : " 升级 ") + "「" + tile + "」 " + silverDelta(buy.amount);
  }
  const shopBuy = events.find((event) => event.type === "shop_buy");
  if (shopBuy) {
    const itemName = shopBuy.itemId ? itemById(shopBuy.itemId).name : "秘籍";
    return "购得 " + itemName + " " + silverDelta(shopBuy.amount);
  }
  const equalized = events.find((event) => event.type === "equalize");
  if (equalized) {
    const seat = equalized.playerId !== undefined ? state.players[equalized.playerId] : state.players[state.currentPlayer];
    const cash = seat?.cash ?? equalized.amount ?? 0;
    return "现银均分为 " + cash + " 两";
  }
  const noted = events.find((event) =>
    event.type === "chest_good" ||
    event.type === "chest_curse" ||
    event.type === "valley_fine" ||
    event.type === "valley_enter" ||
    event.type === "heaven_enter" ||
    event.type === "heaven_reward" ||
    event.type === "wine" ||
    event.type === "debuff_trigger" ||
    event.type === "pass_start" ||
    event.type === "collect_gold" ||
    event.type === "steal" ||
    event.type === "gift" ||
    event.type === "interest" ||
    event.type === "bomb_boom" ||
    event.type === "bank_deposit" ||
    event.type === "bank_withdraw" ||
    event.type === "shop_sell" ||
    (event.type === "cheat_unlock" && event.amount !== undefined),
  );
  if (noted) {
    if (noted.amount !== undefined && !noted.message.includes("两")) return noted.message + " " + silverDelta(noted.amount);
    return noted.message;
  }
  const cash = events.find((event) => event.amount && event.type === "SILVER_TRANSFER");
  if (cash) return cash.message + (cash.message.includes("两") ? "" : " " + silverDelta(cash.amount));
  return "";
}

// Pulsing fork arrows pinned over the road branches
function ForkArrowButtons({
  board,
  canvas,
  fromId,
  choices,
  onPick,
}: {
  board: WorldBoard;
  canvas: HTMLCanvasElement | null;
  fromId: string;
  choices: string[];
  onPick: (nextNodeId: string) => void;
}) {
  const [spots, setSpots] = useState<{ id: string; x: number; y: number; dir: string }[]>([]);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        const from = nodeWorld(fromId);
        const next = choices.map((id) => {
          const to = nodeWorld(id);
          const dx = to.x - from.x;
          const dy = to.y - from.y;
          const len = Math.hypot(dx, dy) || 1;
          const screen = board.worldToScreen(from.x + (dx / len) * 58, from.y + (dy / len) * 58, rect.width, rect.height);
          const dir = Math.abs(dx) > Math.abs(dy) ? (dx >= 0 ? "right" : "left") : dy >= 0 ? "down" : "up";
          return { id, x: rect.left + screen.x, y: rect.top + screen.y, dir };
        });
        setSpots((prev) => (sameSpots(prev, next) ? prev : next));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [board, canvas, fromId, choices]);

  return (
    <>
      {spots.map((spot) => (
        <button
          key={spot.id}
          type="button"
          className="fork-arrow-btn"
          style={{ left: spot.x, top: spot.y }}
          aria-label="向这个方向前进"
          onClick={() => onPick(spot.id)}
        >
          <img src={"/assets-webp/ui/signifiers/fork-arrow-" + spot.dir + ".webp"} alt="" />
        </button>
      ))}
    </>
  );
}

// True when fork arrow screen spots have not moved
function sameSpots(
  prev: { id: string; x: number; y: number; dir: string }[],
  next: { id: string; x: number; y: number; dir: string }[],
): boolean {
  if (prev.length !== next.length) return false;
  return prev.every((spot, index) => {
    const other = next[index]!;
    return spot.id === other.id && spot.dir === other.dir && Math.abs(spot.x - other.x) < 0.5 && Math.abs(spot.y - other.y) < 0.5;
  });
}

// Rent a rival would pay after this lot reaches the offered level
function nextRent(state: GameState, nodeId: string, level: number): number {
  const prop = propertyAt(state, nodeId);
  if (!prop) return 0;
  return computeToll(state, state.players[state.currentPlayer]!, { ...prop, level });
}

// Map arrow keys onto the fork choice closest to that heading
function arrowPick(state: GameState, key: string): string | null {
  if (state.pending?.kind !== "direction") return null;
  const from = nodeWorld(state.players[state.currentPlayer]!.nodeId);
  let best: string | null = null;
  let bestScore = -1e9;
  for (const id of state.pending.choices) {
    const node = nodeWorld(id);
    const dx = node.x - from.x;
    const dy = node.y - from.y;
    let score = 0;
    if (key === "ArrowRight") score = dx;
    else if (key === "ArrowLeft") score = -dx;
    else if (key === "ArrowUp") score = -dy;
    else if (key === "ArrowDown") score = dy;
    else return null;
    if (score > bestScore) {
      bestScore = score;
      best = id;
    }
  }
  return best;
}
