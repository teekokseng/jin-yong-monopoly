import { useEffect, useRef, useState } from "react";
import { soundEngine } from "../audio/soundEngine.ts";
import { wuxiaAudio } from "../audio/wuxiaAudioV5.ts";
import { heroById } from "../data/characters.ts";
import { itemById } from "../data/items.ts";
import { activateBoard, boardFromSearch, boardIdFromSaved, boardViewOf } from "../data/board.ts";
import { clearMatch, loadMatch, loadRoom, saveMatch, saveRoom } from "./matchStore.ts";
import { createOnlineRoom, fetchOnlineRoom, onlineEnabled, saveOnlineRoom } from "./onlineRoom.ts";
import { BUILDING_NAMES, MAP_V2, mainNodeIds, nodeById, startNodeId } from "../data/mapV2.ts";
import { startExitNodeId } from "../data/boardGraph.ts";
import { computeToll, landWorth, netWorth, ownsDistrict, propertyAt, upgradeCost } from "../engine/characters.ts";
import { nodeWorld, setBoardView } from "../world/tilemap.ts";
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
  canShowPrompt,
  presentationCaughtUp,
  PRESENTER_FAILSAFE_MS,
  PROMPT_POSE_MS,
  shouldFailsafeSnap,
  snapPresenter,
  tickPresenter,
} from "./presenter.ts";
import { chestAriaLabel, CHEST_LABELS, CHEST_OPEN_MS, CHEST_REVEAL_MS, chestFailsafeAction, chestOpenEventSeq, chestOpenPrompt, chestPickLocked, chestResultMessage, chestSheetStaysOpen, makeChestPick, makeChestSession, noteChestPick, pickChest, resetChestSession, unlockChestSession } from "./chestPick.ts";
import { confirmShopBuy, makeShopPick, selectShopItem, shopBuyLabel } from "./shopPick.ts";
import { chestClosedUrl, chestOpenUrl, heroMoodUrl, playerBuildingUrl, portraitUrl, preloadAssets, preloadMiniLqip, preloadMiniStage, preloadSecondaryAssets, standeeUrl } from "../renderer/assetLoader.ts";
import { heroQuip } from "./pass15Copy.ts";
import { buildingLevelName } from "../renderer/buildingManifest.ts";
import { inlineDiceUrl, inlineForkUrl } from "../inlineAssets.ts";
import { WorldBoard } from "../renderer/worldBoard.ts";
import { ItemGlyph, Portrait } from "./portraits.tsx";
import { ClassicHud } from "./ClassicHud.tsx";
import { TitleScreen } from "./TitleScreen.tsx";
import { AudioMenu } from "./AudioMenu.tsx";
import { ScrollSheet, SheetButton } from "./ScrollSheet.tsx";
import { placePromptNearHero } from "./promptPlace.ts";
import { useLayoutMode } from "./useLayoutMode.ts";
import { getForkArrows, hitForkArrow, readForkViewport, readHudAvoidRects } from "./forkArrows.ts";
import { loadUiKit } from "./kitLoader.ts";
import { P12Icon, P12Medal } from "./p12Icon.tsx";

