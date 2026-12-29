import { useEffect, useRef, useState } from "react";
import { soundEngine } from "../audio/soundEngine.ts";
import { wuxiaAudio } from "../audio/wuxiaAudioV4.ts";
import { heroById } from "../data/characters.ts";
import { itemById } from "../data/items.ts";
import { BUILDING_NAMES, nodeById } from "../data/mapV2.ts";
import { computeToll, propertyAt, upgradeCost } from "../engine/characters.ts";
import { nodeWorld } from "../world/tilemap.ts";
import { applyCommand, chooseAiCommand, createGame, hopDistance, resolveMiniGame, startMatch } from "../engine/index.ts";
import type { GameCommand, GameEvent, GameState, HeroId, ItemId, PlayerState } from "../engine/types.ts";
import type { LayoutMode } from "./layoutMode.ts";
import { playArcade, type ArcadeHandle } from "../minigames/arcade.ts";
import { miniTimeoutSec } from "../minigames/arcadeSim.ts";
import {
  enqueuePresentation,
  eventSeqOf,
  makePresenter,
  pendingHopNodes,
  presentationCaughtUp,
  tickPresenter,
} from "./presenter.ts";
import { chestClosedUrl, chestOpenUrl, portraitUrl, preloadAssets, preloadMiniLqip, preloadMiniStage, preloadSecondaryAssets } from "../renderer/assetLoader.ts";
import { inlineDiceUrl, inlineForkUrl } from "../inlineAssets.ts";
import { WorldBoard } from "../renderer/worldBoard.ts";
import { ItemGlyph, Portrait } from "./portraits.tsx";
import { ClassicHud } from "./ClassicHud.tsx";
import { TitleScreen } from "./TitleScreen.tsx";
import { AudioMenu } from "./AudioMenu.tsx";
import { ScrollSheet, SheetButton } from "./ScrollSheet.tsx";
import { useLayoutMode } from "./useLayoutMode.ts";
import { getForkArrows, hitForkArrow, readForkViewport, readHudAvoidRects } from "./forkArrows.ts";
import { loadUiKit } from "./kitLoader.ts";

const UNLOCK_KEY = "jy_dongfang_unlocked";

// Root client: title, match, and victory
export function App() {
  const [screen, setScreen] = useState<"title" | "game">("title");
  const [unlocked, setUnlocked] = useState(() => localStorage.getItem(UNLOCK_KEY) === "1");
  const [state, setState] = useState<GameState | null>(null);
  const [assetsReady, setAssetsReady] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const layout = useLayoutMode();

  useEffect(() => {
    let opened = false;
    const openBoard = () => {
      if (opened) return;
      opened = true;
      setAssetsReady(true);
      void preloadSecondaryAssets();
      void loadUiKit();
    };
    const timer = window.setTimeout(openBoard, 4000);
    void preloadAssets().then(() => {
      window.clearTimeout(timer);
      openBoard();
    });
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const unlock = () => {
      soundEngine.unlock();
      wuxiaAudio.setMood(screen === "game" ? "board" : "title");
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    return () => window.removeEventListener("pointerdown", unlock);
  }, [screen]);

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
      <>
        <TitleScreen
          unlocked={unlocked}
          onUnlock={unlockDongfang}
          onOpenMenu={() => setMenuOpen(true)}
          onStart={(draft, mode, seed) => {
            soundEngine.unlock();
            wuxiaAudio.setMood("board");
            const created = createGame({
              seed,
              mode,
              dongfangUnlocked: unlocked,
              players: draft.map((seat) => ({ heroId: seat.heroId, isAI: seat.isAI })),
            });
            const started = startMatch(created).state;
            setState(started);
            setScreen("game");
          }}
        />
        <AudioMenu open={menuOpen} onClose={() => setMenuOpen(false)} />
      </>
    );
  }

  return (
    <GameScreen
      state={state}
      layout={layout.mode}
      tiles={layout.tiles}
      onState={setState}
      onWin={() => unlockDongfang()}
      onUnlock={unlockDongfang}
      onExit={() => {
        wuxiaAudio.setMood("title");
        setScreen("title");
        setState(null);
      }}
    />
  );
}