interface OutcomeToast {
  text: string;
  amount?: number;
  payerId?: number;
  gain: boolean;
}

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

  // Point the painted board and camera at a saved or newly chosen board
  function openBoard(boardId: "v3" | "v4") {
    activateBoard(boardId);
    const view = boardViewOf(boardId);
    setBoardView(boardId, view.width, view.height);
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const roomId = params.get("room");
    if (onlineEnabled && roomId) {
      void fetchOnlineRoom(roomId).then((remote) => {
        if (remote) {
          openBoard(boardIdFromSaved(remote));
          setState(remote);
          setScreen("game");
          return;
        }
        const saved = loadMatch();
        if (saved && saved.phase !== "GAME_OVER") {
          openBoard(boardIdFromSaved(saved));
          setState(saved);
          setScreen("game");
        }
      });
      return;
    }
    const saved = loadMatch();
    if (saved && saved.phase !== "GAME_OVER") {
      openBoard(boardIdFromSaved(saved));
      setState(saved);
      setScreen("game");
    }
  }, []);

  useEffect(() => {
    if (!state) return;
    saveMatch(state);
    const roomId = new URLSearchParams(window.location.search).get("room");
    if (onlineEnabled && roomId) void saveOnlineRoom(roomId, state);
    else if (roomId) saveRoom(roomId, state);
  }, [state]);

  useEffect(() => {
    if (!onlineEnabled || !state?.onlineRoom) return;
    const roomId = new URLSearchParams(window.location.search).get("room");
    if (!roomId) return;
    const timer = window.setInterval(() => {
      void fetchOnlineRoom(roomId).then((remote) => {
        if (!remote) return;
        setState((current) => (current && remote.seq > current.seq ? remote : current));
      });
    }, 800);
    return () => window.clearInterval(timer);
  }, [state?.onlineRoom, state?.seq]);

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
            const params = new URLSearchParams(window.location.search);
            const roomId = params.get("room");
            const onlineRoom = onlineEnabled && (params.get("online") === "1" || Boolean(roomId));
            const joined = onlineRoom && roomId ? loadRoom(roomId) : null;
            if (joined) {
              openBoard(boardIdFromSaved(joined.state));
              setState(joined.state);
              setScreen("game");
              return;
            }
            const boardId = boardFromSearch(window.location.search);
            openBoard(boardId);
            const created = createGame({
              seed,
              mode,
              dongfangUnlocked: unlocked,
              debugCheats: params.get("debug") === "1" && !onlineRoom,
              onlineRoom,
              boardId,
              players: draft.map((seat) => ({ heroId: seat.heroId, isAI: seat.isAI })),
            });
            const started = startMatch(created).state;
            saveMatch(started);
            if (roomId) saveRoom(roomId, started);
            setState(started);
            setScreen("game");
          }}
          onCreateRoom={(draft, mode, seed) => {
            soundEngine.unlock();
            wuxiaAudio.setMood("board");
            const boardId = boardFromSearch(window.location.search);
            openBoard(boardId);
            const created = createGame({
              seed,
              mode,
              dongfangUnlocked: unlocked,
              debugCheats: false,
              onlineRoom: true,
              boardId,
              players: draft.map((seat) => ({ heroId: seat.heroId, isAI: seat.isAI })),
            });
            const started = startMatch(created).state;
            void createOnlineRoom(started).then((roomId) => {
              const url = new URL(window.location.href);
              url.searchParams.set("room", roomId);
              url.searchParams.set("online", "1");
              window.history.replaceState(null, "", url);
              sessionStorage.setItem("jy_room_host", roomId);
              saveMatch(started);
              setState(started);
              setScreen("game");
            });
          }}
          onJoinRoom={(roomId) => {
            soundEngine.unlock();
            wuxiaAudio.setMood("board");
            void fetchOnlineRoom(roomId).then((remote) => {
              if (!remote) return;
              const url = new URL(window.location.href);
              url.searchParams.set("room", roomId.trim().toUpperCase());
              url.searchParams.set("online", "1");
              window.history.replaceState(null, "", url);
              openBoard(boardIdFromSaved(remote));
              setState(remote);
              setScreen("game");
            });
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
        clearMatch();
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
  const [cameraReady, setCameraReady] = useState(false);
  const [heroAnchor, setHeroAnchor] = useState<{ x: number; y: number } | null>(null);
  const [holding, setHolding] = useState(false);
  const [toast, setToast] = useState<OutcomeToast | null>(null);
  const [shortShake, setShortShake] = useState("");
  const shortToastTimer = useRef(0);
  const [overview, setOverview] = useState(false);
  const [shownSeat, setShownSeat] = useState(0);
  const pendingSync = useRef<{ state: GameState; events: GameEvent[] } | null>(null);
  const diceTimer = useRef(0);
  const holdTimer = useRef(0);
  const toastLock = useRef(false);
  const pendingToast = useRef<OutcomeToast | null>(null);
  const pendingChest = useRef("");
  const promptReadyAt = useRef(0);
  const [targetItem, setTargetItem] = useState<ItemId | null>(null);
  const [cheat, setCheat] = useState("");
  const [cheatOpen, setCheatOpen] = useState(false);
  const [cutin, setCutin] = useState<{ heroId: HeroId; title: string } | null>(null);
  const [chestUi, setChestUi] = useState(makeChestPick());
  const [chestReward, setChestReward] = useState("");
  const [chestLatched, setChestLatched] = useState(false);
  const chestTimer = useRef(0);
  const chestSession = useRef(makeChestSession());
  const chestDispatchTimer = useRef(0);
  const chestPickSent = useRef(false);
  const dispatchRef = useRef<(cmd: GameCommand) => boolean>(() => false);
  const [shopPick, setShopPick] = useState(makeShopPick());
  const [shopOpen, setShopOpen] = useState<ItemId | null>(null);
  const [bagOpenItem, setBagOpenItem] = useState<string | null>(null);
  const behindSince = useRef(0);
  const failsafeWarned = useRef(false);
  const lastPresented = useRef(state.seq);
  const [stamp, setStamp] = useState(false);
  const [demo, setDemo] = useState<"chest" | "mini" | null>(null);
  const [forkFlash, setForkFlash] = useState<string | null>(null);
  const [forkFlashSpot, setForkFlashSpot] = useState<{ x: number; y: number; dir: string } | null>(null);
  const forkChimeAt = useRef("");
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
  const caughtUp = presentedSeq >= eventSeqOf(state);
  const presenting = busy || rolling || holding || !caughtUp;
  const canRoll = humanTurn && state.phase === "PRE_ROLL" && !presenting;
  const heroOnTile = boardRef.current.heroOnLandingTile(state);
  const poseReady = performance.now() >= promptReadyAt.current && !holding && !busy && !rolling;
  const promptOpen = canShowPrompt(presentedSeq, eventSeqOf(state), heroOnTile, poseReady, cameraReady);
  const actionReady = promptOpen;
  const chestLocked = chestPickLocked(state.phase, chestUi.index);
  const debugOn = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("debug") === "1" && !state.onlineRoom;

  useEffect(() => {
    if (!debugOn) {
      delete (window as Window & { __jy?: unknown }).__jy;
      return;
    }
    const lots: Record<string, { owner: number | null; level: number }> = {};
    for (const prop of state.properties) lots[prop.nodeId] = Object.freeze({ owner: prop.owner, level: prop.level });
    const prev = (window as Window & { __jy?: { presented?: unknown } }).__jy;
    (window as Window & { __jy?: unknown }).__jy = {
      seq: state.seq,
      players: state.players.map((seat) => ({ id: seat.id, tile: seat.nodeId, cash: seat.cash })),
      lots,
      presented: prev?.presented,
    };
  }, [state, debugOn]);

  // Chime once when the fork prompt itself appears
  useEffect(() => {
    if (!(state.phase === "AWAITING_DIRECTION" && humanTurn && actionReady && state.pending?.kind === "direction")) return;
    const key = state.turnSerial + ":" + state.currentPlayer + ":" + state.players[state.currentPlayer]!.nodeId;
    if (forkChimeAt.current === key) return;
    forkChimeAt.current = key;
    wuxiaAudio.playFork();
  }, [state.phase, state.turnSerial, state.currentPlayer, state.pending, state.players, humanTurn, actionReady]);

  stateRef.current = state;
  dispatchRef.current = dispatch;
  speedRef.current = speed;
  boardRef.current.speed = speed;
  boardRef.current.camera.overview = overview;
  boardRef.current.showTurnMark = canRoll;
  boardRef.current.tilesAcross = tiles;

  // Answer a fork tap at once: gold flash, turn, crouch, and the pick tock
  function pickFork(nextNodeId: string) {
    const arrow = document.querySelector('.fork-arrow-btn[data-fork="' + nextNodeId + '"]') as HTMLElement | null;
    const sheetBtn = [...document.querySelectorAll(".fork-choices .sheet-btn")].find((btn) => btn.querySelector("[data-fork='" + nextNodeId + "']")) as HTMLElement | undefined;
    arrow?.classList.add("picked");
    sheetBtn?.classList.add("picked");
    if (arrow) {
      const box = arrow.getBoundingClientRect();
      setForkFlashSpot({ x: box.left + box.width / 2, y: box.top + box.height / 2, dir: arrow.dataset.dir || "right" });
    }
    setForkFlash(nextNodeId);
    boardRef.current.acknowledgeForkPick(nextNodeId);
    wuxiaAudio.unlock();
    wuxiaAudio.playForkPick();
    dispatch({ type: "CHOOSE_DIRECTION", nextNodeId });
    window.setTimeout(() => {
      setForkFlash((current) => (current === nextNodeId ? null : current));
      setForkFlashSpot(null);
    }, 140);
  }

  // Hold the next turn so a rent toast stays readable
  function holdFor(ms: number) {
    window.clearTimeout(holdTimer.current);
    setHolding(true);
    holdTimer.current = window.setTimeout(() => setHolding(false), ms);
  }

  // Keep every prompt closed until the landing pose has played
  function armPromptPose() {
    promptReadyAt.current = performance.now() + PROMPT_POSE_MS;
    holdFor(PROMPT_POSE_MS);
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
    if (event.type === "buy_land" || event.type === "upgrade_land") soundEngine.play("collect_gold");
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
        armPromptPose();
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
      armPromptPose();
    }
  }

  // Queue resolved events; the presenter walks them one tile at a time
  function playBoard(next: GameState, events: GameEvent[]) {
    enqueuePresentation(presenterRef.current, events, eventSeqOf(next));
    settledRef.current = false;
    setBusy(true);
    const openSeq = chestOpenEventSeq(events);
    if (openSeq !== null) {
      chestSession.current = resetChestSession(chestSession.current, openSeq, performance.now());
      setChestUi(makeChestPick());
      setChestReward("");
      setChestLatched(false);
    }
    const chestMessage = chestPickSent.current ? chestResultMessage(events) : "";
    chestPickSent.current = false;
    if (chestMessage) {
      const hit = events.find((event) => event.message === chestMessage);
      const who = next.players[hit?.playerId ?? stateRef.current.currentPlayer];
      if (who && !who.isAI) pendingChest.current = chestMessage;
      chestSession.current = unlockChestSession(chestSession.current);
      setChestUi(makeChestPick());
    } else {
      const note = outcomeToast(next, events);
      if (note) pendingToast.current = note;
    }
    pumpPresenter(0);
  }

  // Dispatch a command, play juice, and keep React state in sync
  function dispatch(cmd: GameCommand): boolean {
    if (cmd.type === "PICK_CHEST" || cmd.type === "CHEST_PICK") chestPickSent.current = true;
    let result = applyCommand(stateRef.current, cmd);
    if (result.events.some((event) => event.type === "reject")) chestPickSent.current = false;
    if (result.events.some((event) => event.type === "reject")) {
      soundEngine.play("debuff_trigger");
      return false;
    }
    const opener = result.state.players[result.state.currentPlayer];
    if (
      result.state.phase === "AWAITING_DIRECTION" &&
      result.state.pending?.kind === "direction" &&
      opener &&
      opener.nodeId === startNodeId() &&
      opener.lastNodeId === null &&
      opener.turnsTaken === 1 &&
      result.state.pending.choices.includes(startExitNodeId())
    ) {
      const walked = applyCommand(result.state, { type: "CHOOSE_DIRECTION", nextNodeId: startExitNodeId() });
      if (!walked.events.some((event) => event.type === "reject")) {
        result = { state: walked.state, events: result.events.concat(walked.events) };
      }
    }
    const acting = stateRef.current.currentPlayer;
    boardRef.current.flyToSeat(acting);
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
      setScoreOpen(false);
      setProfileSeat(null);
      setBagOpen(false);
      setMenuOpen(false);
      setTileId(null);
      return;
    }
    const walker = state.players[state.currentPlayer];
    const human = state.players.find((seat) => !seat.isAI) ?? walker;
    const left = state.maxRounds ? state.maxRounds - state.round + 1 : null;
    const lastFive = left !== null && left > 0 && left <= 5;
    const danger = Boolean(human && (human.cash < 200 || human.zone === "unlucky" || lastFive));
    wuxiaAudio.setMood(danger ? "danger" : "board");
  }, [state.phase, state.currentPlayer, state.players, state.round, state.maxRounds]);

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
      const viewW = Math.max(1, wrap?.clientWidth || canvas.clientWidth);
      const viewH = Math.max(1, wrap?.clientHeight || canvas.clientHeight);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const ctx = canvas.getContext("2d")!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const box = canvas.getBoundingClientRect();
      board.setHudAvoid(readHudAvoidRects(), { left: box.left, top: box.top, right: box.right, bottom: box.bottom });
      pumpPresenter(dt * 1000);
      board.tick(stateRef.current, dt, viewW, viewH);
      // A run that just crossed a tile picks up the next one in this same frame
      if (board.betweenTiles()) pumpPresenter(0);
      board.draw(ctx, stateRef.current, viewW, viewH);
      if (new URLSearchParams(window.location.search).get("debug") === "1") {
        const host = window as Window & { __jy?: Record<string, unknown> };
        const rect = canvas.getBoundingClientRect();
        const prev = host.__jy ?? {};
        host.__jy = {
          ...prev,
          presented: {
            seq: presenterRef.current.presentedSeq,
            camera: { x: board.camera.x, y: board.camera.y, scale: board.camera.scale, viewW: rect.width, viewH: rect.height },
            players: board.presentedHeroes().map((hero) => ({
              id: hero.id,
              tile: hero.tile,
              x: rect.left + (hero.x - board.camera.x) * board.camera.scale + rect.width / 2,
              y: rect.top + (hero.y - board.camera.y) * board.camera.scale + rect.height / 2,
            })),
          },
        };
      }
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

  // Keep the chest sheet latched while the engine is still awaiting, and recover a stuck pick
  useEffect(() => {
    if (state.phase === "AWAITING_CHEST" && humanTurn && actionReady) {
      if (chestSession.current.openSeq === 0) {
        chestSession.current = resetChestSession(chestSession.current, state.seq, performance.now());
        setChestUi(makeChestPick());
      } else if (chestSession.current.openedAt === 0) {
        chestSession.current = { ...chestSession.current, openedAt: performance.now() };
      }
      setChestLatched(true);
    }
    if (state.phase !== "AWAITING_CHEST") setChestLatched(false);
  }, [state.phase, state.seq, humanTurn, actionReady]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const live = stateRef.current;
      const action = chestFailsafeAction(chestSession.current, live.phase, performance.now());
      if (action.kind === "resend") {
        chestSession.current = { ...chestSession.current, pickedAt: performance.now() };
        const accepted = dispatchRef.current({ type: "PICK_CHEST", index: action.index });
        if (!accepted && stateRef.current.phase === "AWAITING_CHEST") {
          chestSession.current = unlockChestSession(chestSession.current);
          setChestUi(makeChestPick());
        }
      } else if (action.kind === "unlock") {
        chestSession.current = unlockChestSession(chestSession.current);
        setChestUi(makeChestPick());
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const animating = boardRef.current.isAnimating() || pendingSync.current !== null || !presentationCaughtUp(presenterRef.current, eventSeqOf(stateRef.current));
      setBusy((prev) => (prev === animating ? prev : animating));
      if (!animating && !rolling && !pendingToast.current && !toastLock.current) {
        setDiceFace(null);
        const seat = stateRef.current.currentPlayer;
          boardRef.current.flyToSeat(seat);
        setShownSeat((prev) => (prev === seat ? prev : seat));
      }
      const poseReadyNow = performance.now() >= promptReadyAt.current && !holding;
      const cameraReadyNow = boardRef.current.landingCameraReady(stateRef.current);
      setCameraReady((prev) => (prev === cameraReadyNow ? prev : cameraReadyNow));
      const canvas = canvasRef.current;
      if (canvas) {
        const box = canvas.getBoundingClientRect();
        const nextAnchor = boardRef.current.heroScreenPoint(box, stateRef.current.currentPlayer);
        setHeroAnchor((prev) => {
          if (!nextAnchor) return prev;
          if (prev && Math.abs(prev.x - nextAnchor.x) < 0.5 && Math.abs(prev.y - nextAnchor.y) < 0.5) return prev;
          return nextAnchor;
        });
      }
      if (!animating && !rolling && canShowPrompt(presenterRef.current.presentedSeq, eventSeqOf(stateRef.current), boardRef.current.heroOnLandingTile(stateRef.current), poseReadyNow, cameraReadyNow)) {
          if (pendingChest.current) {
            const message = pendingChest.current;
            pendingChest.current = "";
            setChestReward(message);
            window.clearTimeout(chestTimer.current);
            chestTimer.current = window.setTimeout(() => {
              setChestReward("");
              setChestUi(makeChestPick());
              chestSession.current = unlockChestSession(chestSession.current);
            }, CHEST_REVEAL_MS);
          }
          if (pendingToast.current && !toastLock.current) {
          toastLock.current = true;
          setToast(pendingToast.current);
          pendingToast.current = null;
          const wait = 1300;
          holdFor(wait);
          window.setTimeout(() => {
            setToast(null);
            toastLock.current = false;
          }, wait);
        }
      }
    }, 80);
    return () => window.clearInterval(timer);
  }, [rolling, speed]);

  useEffect(() => {
    // Snap a hidden tab back to the live board, and snap if presentation stalls
    const snapToLive = () => {
      const live = stateRef.current;
      pendingSync.current = null;
      setRolling(false);
      snapPresenter(presenterRef.current, eventSeqOf(live));
      boardRef.current.settlePresentation(live);
      presentedSeqRef.current = live.seq;
      lastPresented.current = live.seq;
      setPresentedSeq(live.seq);
      settledRef.current = true;
      setBusy(false);
      behindSince.current = 0;
    };
    const onVis = () => {
      if (document.visibilityState === "visible") snapToLive();
    };
    document.addEventListener("visibilitychange", onVis);
    const failsafe = window.setInterval(() => {
      const live = stateRef.current;
      const presented = presenterRef.current.presentedSeq;
      if (presented !== lastPresented.current) {
        lastPresented.current = presented;
        behindSince.current = performance.now();
      }
      if (presented < eventSeqOf(live)) {
        if (!behindSince.current) behindSince.current = performance.now();
        if (shouldFailsafeSnap(performance.now() - behindSince.current, presented, eventSeqOf(live))) {
          if (!failsafeWarned.current) {
            console.warn("presenter failsafe snap", presented, eventSeqOf(live));
            failsafeWarned.current = true;
          }
          snapToLive();
        }
      } else behindSince.current = 0;
    }, 250);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.clearInterval(failsafe);
    };
  }, []);

  useEffect(() => {
    if (state.phase === "GAME_OVER") return;
    if (state.phase === "AWAITING_MINIGAME" && !state.players[state.currentPlayer]!.isAI) return;
    if (!state.players[state.currentPlayer]!.isAI) return;
    if (presenting) return;
    if (state.onlineRoom) {
      const roomId = new URLSearchParams(window.location.search).get("room");
      if (!roomId || sessionStorage.getItem("jy_room_host") !== roomId) return;
    }
    boardRef.current.flyToSeat(state.currentPlayer);
    const timer = window.setTimeout(() => {
      if (boardRef.current.isAnimating() || pendingSync.current) return;
      if (!presentationCaughtUp(presenterRef.current, eventSeqOf(stateRef.current))) return;
      const cmd = chooseAiCommand(stateRef.current);
      if (!dispatch(cmd)) {
        const phase = stateRef.current.phase;
        if (phase === "AWAITING_PASS_BANK") dispatch({ type: "PASS_BANK", mode: "SKIP" });
        else if (phase === "AWAITING_PASS_SHOP") dispatch({ type: "PASS_SHOP", action: "SKIP" });
        else if (phase === "AWAITING_LAND_CHOICE") dispatch({ type: "BUY_OR_UPGRADE", accept: false });
        else if (phase === "AWAITING_JAIL") dispatch({ type: "JAIL_ESCAPE", accept: true });
        else if (phase === "AWAITING_DIRECTION" && stateRef.current.pending?.kind === "direction") {
          dispatch({ type: "CHOOSE_DIRECTION", nextNodeId: stateRef.current.pending.choices[0]! });
        } else if (phase === "PRE_ROLL") dispatch({ type: "ROLL_DICE" });
      }
    }, Math.round(600 / speed) + 400);
    return () => window.clearTimeout(timer);
  }, [state, speed, presenting]);

  useEffect(() => {
    const miniIds = MAP_V2.filter((node) => node.type === "minigame").map((node) => node.id);
    const nearMini = state.players.some(
      (seat) => seat.alive && miniIds.some((nodeId) => hopDistance(seat.nodeId, nodeId) <= 12),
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
        if (pick) pickFork(pick);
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
    setToast({ text: "银两不足 · 差" + shortfall + "两", amount: -shortfall, payerId: state.currentPlayer, gain: false });
    window.clearTimeout(shortToastTimer.current);
    window.setTimeout(() => setShortShake(""), 280);
    shortToastTimer.current = window.setTimeout(() => setToast(null), 1300);
  }

  // Use a bag item, asking for a target when needed
  function useBagItem(itemId: ItemId) {
    const def = itemById(itemId);
    if (def.needsTarget === "none") dispatch({ type: "USE_ITEM", itemId });
    else if (def.needsTarget === "dice") setDicePick(true);
    else setTargetItem(itemId);
  }

  return (
    <div className={"game-stage layout-" + layout + (state.phase === "GAME_OVER" ? " game-over" : "")}>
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
            pickFork(arrow);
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

      {forkFlashSpot ? (
        <img
          className="fork-pick-flash"
          src={inlineForkUrl(forkFlashSpot.dir)}
          alt=""
          style={{ left: forkFlashSpot.x, top: forkFlashSpot.y }}
        />
      ) : null}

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
        actingId={state.currentPlayer}
        onRoll={() => roll()}
        onToggleBag={() => setBagOpen((open) => !open)}
        onOpenMenu={() => setMenuOpen(true)}
        onOverviewHold={setOverview}
        onUseItem={useBagItem}
        onOpenProfile={setProfileSeat}
        onOpenScoreboard={() => setScoreOpen(true)}
      />

      {diceFace !== null && (rolling || busy) ? (
        <div className="dice-callout">
          <DiceCube face={diceFace} ms={Math.round(600 / speed)} />
          <span className={rolling ? "dice-result" : "dice-result shown"}>掷出 {diceFace} 点！</span>
        </div>
      ) : null}

      {toast ? (
        <div className="rent-toast p12-scroll near-hero" style={heroAnchor ? (() => {
          const placed = placePromptNearHero(heroAnchor, { w: Math.min(520, window.innerWidth - 24), h: 56 }, { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight });
          return { left: placed.left, top: placed.top, width: placed.right - placed.left };
        })() : undefined}>
          <P12Medal seatId={toast.payerId ?? player.id} size={36}>
            <img className="portrait" src={portraitUrl(state.players[toast.payerId ?? player.id]?.heroId ?? player.heroId)} alt="" />
          </P12Medal>
          <span>{toast.text}</span>
          {toast.amount !== undefined ? (
            <b className={toast.gain ? "gain" : "loss"}>
              <i className="p12-coin" />
              {(toast.amount > 0 ? "+" : "−") + Math.abs(toast.amount) + "两"}
            </b>
          ) : null}
        </div>
      ) : null}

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

      <ScrollSheet
        title="大宋钱庄"
        subtitle={nodeById(state.players[state.currentPlayer]!.nodeId).name}
        open={state.phase === "AWAITING_PASS_BANK" && humanTurn && actionReady}
        sheetClass="bank-sheet"
        anchor={heroAnchor}
        footer={
          <SheetButton kind="lacquer" onClick={() => dispatch({ type: "PASS_BANK", mode: "SKIP" })}>
            继续赶路
          </SheetButton>
        }
      >
        <div className="bank-balances">
          <div className="p12-inset">
            <i className="p12-coin" />
            <span>随身现银</span>
            <b className="p12-num">{player.cash.toLocaleString("zh-CN")} 两</b>
          </div>
          <div className="p12-inset">
            <i className="p12-ingot" />
            <span>钱庄存款</span>
            <b className="p12-num">{player.bank.toLocaleString("zh-CN")} 两</b>
          </div>
        </div>
        <p className="p12-section">
          <P12Icon name="deposit" /> 存入
        </p>
        <div className="bank-row deposit">
          <SheetButton onClick={() => dispatch({ type: "PASS_BANK", mode: "DEPOSIT", amount: 500 })}>
            存500两
            <small>实际存入 {Math.min(500, player.cash)} 两</small>
          </SheetButton>
          <SheetButton onClick={() => dispatch({ type: "PASS_BANK", mode: "DEPOSIT", amount: Math.floor(player.cash / 2) })}>
            存一半
            <small>实际存入 {Math.floor(player.cash / 2)} 两</small>
          </SheetButton>
          <SheetButton onClick={() => dispatch({ type: "PASS_BANK", mode: "DEPOSIT", amount: player.cash })}>
            全存
            <small>实际存入 {player.cash} 两</small>
          </SheetButton>
        </div>
        <p className="p12-section">
          <P12Icon name="withdraw" /> 取出
        </p>
        <div className="bank-row withdraw">
          <SheetButton kind="ink" onClick={() => dispatch({ type: "PASS_BANK", mode: "WITHDRAW", amount: 500 })}>
            取500两
            <small>实际取出 {Math.min(500, player.bank)} 两</small>
          </SheetButton>
          <SheetButton kind="ink" onClick={() => dispatch({ type: "PASS_BANK", mode: "WITHDRAW", amount: player.bank })}>
            全取
            <small>实际取出 {player.bank} 两</small>
          </SheetButton>
        </div>
      </ScrollSheet>

      <ScrollSheet
        title={nodeById(state.players[state.currentPlayer]!.nodeId).name}
        subtitle="道具铺"
        open={state.phase === "AWAITING_PASS_SHOP" && state.pending?.kind === "shop" && humanTurn && actionReady}
        wide
        anchor={heroAnchor}
        footer={
          <>
            {player.items[0] ? (
              <SheetButton onClick={() => dispatch({ type: "PASS_SHOP", action: "SELL", itemId: player.items[0]! })}>卖出{itemById(player.items[0]).name}</SheetButton>
            ) : null}
            <SheetButton
              kind="parchment"
              onClick={() => {
                setShopPick(makeShopPick());
                dispatch({ type: "PASS_SHOP", action: "SKIP" });
              }}
            >
              继续赶路
            </SheetButton>
          </>
        }
      >
        {(() => {
          const buyer = state.players[state.currentPlayer]!;
          const slots = heroById(buyer.heroId).itemSlots;
          const full = buyer.items.length >= slots;
          return (
            <>
              <p className="shop-wallet">
                <i className="p12-coin" /> 现银 {buyer.cash.toLocaleString("zh-CN")}两 · 行囊 {buyer.items.length}/{slots}
                {full ? " · 行囊已满" : ""}
              </p>
              <div className="shop-rows">
                {state.pending?.kind === "shop"
                  ? state.pending.offers.map((itemId) => {
                      const price = shopAskPrice(buyer, itemId);
                      const shortfall = Math.max(0, price - buyer.cash);
                      const selected = shopPick.selected === itemId;
                      return (
                        <div key={itemId} className="shop-item-block">
                          <div
                            className={"shop-row p12-inset" + (selected ? " on" : "") + (shortfall > 0 ? " is-short" : "")}
                            onClick={() => {
                              setShopPick(selectShopItem(shopPick, itemId));
                              setShopOpen((current) => (current === itemId ? null : itemId));
                            }}
                          >
                            <ItemGlyph id={itemId} />
                            <div>
                              <b>{itemById(itemId).name}</b>
                              <p>{itemById(itemId).text}</p>
                            </div>
                            <button
                              type="button"
                              className={"shop-price p12-btn " + (selected && shortfall === 0 && !full ? "vermilion" : "gold") + (shortfall > 0 || full ? " is-short" : "") + (shortShake === itemId ? " short-shake" : "")}
                              disabled={full}
                              onClick={(event) => {
                                event.stopPropagation();
                                setShopPick(selectShopItem(shopPick, itemId));
                                if (full) return;
                                if (shortfall > 0) {
                                  refuseShortfall(shortfall, itemId);
                                  return;
                                }
                                if (selected) {
                                  const bought = confirmShopBuy(selectShopItem(shopPick, itemId));
                                  if (bought) {
                                    dispatch({ type: "PASS_SHOP", action: "BUY", itemId: bought });
                                    setShopPick(makeShopPick());
                                    setShopOpen(null);
                                  }
                                }
                              }}
                            >
                              {full ? "行囊已满" : shopBuyLabel(price, shortfall, selected)}
                            </button>
                          </div>
                          {shopOpen === itemId ? <p className="item-full reward-scroll">{itemById(itemId).text}</p> : null}
                        </div>
                      );
                    })
                  : null}
              </div>
            </>
          );
        })()}
      </ScrollSheet>

      <ScrollSheet
        sheetClass="land-choice-sheet"
        title={nodeById(state.pending && (state.pending.kind === "buy" || state.pending.kind === "upgrade") ? state.pending.nodeId : startNodeId()).name}
        subtitle={
          state.pending?.kind === "buy"
            ? "空地 · 可买"
            : state.pending?.kind === "upgrade"
              ? "你的产业 · " + state.pending.nextLevel + "级"
              : undefined
        }
        open={state.phase === "AWAITING_LAND_CHOICE" && !!state.pending && humanTurn && actionReady}
        anchor={heroAnchor}
        footer={(() => {
          const buyer = state.players[state.currentPlayer]!;
          const offer = landOffer(state, buyer);
          return (
            <>
              <SheetButton kind={offer.shortfall > 0 ? "lacquer" : "parchment"} onClick={() => dispatch({ type: "BUY_OR_UPGRADE", accept: false })}>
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
            </>
          );
        })()}
      >
        {(() => {
          const buyer = state.players[state.currentPlayer]!;
          const offer = landOffer(state, buyer);
          const nodeId = state.pending && (state.pending.kind === "buy" || state.pending.kind === "upgrade") ? state.pending.nodeId : startNodeId();
          const prop = propertyAt(state, nodeId);
          const level = prop?.level ?? 0;
          const nextLevel = state.pending?.kind === "upgrade" ? state.pending.nextLevel : 1;
          const rent = state.pending?.kind === "buy" ? Math.round((nodeById(nodeId).basePrice ?? 0) * 0.2) : nextRent(state, nodeId, nextLevel);
          const after = buyer.cash - offer.cost;
          const low = after < highestBoardRent(state);
          return (
            <>
              <div className="land-art">
                <div className="building-stand">
                  <img src={level <= 0 ? "/assets/props/deed-neutral.webp" : playerBuildingUrl(buyer.id, Math.min(4, Math.max(1, level)))} alt="" />
                  <i className="building-plinth" />
                </div>
                {state.pending?.kind === "upgrade" ? (
                  <div className="building-stand next">
                    <img src={playerBuildingUrl(buyer.id, Math.min(4, Math.max(1, nextLevel)))} alt="" />
                    <i className="building-plinth" />
                  </div>
                ) : null}
              </div>
              <div className="value-tiles">
                <div className="value-tile">
                  <span>{state.pending?.kind === "buy" ? "地价" : "升级费 · " + buildingLevelName(nextLevel)}</span>
                  <b className="p12-num">{offer.cost}</b>
                </div>
                <div className="value-tile">
                  <span>过路费</span>
                  <b className="p12-num">{rent}</b>
                  {state.pending?.kind === "upgrade" ? <small>现在 {prop ? computeToll(state, buyer, prop) : 0}</small> : null}
                </div>
                <div className={"value-tile" + (low ? " low" : "")}>
                  <span>{state.pending?.kind === "buy" ? "买后现银" : "升级后现银"}</span>
                  <b className="p12-num">{after}</b>
                  {low ? <small>现银偏低</small> : null}
                </div>
              </div>
            </>
          );
        })()}
      </ScrollSheet>

      <ScrollSheet
        title="襄阳大牢"
        open={state.phase === "AWAITING_JAIL" && humanTurn && actionReady}
        anchor={heroAnchor}
        footer={
          <>
            <SheetButton onClick={() => dispatch({ type: "JAIL_ESCAPE", accept: true })}>用</SheetButton>
            <SheetButton kind="parchment" onClick={() => dispatch({ type: "JAIL_ESCAPE", accept: false })}>不用</SheetButton>
          </>
        }
      >
        <p>身在大牢。用缩骨功秘籍可以立刻出狱，不用则停一回合。</p>
      </ScrollSheet>

      {state.phase === "AWAITING_DIRECTION" && !state.players[state.currentPlayer]!.isAI && actionReady && state.pending?.kind === "direction" ? (
        <>
          <ForkArrowButtons
            board={boardRef.current}
            canvas={canvasRef.current}
            state={state}
            flashId={forkFlash}
            onPick={pickFork}
          />
          <ScrollSheet title="请选择前进方向" open scrim={false} sheetClass="fork-sheet" anchor={heroAnchor}>
            <div className="fork-choices">
              {state.pending.choices.map((nodeId) => (
                <SheetButton key={nodeId} kind="parchment" className={forkFlash === nodeId ? "picked" : ""} onClick={() => pickFork(nodeId)}>
                  <span data-fork={nodeId}>
                    <img className="fork-glyph" src={inlineForkUrl("right")} alt="" />
                    前往{nodeById(nodeId).name}
                  </span>
                </SheetButton>
              ))}
            </div>
          </ScrollSheet>
        </>
      ) : null}

      <ScrollSheet
        title="奇遇宝箱"
        subtitle="仙人圈"
        open={chestSheetStaysOpen(state.phase, chestLatched, humanTurn) || demo === "chest" || (!!chestReward && state.phase !== "AWAITING_CHEST")}
        anchor={heroAnchor}
      >
        {chestReward ? (
          <button
            type="button"
            className="reward-scroll"
            onClick={() => {
              window.clearTimeout(chestTimer.current);
              setChestReward("");
              setChestUi(makeChestPick());
              chestSession.current = unlockChestSession(chestSession.current);
              if (demo === "chest") setDemo(null);
            }}
          >
            {chestReward}
          </button>
        ) : (
          <>
            <p>{chestLocked && chestUi.index !== null ? chestOpenPrompt(chestUi.index) : "选一口宝箱打开，福祸各安天命。"}</p>
            <div className="chest-stage sheet-chests">
              {([0, 1, 2] as const).map((index) => (
                <button
                  key={index}
                  type="button"
                  className={"chest-btn" + (chestUi.index === index ? " picked" : "") + (chestLocked && chestUi.index !== index ? " dim" : "")}
                  aria-label={chestAriaLabel(index)}
                  onClick={() => {
                    if (chestLocked) return;
                    const next = pickChest(chestUi, index);
                    setChestUi(next);
                    chestSession.current = noteChestPick(chestSession.current, index, performance.now());
                    window.clearTimeout(chestDispatchTimer.current);
                    chestDispatchTimer.current = window.setTimeout(() => {
                      if (demo === "chest") {
                        setChestReward("打开了「" + CHEST_LABELS[index] + "」宝箱。");
                        window.setTimeout(() => {
                          setChestReward("");
                          setChestUi(makeChestPick());
                          setDemo(null);
                        }, CHEST_REVEAL_MS);
                      } else {
                        const accepted = dispatch({ type: "PICK_CHEST", index });
                        if (!accepted && stateRef.current.phase === "AWAITING_CHEST") {
                          chestSession.current = unlockChestSession(chestSession.current);
                          setChestUi(makeChestPick());
                        }
                      }
                    }, CHEST_OPEN_MS);
                  }}
                >
                  {chestUi.index === index ? <i className="chest-glow" /> : null}
                  <img src={chestUi.index === index ? chestOpenUrl() : chestClosedUrl()} alt="" />
                  <span className="p12-nameplate chest-label">{CHEST_LABELS[index]}</span>
                </button>
              ))}
            </div>
          </>
        )}
      </ScrollSheet>

      <ScrollSheet title="选择目标" open={!!targetItem} onClose={() => setTargetItem(null)} anchor={heroAnchor}>
        <div className="sheet-actions">
          {targetItem && itemById(targetItem).needsTarget === "tile"
            ? mainNodeIds().filter((nodeId) => nodeById(nodeId).type !== "property").slice(0, 8).map((nodeId) => (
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
          <SheetButton kind="parchment" onClick={() => setTargetItem(null)}>作罢</SheetButton>
        </div>
      </ScrollSheet>

      {cheatOpen || debugOn ? (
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

      {state.phase === "GAME_OVER" ? <VictoryScreen state={state} onExit={onExit} /> : null}

      <AudioMenu
        open={menuOpen}
        speed={speed}
        overview={overview}
        onClose={() => setMenuOpen(false)}
        onSpeed={setSpeed}
        onOverview={() => setOverview((open) => !open)}
        onExit={onExit}
      />

      <ScrollSheet
        title="侠客谱"
        open={profileSeat !== null}
        onClose={() => setProfileSeat(null)}
        wide
        footer={
          <SheetButton kind="parchment" onClick={() => setProfileSeat(null)}>
            关闭
          </SheetButton>
        }
      >
        {profileSeat !== null ? (
          <ProfileBody
            state={state}
            seatId={profileSeat}
            onOpenBag={() => {
              setProfileSeat(null);
              setBagOpen(true);
            }}
          />
        ) : null}
      </ScrollSheet>

      <ScrollSheet title="战况" open={scoreOpen} onClose={() => setScoreOpen(false)} wide>
        <div className="score-sheet">
          {state.players.map((seat) => (
            <button
              key={seat.id}
              type="button"
              className={"score-row" + (seat.id === player.id ? " on" : "") + (seat.alive ? "" : " out")}
              onClick={() => {
                setScoreOpen(false);
                setProfileSeat(seat.id);
              }}
            >
              <P12Medal seatId={seat.id} size={48}>
                <img className="portrait" src={portraitUrl(seat.heroId)} alt="" />
              </P12Medal>
              <b>{seat.name}</b>
              <span>{seat.cash.toLocaleString("zh-CN")}两</span>
              <em>地产 {state.properties.filter((prop) => prop.owner === seat.id).length}</em>
            </button>
          ))}
        </div>
      </ScrollSheet>

      <ScrollSheet
        title={"行囊 · " + player.items.length + " 件"}
        open={bagOpen}
        onClose={() => {
          setBagOpen(false);
          setBagOpenItem(null);
        }}
        footer={
          <SheetButton
            kind="parchment"
            onClick={() => {
              setBagOpen(false);
              setBagOpenItem(null);
            }}
          >
            收起行囊
          </SheetButton>
        }
      >
        {player.items.length === 0 ? <p>行囊空空。走到牌坊或钱庄再买道具。</p> : null}
        <div className="bag-rows">
          {player.items.map((itemId, index) => {
            const key = itemId + index;
            const item = itemById(itemId);
            return (
              <div key={key} className="bag-item-block">
                <div className="bag-row p12-inset">
                  <button
                    type="button"
                    className="bag-row-main"
                    onClick={() => setBagOpenItem((current) => (current === key ? null : key))}
                  >
                    <ItemGlyph id={itemId} />
                    <div>
                      <b>{item.name}</b>
                      <p>{item.text}</p>
                    </div>
                  </button>
                  <button
                    type="button"
                    className="bag-use"
                    disabled={!canRoll}
                    onClick={() => {
                      if (!canRoll) return;
                      setBagOpen(false);
                      setBagOpenItem(null);
                      useBagItem(itemId);
                    }}
                  >
                    使用 ›
                  </button>
                </div>
                {bagOpenItem === key ? <p className="item-full reward-scroll">{item.text}</p> : null}
              </div>
            );
          })}
        </div>
      </ScrollSheet>

      <ScrollSheet title={tileId ? nodeById(tileId).name : "地契"} open={!!tileId} onClose={() => setTileId(null)}>
        {tileId ? <TileBody state={state} nodeId={tileId} /> : null}
      </ScrollSheet>
    </div>
  );
}

// Profile sheet listing cash, lots, items, and quirks
function ProfileBody({ state, seatId, onOpenBag }: { state: GameState; seatId: number; onOpenBag?: () => void }) {
  const [openItem, setOpenItem] = useState<string | null>(null);
  const seat = state.players[seatId];
  if (!seat) return null;
  const hero = heroById(seat.heroId);
  const lots = state.properties.filter((prop) => prop.owner === seat.id);
  const worth = landWorth(state, seat);
  return (
    <div className="profile-sheet">
      <div className="profile-col profile-main">
        <div className="profile-hero">
          <div className="profile-stand">
            <img src={standeeUrl(seat.heroId)} alt="" />
            <img className="hero-plinth" src="/assets/ui/hero-plinth.webp" alt="" />
          </div>
          <div className="profile-copy">
            <P12Medal seatId={seat.id} size={44}>
              <img className="portrait" src={portraitUrl(seat.heroId)} alt="" />
            </P12Medal>
            <div className="p12-nameplate">{seat.name}</div>
            <em className="profile-title">{hero.title}</em>
            <p className="profile-banter">「{seat.banter || hero.banter[0]}」</p>
          </div>
        </div>
        <div className="profile-wallet">
          <div className="value-tile">
            <span>现银</span>
            <b className="p12-num">{seat.cash.toLocaleString("zh-CN")}</b>
          </div>
          <div className="value-tile">
            <span>钱庄</span>
            <b className="p12-num">{seat.bank.toLocaleString("zh-CN")}</b>
          </div>
          <div className="value-tile">
            <span>地产</span>
            <b className="p12-num">{(worth.land + worth.buildings).toLocaleString("zh-CN")}</b>
          </div>
        </div>
        <div className="profile-ability perk">
          <p className="p12-section">绝技 · {hero.buffName}</p>
          <p>{hero.buffText}</p>
        </div>
        <div className="profile-ability quirk">
          <p className="p12-section">怪癖 · {hero.debuffName}</p>
          <p>{hero.debuffText}</p>
        </div>
      </div>
      <div className="profile-col profile-side">
        <div className="profile-bag-head">
          <p className="p12-section">所持秘籍（{seat.items.length}）</p>
          {onOpenBag ? (
            <SheetButton kind="parchment" onClick={onOpenBag}>
              打开行囊
            </SheetButton>
          ) : null}
        </div>
        <div className="bag-rows">
          {seat.items.length === 0 ? <span>行囊空空</span> : null}
          {seat.items.map((itemId, index) => {
            const item = itemById(itemId);
            const key = itemId + index;
            return (
              <div key={key} className="profile-item-block">
                <button
                  type="button"
                  className="bag-row p12-inset"
                  onClick={(event) => {
                    const line = event.currentTarget.querySelector("p");
                    const cut = !!line && line.scrollWidth > line.clientWidth + 1;
                    if (cut || openItem === key) setOpenItem((current) => (current === key ? null : key));
                  }}
                >
                  <ItemGlyph id={itemId} />
                  <div>
                    <b>{item.name}</b>
                    <p>{item.text}</p>
                  </div>
                </button>
                {openItem === key ? <p className="item-full reward-scroll">{item.text}</p> : null}
              </div>
            );
          })}
        </div>
        <p className="p12-section">名下地产（{lots.length}）</p>
        <div className="profile-lots">
          {lots.length === 0 ? <span>尚未置地</span> : null}
          {lots.map((prop) => (
            <span key={prop.nodeId} className="profile-lot">
              <img src={playerBuildingUrl(seat.id, Math.min(4, Math.max(1, prop.level)))} alt="" />
              <b>{nodeById(prop.nodeId).name}</b>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

// Full-screen victory with rays, plinth, scroll, medals, and coin burst
function VictoryScreen({ state, onExit }: { state: GameState; onExit: () => void }) {
  const winner = state.players.find((seat) => seat.id === state.winnerIds[0]) ?? state.players[0]!;
  const rest = state.players
    .filter((seat) => seat.id !== winner.id)
    .sort((a, b) => netWorth(state, b) - netWorth(state, a));
  const rows = [winner, ...rest];
  const moods: Array<"sad" | "angry"> = ["sad", "angry", "sad"];
  const reason = state.maxRounds ? "二十回合已满 · 身家最高者夺魁" : "身家最高者夺魁";
  return (
    <div className="victory-layer" role="dialog" aria-label="武林盟主">
      <div className="victory-curtain" aria-hidden="true" />
      <div className="victory-burst" aria-hidden="true">
        {Array.from({ length: 28 }, (_, index) => (
          <i key={index} className={index % 2 === 0 ? "coin" : "petal"} style={{ left: 8 + ((index * 17) % 84) + "%", animationDelay: (index % 7) * 40 + "ms" }} />
        ))}
      </div>
      <div className="victory-stage">
        <div className="victory-hero">
          <div className="victory-rays" />
          <img src={standeeUrl(winner.heroId)} alt={winner.name} />
          <i className="victory-plinth" />
        </div>
        <div className="victory-name-row">
          <div className="p12-nameplate victory-name">{winner.name}</div>
          <img className="victory-seal" src="/assets/ui/kit/icon-seal.webp" alt="" />
        </div>
        <div className="victory-scroll">武林盟主</div>
        <p className="victory-reason">{reason}</p>
      </div>
      <div className="victory-side">
        <div className="victory-runners">
          {rest.map((seat, index) => {
            const mood = moods[index] ?? "sad";
            return (
              <figure key={seat.id} className={"runner " + mood}>
                <img src={heroMoodUrl(seat.heroId, mood)} alt="" />
                <figcaption>{seat.name}</figcaption>
                <p className="runner-quip">{heroQuip(seat.heroId, mood, typeof window !== "undefined" && window.innerHeight <= 400)}</p>
              </figure>
            );
          })}
        </div>
        <div className="victory-standings">
          {rows.map((seat, index) => (
            <div key={seat.id} className={"victory-row" + (index === 0 ? " first" : "")}>
              <b>{index + 1}</b>
              <P12Medal seatId={seat.id} size={40}>
                <img className="portrait" src={index === 0 ? portraitUrl(seat.heroId) : heroMoodUrl(seat.heroId, moods[index - 1] ?? "sad")} alt="" />
              </P12Medal>
              <span>{seat.name}</span>
              <em>
                <i className="p12-coin" />
                {netWorth(state, seat).toLocaleString("zh-CN")}
                <small>
                  现银 {seat.cash.toLocaleString("zh-CN")} · 地产 {(landWorth(state, seat).land + landWorth(state, seat).buildings).toLocaleString("zh-CN")} · 存款 {seat.bank.toLocaleString("zh-CN")}
                </small>
              </em>
            </div>
          ))}
        </div>
        <button type="button" className="p12-btn vermilion victory-restart" onClick={onExit}>
          再入江湖
        </button>
      </div>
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
          <p>{owner ? owner.name + "的产业" : "尚未有主"} · {BUILDING_NAMES[prop.level] ?? "地契"}</p>
          <p>地价 {node.basePrice ?? 0}两 · 过路费约 {rent}两</p>
        </>
      ) : (
        <p>此处不是民宅，路过自有际遇。</p>
      )}
    </div>
  );
}

// Rotation that turns each face of the cube toward the player
const DICE_TURN: Record<number, [number, number]> = { 1: [0, 0], 2: [0, -90], 3: [-90, 0], 4: [90, 0], 5: [0, 90], 6: [0, 180] };

// Tumbling 3D die that settles on the rolled face
function DiceCube({ face, ms }: { face: number; ms: number }) {
  const [rx, ry] = DICE_TURN[face] ?? [0, 0];
  const style = { "--rx": rx + "deg", "--ry": ry + "deg", animationDuration: ms + "ms" } as React.CSSProperties;
  return (
    <div className="dice-stage" role="img" aria-label={"骰子" + face}>
      <div className="dice-throw" style={{ animationDuration: ms + "ms" }}>
        <div className="dice-cube" style={style}>
          {[1, 2, 3, 4, 5, 6].map((pip) => <img key={pip} className={"dice-side side-" + pip} src={inlineDiceUrl(pip)} alt="" />)}
        </div>
      </div>
      <i className="dice-shade" style={{ animationDuration: ms + "ms" }} />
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
  if (presenting) return (player.isAI ? "电脑·" : "") + player.name + " 正在赶路…";
  if (state.phase === "AWAITING_DIRECTION" && !state.players[state.currentPlayer]!.isAI) return "请选择前进方向！";
  if (player.isAI) return "电脑·" + player.name + " 行动中";
  if (canRoll) return player.id === 0 ? "轮到你 · " + player.name + "，点「掷骰子」" : "轮到" + player.name + "，点「掷骰子」出发";
  if (state.phase === "AWAITING_LAND_CHOICE") return "停在地产上：买下、升级，或先放弃。";
  if (state.phase === "AWAITING_PASS_BANK") return "大宋银库：存钱、取钱，或继续赶路。";
  if (state.phase === "AWAITING_PASS_SHOP") return "路过店铺：买一件道具，或继续赶路。";
  if (state.phase === "AWAITING_CHEST") return "奇遇宝箱：点一只箱子打开。";
  if (state.phase === "AWAITING_JAIL") return "大牢：用缩骨功，或停一回合。";
  return "轮到" + player.name + "行动";
}

// Signed silver delta for an outcome toast
function silverDelta(amount: number | undefined): string {
  if (amount === undefined) return "";
  return (amount > 0 ? "+" : "") + amount + " 两";
}

// Clear outcome line for silver, property, chest, and rent beats
function outcomeToast(state: GameState, events: GameEvent[]): OutcomeToast | null {
  const toll = events.find((event) => event.type === "pay_toll");
  if (toll) {
    const payer = toll.playerId !== undefined ? state.players[toll.playerId] : state.players[state.currentPlayer];
    const owner = state.properties.find((prop) => prop.nodeId === toll.nodeId);
    const ownerName = owner && owner.owner !== null ? state.players[owner.owner]?.name ?? "对手" : "对手";
    const tile = toll.nodeId ? nodeById(toll.nodeId).name : "地产";
    const ownerSeat = owner && owner.owner !== null ? state.players[owner.owner] : undefined;
    const bits = ["过路费 " + Math.abs(toll.amount ?? 0) + "两"];
    if (owner && owner.owner !== null && toll.nodeId && ownsDistrict(state, owner.owner, toll.nodeId)) bits.push("街区 +50%");
    if (payer?.heroId === "linghuchong") bits.push("令狐冲 -25%");
    if (ownerSeat?.heroId === "huangrong") bits.push("黄蓉 +25%");
    if (ownerSeat?.heroId === "dongfang" && owner && owner.level >= 4) bits.push("东方不败 +35%");
    return {
      text: bits.join(" · ") + " · " + (payer?.name ?? "侠客") + " 路过「" + tile + "」",
      amount: toll.amount ?? 0,
      payerId: payer?.id,
      gain: (toll.amount ?? 0) > 0,
    };
  }
  const reversed = events.find((event) => event.type === "reverse_rent");
  if (reversed) {
    const owner = state.properties.find((prop) => prop.nodeId === reversed.nodeId);
    const ownerName = owner && owner.owner !== null ? state.players[owner.owner]?.name ?? "对手" : "对手";
    return { text: "斗转星移！" + ownerName + "反付过路费", amount: Math.abs(reversed.amount ?? 0), payerId: reversed.playerId, gain: true };
  }
  const buy = events.find((event) => event.type === "buy_land" || event.type === "upgrade_land");
  if (buy) {
    const who = buy.playerId !== undefined ? state.players[buy.playerId]?.name ?? "侠客" : "侠客";
    const tile = buy.nodeId ? nodeById(buy.nodeId).name : "地产";
    return { text: who + (buy.type === "buy_land" ? " 买下 " : " 升级 ") + "「" + tile + "」", amount: buy.amount, payerId: buy.playerId, gain: (buy.amount ?? 0) > 0 };
  }
  const shopBuy = events.find((event) => event.type === "shop_buy");
  if (shopBuy) {
    const itemName = shopBuy.itemId ? itemById(shopBuy.itemId).name : "秘籍";
    return { text: "购得 " + itemName, amount: shopBuy.amount, payerId: shopBuy.playerId, gain: (shopBuy.amount ?? 0) > 0 };
  }
  const equalized = events.find((event) => event.type === "equalize");
  if (equalized) {
    const seat = equalized.playerId !== undefined ? state.players[equalized.playerId] : state.players[state.currentPlayer];
    const cash = seat?.cash ?? equalized.amount ?? 0;
    return { text: "现银均分为 " + cash + " 两", payerId: seat?.id, gain: true };
  }
  const noted = events.find((event) =>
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
    return { text: noted.message, amount: noted.amount, payerId: noted.playerId, gain: (noted.amount ?? 0) > 0 };
  }
  const cash = events.find((event) => event.amount && event.type === "SILVER_TRANSFER");
  if (cash) return { text: cash.message, amount: cash.amount, payerId: cash.playerId, gain: (cash.amount ?? 0) > 0 };
  return null;
}

// Highest rent currently posted on the board
function highestBoardRent(state: GameState): number {
  let max = 0;
  for (const prop of state.properties) {
    const node = nodeById(prop.nodeId);
    if (prop.owner !== null && state.players[prop.owner]) max = Math.max(max, computeToll(state, state.players[prop.owner]!, prop));
    else max = Math.max(max, Math.round((node.basePrice ?? 0) * 0.2));
  }
  return max;
}

// Pulsing fork arrows pinned over the road branches
function ForkArrowButtons({
  board,
  canvas,
  state,
  flashId,
  onPick,
}: {
  board: WorldBoard;
  canvas: HTMLCanvasElement | null;
  state: GameState;
  flashId: string | null;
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
          className={"fork-arrow-btn" + (flashId === spot.id ? " picked" : "")}
          style={{ left: spot.x, top: spot.y }}
          data-fork={spot.id}
          data-dir={spot.dir}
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