// Full-screen match with canvas board and diegetic HUD
function GameScreen({
  state,
  layout,
  tiles,
  onState,
  onWin,
  onUnlock,
  onExit,
}: {
  state: GameState;
  layout: LayoutMode;
  tiles: number;
  onState: (state: GameState) => void;
  onWin: () => void;
  onUnlock: () => void;
  onExit: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const miniRef = useRef<HTMLCanvasElement>(null);
  const boardRef = useRef(new WorldBoard());
  const stateRef = useRef(state);
  const presenterRef = useRef(makePresenter(state.seq));
  const presentedSeqRef = useRef(state.seq);
  const speedRef = useRef<1 | 2 | 3>(1);
  const arcadeRef = useRef<ArcadeHandle | null>(null);
  const settledRef = useRef(true);
  const [speed, setSpeed] = useState<1 | 2 | 3>(1);
  const [rolling, setRolling] = useState(false);
  const [diceFace, setDiceFace] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [holding, setHolding] = useState(false);
  const [toast, setToast] = useState("");
  const [shortShake, setShortShake] = useState("");
  const shortToastTimer = useRef(0);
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
  const [menuOpen, setMenuOpen] = useState(false);
  const [profileSeat, setProfileSeat] = useState<number | null>(null);
  const [scoreOpen, setScoreOpen] = useState(false);
  const [tileId, setTileId] = useState<string | null>(null);
  const [presentedSeq, setPresentedSeq] = useState(state.seq);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef({ active: false, moved: false, x: 0, y: 0, pinch: 0, zoom: 1 });
  const player = state.players[shownSeat] ?? state.players[state.currentPlayer]!;
  const humanTurn = !state.players[state.currentPlayer]!.isAI && state.phase !== "GAME_OVER";
  const caughtUp = presentedSeq === eventSeqOf(state);
  const presenting = busy || rolling || holding || !caughtUp;
  const canRoll = humanTurn && state.phase === "PRE_ROLL" && !presenting;
  const actionReady = !presenting;

  stateRef.current = state;
  speedRef.current = speed;
  boardRef.current.speed = speed;
  boardRef.current.camera.overview = overview;
  boardRef.current.showTurnMark = canRoll;
  boardRef.current.tilesAcross = tiles;

  // Hold the next turn so a rent toast stays readable
  function holdFor(ms: number) {
    window.clearTimeout(holdTimer.current);
    setHolding(true);
    holdTimer.current = window.setTimeout(() => setHolding(false), ms);
  }

  // Drive the board, footsteps, and juice from one presented event
  function presentStarted(event: GameEvent) {
    const board = boardRef.current;
    const live = stateRef.current;
    if (event.type === "step_hop" && event.playerId !== undefined && event.nodeId) {
      const hops = pendingHopNodes(presenterRef.current);
      const nextId = hops[1];
      const forkArrival = presenterRef.current.queue.some((row) => row.type === "fork" || row.type === "FORK_WAIT") && hops.length <= 1;
      board.presentWalk(event.playerId, event.nodeId, hops.length, forkArrival, nextId);
      board.setWalkPreview(hops);
      soundEngine.play("step_hop");
      settledRef.current = false;
      return;
    }
    if (event.type === "dice_roll") return;
    soundEngine.playEvent(event.type);
    if (event.type === "fork") wuxiaAudio.playFork();
    board.presentEvent(live, event);
  }

  // Advance the presenter and keep presentedSeq in React state
  function pumpPresenter(dtMs: number) {
    const presenter = presenterRef.current;
    const board = boardRef.current;
    const live = stateRef.current;
    if (presentationCaughtUp(presenter, eventSeqOf(live))) {
      if (!settledRef.current && !board.isAnimating()) {
        board.settlePresentation(live);
        settledRef.current = true;
      }
      return;
    }
    const tick = tickPresenter(presenter, dtMs, speedRef.current, board.isAnimating());
    for (const event of tick.started) presentStarted(event);
    board.setWalkPreview(pendingHopNodes(presenter));
    if (presenter.presentedSeq !== presentedSeqRef.current) {
      presentedSeqRef.current = presenter.presentedSeq;
      setPresentedSeq(presenter.presentedSeq);
    }
    if (presentationCaughtUp(presenter, eventSeqOf(live)) && !board.isAnimating()) {
      board.settlePresentation(live);
      settledRef.current = true;
    }
  }

  // Queue resolved events; the presenter walks them one tile at a time
  function playBoard(next: GameState, events: GameEvent[]) {
    enqueuePresentation(presenterRef.current, events, eventSeqOf(next));
    settledRef.current = false;
    setBusy(true);
    const note = outcomeToast(next, events);
    if (note) pendingToast.current = note;
    pumpPresenter(0);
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
    if (result.state.dongfangUnlocked) onUnlock();
    if (result.state.phase === "GAME_OVER") {
      wuxiaAudio.setMood("victory");
      onWin();
    }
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
    if (state.phase === "GAME_OVER") {
      wuxiaAudio.setMood("victory");
      return;
    }
    const walker = state.players[state.currentPlayer];
    const human = state.players.find((seat) => !seat.isAI) ?? walker;
    const danger = Boolean(human && (human.cash < 200 || human.zone === "unlucky"));
    wuxiaAudio.setMood(danger ? "danger" : "board");
  }, [state.phase, state.currentPlayer, state.players]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const wrap = canvas.parentElement;
    const board = boardRef.current;
    board.sync(stateRef.current, []);
    board.followSeat = stateRef.current.currentPlayer;
    let raf = 0;
    let last = performance.now();
    let bufW = 0;
    let bufH = 0;
    // Size the drawing buffer from the wrapper and refit the camera
    const fitBuffer = () => {
      const viewW = Math.max(1, wrap?.clientWidth || canvas.clientWidth);
      const viewH = Math.max(1, wrap?.clientHeight || canvas.clientHeight);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const nextW = Math.max(1, Math.floor(viewW * dpr));
      const nextH = Math.max(1, Math.floor(viewH * dpr));
      if (nextW !== bufW || nextH !== bufH) {
        canvas.width = nextW;
        canvas.height = nextH;
        bufW = nextW;
        bufH = nextH;
        board.refitView(viewW, viewH);
      }
    };
    fitBuffer();
    void preloadMiniLqip();
    const observer = typeof ResizeObserver !== "undefined" && wrap ? new ResizeObserver(() => fitBuffer()) : null;
    observer?.observe(wrap!);
    window.addEventListener("resize", fitBuffer);
    window.addEventListener("orientationchange", fitBuffer);
    const loop = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      fitBuffer();
      const viewW = Math.max(1, canvas.clientWidth);
      const viewH = Math.max(1, canvas.clientHeight);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const ctx = canvas.getContext("2d")!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const box = canvas.getBoundingClientRect();
      board.setHudAvoid(readHudAvoidRects(), { left: box.left, top: box.top, right: box.right, bottom: box.bottom });
      pumpPresenter(dt * 1000);
      board.tick(stateRef.current, dt, viewW, viewH);
      board.draw(ctx, stateRef.current, viewW, viewH);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      observer?.disconnect();
      window.removeEventListener("resize", fitBuffer);
      window.removeEventListener("orientationchange", fitBuffer);
    };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const animating = boardRef.current.isAnimating() || pendingSync.current !== null || !presentationCaughtUp(presenterRef.current, eventSeqOf(stateRef.current));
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
          const wait = 1300;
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
      if (!presentationCaughtUp(presenterRef.current, eventSeqOf(stateRef.current))) return;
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
    const nearMini = state.players.some(
      (seat) => seat.alive && (hopDistance(seat.nodeId, "M9") <= 12 || hopDistance(seat.nodeId, "M22") <= 12),
    );
    if (nearMini || state.phase === "AWAITING_MINIGAME" || demo === "mini") void preloadMiniStage();
  }, [state.turnSerial, state.phase, state.players, demo]);

  useEffect(() => {
    const demoMini = demo === "mini";
    const humanMini = state.phase === "AWAITING_MINIGAME" && state.pending?.kind === "minigame" && !state.players[state.currentPlayer]!.isAI && actionReady;
    if (!demoMini && !humanMini) return;
    const canvas = miniRef.current;
    if (!canvas) return;
    soundEngine.setMini(true);
    const gameId = demoMini ? "catch_gold" : state.pending && state.pending.kind === "minigame" ? state.pending.gameId : "catch_gold";
    const handle = playArcade(canvas, state, gameId, (result) => {
      soundEngine.setMini(false);
      arcadeRef.current = null;
      if (demoMini) setDemo(null);
      else dispatch({ type: "MINIGAME_COMPLETE", gameId, rankings: result.rankings });
    });
    arcadeRef.current = handle;
    const timeout = window.setTimeout(() => {
      if (stateRef.current.phase !== "AWAITING_MINIGAME" && !demoMini) return;
      handle.stop();
      soundEngine.setMini(false);
      arcadeRef.current = null;
      if (demoMini) setDemo(null);
      else dispatch({ type: "MINIGAME_COMPLETE", gameId, rankings: resolveMiniGame(stateRef.current, gameId) });
    }, Math.round(miniTimeoutSec(gameId) * 1000) + 400);
    return () => {
      window.clearTimeout(timeout);
      soundEngine.setMini(false);
      arcadeRef.current = null;
      handle.stop();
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
      if (event.key === "Escape" && actionReady) {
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

  // Shake the dead buy control and show a 1.3s shortfall toast
  function refuseShortfall(shortfall: number, shakeKey: string) {
    setShortShake(shakeKey);
    setToast("银两不足 · 差" + shortfall + "两");
    window.clearTimeout(shortToastTimer.current);
    window.setTimeout(() => setShortShake(""), 280);
    shortToastTimer.current = window.setTimeout(() => setToast(""), 1300);
  }

  // Use a bag item, asking for a target when needed
  function useBagItem(itemId: ItemId) {
    const def = itemById(itemId);
    if (def.needsTarget === "none") dispatch({ type: "USE_ITEM", itemId });
    else if (def.needsTarget === "dice") setDicePick(true);
    else setTargetItem(itemId);
  }

  return (
    <div className={"game-stage layout-" + layout}>
      <div className="world-canvas-wrap">
      <canvas
        ref={canvasRef}
        className="world-canvas"
        onPointerDown={(event) => {
          soundEngine.unlock();
          const canvas = canvasRef.current!;
          canvas.setPointerCapture(event.pointerId);
          pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
          drag.current = { active: true, moved: false, x: event.clientX, y: event.clientY, pinch: 0, zoom: boardRef.current.camera.zoomMul };
          if (pointers.current.size === 2) {
            const pts = [...pointers.current.values()];
            drag.current.pinch = Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y);
          }
          boardRef.current.setPeeking(true);
        }}
        onPointerMove={(event) => {
          if (!pointers.current.has(event.pointerId)) return;
          pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
          if (boardRef.current.isAnimating()) return;
          if (pointers.current.size >= 2) {
            const pts = [...pointers.current.values()];
            const dist = Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y);
            if (drag.current.pinch > 0) boardRef.current.pinchTo(drag.current.zoom * (dist / drag.current.pinch));
            drag.current.moved = true;
            return;
          }
          const dx = event.clientX - drag.current.x;
          const dy = event.clientY - drag.current.y;
          if (Math.hypot(dx, dy) > 8) drag.current.moved = true;
          if (drag.current.moved) {
            boardRef.current.panBy(event.clientX - drag.current.x, event.clientY - drag.current.y);
            drag.current.x = event.clientX;
            drag.current.y = event.clientY;
          }
        }}
        onPointerUp={(event) => {
          pointers.current.delete(event.pointerId);
          boardRef.current.setPeeking(pointers.current.size > 0);
          if (drag.current.moved || pointers.current.size > 0) return;
          const canvas = canvasRef.current!;
          const rect = canvas.getBoundingClientRect();
          const world = boardRef.current.screenToWorld(event.clientX - rect.left, event.clientY - rect.top, rect.width, rect.height);
          const arrows = getForkArrows(state, boardRef.current.camera, readForkViewport(canvas, readSafeInsets()), nodeWorld);
          const arrow = hitForkArrow(arrows, event.clientX, event.clientY);
          if (arrow && humanTurn && actionReady) {
            dispatch({ type: "CHOOSE_DIRECTION", nextNodeId: arrow });
            return;
          }
          const nodeId = boardRef.current.hitNode(world.x, world.y);
          if (nodeId) setTileId(nodeId);
        }}
        onPointerCancel={(event) => {
          pointers.current.delete(event.pointerId);
          boardRef.current.setPeeking(false);
        }}
      />
      </div>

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
        layout={layout}
        onRoll={() => roll()}
        onToggleBag={() => setBagOpen((open) => !open)}
        onOpenMenu={() => setMenuOpen(true)}
        onOverview={() => setOverview((open) => !open)}
        onUseItem={useBagItem}
        onOpenProfile={setProfileSeat}
        onOpenScoreboard={() => setScoreOpen(true)}
      />

      {diceFace !== null && (rolling || busy) ? (
        <div className="dice-callout">
          <img src={inlineDiceUrl(diceFace)} alt={"骰子" + diceFace} />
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

      <ScrollSheet title={nodeById(state.players[state.currentPlayer]!.nodeId).name} open={state.phase === "AWAITING_PASS_BANK" && humanTurn && actionReady}>
        <p>路过银库，可以存取银两，也可以继续赶路。</p>
        <div className="sheet-actions">
          <SheetButton onClick={() => dispatch({ type: "PASS_BANK", mode: "DEPOSIT", amount: 500 })}>存五百两</SheetButton>
          <SheetButton onClick={() => dispatch({ type: "PASS_BANK", mode: "DEPOSIT", amount: Math.floor(player.cash / 2) })}>存一半</SheetButton>
          <SheetButton onClick={() => dispatch({ type: "PASS_BANK", mode: "DEPOSIT", amount: player.cash })}>全存</SheetButton>
          <SheetButton onClick={() => dispatch({ type: "PASS_BANK", mode: "WITHDRAW", amount: 500 })}>取五百两</SheetButton>
          <SheetButton onClick={() => dispatch({ type: "PASS_BANK", mode: "WITHDRAW", amount: player.bank })}>全取</SheetButton>
          <SheetButton kind="lacquer" onClick={() => dispatch({ type: "PASS_BANK", mode: "SKIP" })}>继续赶路</SheetButton>
        </div>
      </ScrollSheet>

      <ScrollSheet title={nodeById(state.players[state.currentPlayer]!.nodeId).name} open={state.phase === "AWAITING_PASS_SHOP" && state.pending?.kind === "shop" && humanTurn && actionReady} wide>
        <p>点一件道具买下，或继续赶路。</p>
        <div className="sheet-cards">
          {state.pending?.kind === "shop"
            ? state.pending.offers.map((itemId) => {
                const buyer = state.players[state.currentPlayer]!;
                const price = shopAskPrice(buyer, itemId);
                const shortfall = Math.max(0, price - buyer.cash);
                return (
                  <button
                    key={itemId}
                    type="button"
                    className={"shop-card" + (shortfall > 0 ? " is-short" : "") + (shortShake === itemId ? " short-shake" : "")}
                    onClick={() => {
                      if (shortfall > 0) refuseShortfall(shortfall, itemId);
                      else dispatch({ type: "PASS_SHOP", action: "BUY", itemId });
                    }}
                  >
                    <ItemGlyph id={itemId} />
                    <b>{itemById(itemId).name}</b>
                    <span>{shortfall > 0 ? "银两不足 · 差" + shortfall + "两" : price + "两"}</span>
                    <small>{itemById(itemId).text}</small>
                  </button>
                );
              })
            : null}
        </div>
        <div className="sheet-actions">
          {player.items[0] ? (
            <SheetButton onClick={() => dispatch({ type: "PASS_SHOP", action: "SELL", itemId: player.items[0]! })}>卖出{itemById(player.items[0]).name}</SheetButton>
          ) : null}
          <SheetButton kind="lacquer" onClick={() => dispatch({ type: "PASS_SHOP", action: "SKIP" })}>继续赶路</SheetButton>
        </div>
      </ScrollSheet>

      <ScrollSheet
        title={nodeById(state.pending && (state.pending.kind === "buy" || state.pending.kind === "upgrade") ? state.pending.nodeId : "M0").name}
        open={state.phase === "AWAITING_LAND_CHOICE" && !!state.pending && humanTurn && actionReady}
      >
        {(() => {
          const buyer = state.players[state.currentPlayer]!;
          const offer = landOffer(state, buyer);
          return (
            <>
              {state.pending?.kind === "buy" ? (
                <p>地价 {state.pending.price} 两 · 空地过路费约 {Math.round((nodeById(state.pending.nodeId).basePrice ?? 0) * 0.2)} 两</p>
              ) : (
                <p>
                  升级 {offer.cost} 两 · 升级后过路费{" "}
                  {nextRent(state, state.pending?.kind === "upgrade" ? state.pending.nodeId : "M0", state.pending?.kind === "upgrade" ? state.pending.nextLevel : 1)} 两
                </p>
              )}
              <div className="sheet-actions">
                <SheetButton kind={offer.shortfall > 0 ? "lacquer" : "ink"} onClick={() => dispatch({ type: "BUY_OR_UPGRADE", accept: false })}>
                  {state.pending?.kind === "buy" ? "放弃" : "暂不升级"}
                </SheetButton>
                <SheetButton
                  kind={offer.shortfall > 0 ? "parchment" : "lacquer"}
                  className={(offer.shortfall > 0 ? "is-short" : "") + (shortShake === "land" ? " short-shake" : "")}
                  onClick={() => {
                    if (offer.shortfall > 0) {
                      refuseShortfall(offer.shortfall, "land");
                      return;
                    }
                    setStamp(true);
                    window.setTimeout(() => setStamp(false), 400);
                    dispatch({ type: "BUY_OR_UPGRADE", accept: true, levels: offer.levels });
                  }}
                >
                  {offer.shortfall > 0 ? "银两不足 · 差" + offer.shortfall + "两" : state.pending?.kind === "buy" ? "买下" : "升级地产"}
                </SheetButton>
              </div>
            </>
          );
        })()}
      </ScrollSheet>

      {state.phase === "AWAITING_DIRECTION" && !state.players[state.currentPlayer]!.isAI && actionReady && state.pending?.kind === "direction" ? (
        <>
          <ForkArrowButtons
            board={boardRef.current}
            canvas={canvasRef.current}
            state={state}
            onPick={(nextNodeId) => dispatch({ type: "CHOOSE_DIRECTION", nextNodeId })}
          />
          <ScrollSheet title="请选择前进方向" open scrim={false}>
            <div className="sheet-actions">
              {state.pending.choices.map((nodeId) => (
                <SheetButton key={nodeId} kind="lacquer" onClick={() => dispatch({ type: "CHOOSE_DIRECTION", nextNodeId: nodeId })}>
                  前往{nodeById(nodeId).name}
                </SheetButton>
              ))}
            </div>
          </ScrollSheet>
        </>
      ) : null}

      <ScrollSheet title="奇遇宝箱" open={(state.phase === "AWAITING_CHEST" && humanTurn && actionReady) || demo === "chest"}>
        <p>点一只箱子打开。</p>
        <div className="chest-stage sheet-chests">
          {[0, 1, 2].map((index) => (
            <button
              key={index}
              type="button"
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
      </ScrollSheet>

      <ScrollSheet title="选择目标" open={!!targetItem} onClose={() => setTargetItem(null)}>
        <div className="sheet-actions">
          {targetItem && itemById(targetItem).needsTarget === "tile"
            ? ["M0", "M3", "M9", "M11", "M14", "M18", "M21", "M22"].map((nodeId) => (
                <SheetButton key={nodeId} onClick={() => { dispatch({ type: "USE_ITEM", itemId: targetItem, targetNodeId: nodeId }); setTargetItem(null); }}>
                  {nodeById(nodeId).name}
                </SheetButton>
              ))
            : targetItem
              ? state.players
                  .filter((seat) => seat.alive && seat.id !== player.id && !(player.heroId === "guojing" && seat.heroId === "huangrong"))
                  .map((seat) => (
                    <SheetButton key={seat.id} onClick={() => { dispatch({ type: "USE_ITEM", itemId: targetItem, targetPlayerId: seat.id, edictMode: "demolish" }); setTargetItem(null); }}>
                      {seat.name}
                    </SheetButton>
                  ))
              : null}
          <SheetButton kind="ink" onClick={() => setTargetItem(null)}>作罢</SheetButton>
        </div>
      </ScrollSheet>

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

      <ScrollSheet title="一统江湖" open={state.phase === "GAME_OVER"}>
        <p>{state.players.find((seat) => seat.id === state.winnerIds[0])?.name ?? "侠客"} 笑傲襄阳。</p>
        <div className="sheet-actions">
          <SheetButton kind="lacquer" onClick={onExit}>再入江湖</SheetButton>
        </div>
      </ScrollSheet>

      <AudioMenu
        open={menuOpen}
        speed={speed}
        overview={overview}
        onClose={() => setMenuOpen(false)}
        onSpeed={setSpeed}
        onOverview={() => setOverview((open) => !open)}
        onExit={onExit}
      />

      <ScrollSheet title="侠客谱" open={profileSeat !== null} onClose={() => setProfileSeat(null)} wide>
        {profileSeat !== null ? <ProfileBody state={state} seatId={profileSeat} /> : null}
      </ScrollSheet>

      <ScrollSheet title="战况" open={scoreOpen} onClose={() => setScoreOpen(false)} wide>
        <div className="score-sheet">
          {state.players.map((seat) => (
            <button
              key={seat.id}
              type="button"
              className={"score-seat" + (seat.id === player.id ? " on" : "") + (seat.alive ? "" : " out")}
              onClick={() => {
                setScoreOpen(false);
                setProfileSeat(seat.id);
              }}
            >
              <Portrait heroId={seat.heroId} expression={seat.expression} size={36} />
              <b>{seat.name}</b>
              <span>{seat.cash.toLocaleString("zh-CN")}两</span>
              <em>地产 {state.properties.filter((prop) => prop.owner === seat.id).length}</em>
            </button>
          ))}
        </div>
      </ScrollSheet>

      <ScrollSheet title={tileId ? nodeById(tileId).name : "地契"} open={!!tileId} onClose={() => setTileId(null)}>
        {tileId ? <TileBody state={state} nodeId={tileId} /> : null}
      </ScrollSheet>
    </div>
  );
}

// Profile sheet listing cash, lots, items, and quirks
function ProfileBody({ state, seatId }: { state: GameState; seatId: number }) {
  const seat = state.players[seatId];
  if (!seat) return null;
  const hero = heroById(seat.heroId);
  const lots = state.properties.filter((prop) => prop.owner === seat.id);
  return (
    <div className="profile-sheet">
      <div className="profile-head">
        <Portrait heroId={seat.heroId} expression={seat.expression} size={72} />
        <div>
          <b>{seat.name}</b>
          <p>{hero.title}</p>
          <p>现银 {seat.cash}两 · 钱庄 {seat.bank}两</p>
        </div>
      </div>
      <p>绝技 {hero.buffName}：{hero.buffText}</p>
      <p>怪癖 {hero.debuffName}：{hero.debuffText}</p>
      <b>所持秘籍</b>
      <div className="sheet-cards">
        {seat.items.length === 0 ? <span>行囊空空</span> : null}
        {seat.items.map((itemId, index) => (
          <span key={itemId + index} className="shop-card">
            <ItemGlyph id={itemId} />
            <b>{itemById(itemId).name}</b>
          </span>
        ))}
      </div>
      <b>名下地产</b>
      <ul className="lot-list">
        {lots.length === 0 ? <li>尚未置地</li> : null}
        {lots.map((prop) => (
          <li key={prop.nodeId}>
            {nodeById(prop.nodeId).name} · {BUILDING_NAMES[prop.level] ?? "空地基"}
          </li>
        ))}
      </ul>
    </div>
  );
}

// Tile sheet for a tapped road stop
function TileBody({ state, nodeId }: { state: GameState; nodeId: string }) {
  const node = nodeById(nodeId);
  const prop = propertyAt(state, nodeId);
  const owner = prop && prop.owner !== null ? state.players[prop.owner] : null;
  const rent = prop && owner ? computeToll(state, owner, prop) : Math.round((node.basePrice ?? 0) * 0.2);
  return (
    <div className="tile-sheet">
      <p>{node.zone === "unlucky" ? "恶人谷险地" : node.zone === "heaven" ? "侠客岛奇遇" : "襄阳街巷"}</p>
      {prop ? (
        <>
          <p>{owner ? owner.name + "的产业" : "尚未有主"} · {BUILDING_NAMES[prop.level] ?? "空地基"}</p>
          <p>地价 {node.basePrice ?? 0}两 · 过路费约 {rent}两</p>
        </>
      ) : (
        <p>此处不是民宅，路过自有际遇。</p>
      )}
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
  if (rolling && diceFace !== null) return player.name + " 掷出 " + diceFace + " 点！";
  if (presenting) return player.name + " 正在赶路…";
  if (state.phase === "AWAITING_DIRECTION" && !state.players[state.currentPlayer]!.isAI) return "请选择前进方向！";
  if (player.isAI) return "电脑·" + player.name + " 行动中";
  if (canRoll) return "轮到" + player.name + "，点「掷骰子」出发";
  if (state.phase === "AWAITING_LAND_CHOICE") return "停在地产上：买下、升级，或先放弃。";
  if (state.phase === "AWAITING_PASS_BANK") return "大宋银库：存钱、取钱，或继续赶路。";
  if (state.phase === "AWAITING_PASS_SHOP") return "路过店铺：买一件道具，或继续赶路。";
  if (state.phase === "AWAITING_CHEST") return "奇遇宝箱：点一只箱子打开。";
  return "轮到" + player.name + "行动";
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
  state,
  onPick,
}: {
  board: WorldBoard;
  canvas: HTMLCanvasElement | null;
  state: GameState;
  onPick: (nextNodeId: string) => void;
}) {
  const [spots, setSpots] = useState<
    { id: string; x: number; y: number; originX: number; originY: number; moved: boolean; dir: string }[]
  >([]);
  const choiceKey = state.pending?.kind === "direction" ? state.pending.choices.join(",") : "";
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      if (canvas) {
        const next = getForkArrows(state, board.camera, readForkViewport(canvas, readSafeInsets()), nodeWorld).map((arrow) => ({
          id: arrow.id,
          x: arrow.x,
          y: arrow.y,
          originX: arrow.originX,
          originY: arrow.originY,
          moved: arrow.moved,
          dir: arrow.dir,
        }));
        setSpots((prev) => (sameSpots(prev, next) ? prev : next));
      } else {
        setSpots([]);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [board, canvas, state, choiceKey]);

  return (
    <>
      <svg className="fork-leaders" aria-hidden="true">
        {spots
          .filter((spot) => spot.moved)
          .map((spot) => (
            <line key={spot.id} x1={spot.x} y1={spot.y} x2={spot.originX} y2={spot.originY} />
          ))}
      </svg>
      {spots.map((spot) => (
        <button
          key={spot.id}
          type="button"
          className="fork-arrow-btn"
          style={{ left: spot.x, top: spot.y }}
          aria-label="向这个方向前进"
          onClick={() => onPick(spot.id)}
        >
          <img src={inlineForkUrl(spot.dir)} alt="前进方向" />
        </button>
      ))}
    </>
  );
}

let cachedInsets: { top: number; right: number; bottom: number; left: number } | null = null;
let cachedInsetKey = "";

// Read env(safe-area-inset-*) from a hidden probe, reusing the last viewport size
function readSafeInsets(): { top: number; right: number; bottom: number; left: number } {
  const key = window.innerWidth + "x" + window.innerHeight;
  if (cachedInsets && cachedInsetKey === key) return cachedInsets;
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)";
  document.body.appendChild(probe);
  const style = getComputedStyle(probe);
  cachedInsets = {
    top: parseFloat(style.paddingTop) || 0,
    right: parseFloat(style.paddingRight) || 0,
    bottom: parseFloat(style.paddingBottom) || 0,
    left: parseFloat(style.paddingLeft) || 0,
  };
  cachedInsetKey = key;
  probe.remove();
  return cachedInsets;
}

// True when fork arrow screen spots have not moved
function sameSpots(
  prev: { id: string; x: number; y: number; originX: number; originY: number; moved: boolean; dir: string }[],
  next: { id: string; x: number; y: number; originX: number; originY: number; moved: boolean; dir: string }[],
): boolean {
  if (prev.length !== next.length) return false;
  return prev.every((spot, index) => {
    const other = next[index]!;
    return (
      spot.id === other.id &&
      spot.dir === other.dir &&
      Math.abs(spot.x - other.x) < 0.5 &&
      Math.abs(spot.y - other.y) < 0.5 &&
      Math.abs(spot.originX - other.originX) < 0.5 &&
      Math.abs(spot.originY - other.originY) < 0.5
    );
  });
}

// Shop price after 黄蓉's discount
function shopAskPrice(player: PlayerState, itemId: ItemId): number {
  const raw = itemById(itemId).price;
  return Math.round(player.heroId === "huangrong" ? raw * 0.75 : raw);
}

// Cash needed for the buy or upgrade currently on the sheet
function landOffer(state: GameState, player: PlayerState): { cost: number; levels: 1 | 2; shortfall: number } {
  if (state.pending?.kind === "buy") {
    return { cost: state.pending.price, levels: 1, shortfall: Math.max(0, state.pending.price - player.cash) };
  }
  if (state.pending?.kind === "upgrade") {
    const prop = propertyAt(state, state.pending.nodeId);
    const one = state.pending.cost;
    const two =
      state.pending.maxLevels >= 2 && prop
        ? one + upgradeCost(player, nodeById(prop.nodeId).basePrice ?? 0, prop.level + 2)
        : one;
    const levels: 1 | 2 = state.pending.maxLevels >= 2 && player.cash >= two ? 2 : 1;
    const cost = levels === 2 ? two : one;
    return { cost, levels, shortfall: Math.max(0, cost - player.cash) };
  }
  return { cost: 0, levels: 1, shortfall: 0 };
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
