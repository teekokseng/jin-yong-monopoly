import { useEffect, useMemo, useRef, useState } from "react";
import { soundEngine } from "../audio/soundEngine.ts";
import { HEROES, heroById } from "../data/characters.ts";
import { itemById } from "../data/items.ts";
import { nodeById } from "../data/mapV2.ts";
import { applyCommand, chooseAiCommand, createGame, normalizeCheat, startMatch } from "../engine/index.ts";
import type { GameCommand, GameEvent, GameMode, GameState, HeroId, ItemId } from "../engine/types.ts";
import { playArcade } from "../minigames/arcade.ts";
import {
  badgeUrl,
  chestClosedUrl,
  chestOpenUrl,
  deedScrollUrl,
  diceCupUrl,
  heroPlinthUrl,
  hudPlaqueUrl,
  jadeRibbonUrl,
  medallionFrameUrl,
  portraitUrl,
  preloadAssets,
  shopCounterUrl,
  startSealUrl,
  titleBgUrl,
  titlePlaqueUrl,
  topRibbonUrl,
  waxSealUrl,
  weaknessStampUrl,
} from "../renderer/assetLoader.ts";
import { WorldBoard } from "../renderer/worldBoard.ts";
import { ItemGlyph, markForPlayer, Portrait, StandeeArt } from "./portraits.tsx";

type SeatDraft = { heroId: HeroId; isAI: boolean };

const UNLOCK_KEY = "jy_dongfang_unlocked";
const CORNERS = ["tl", "tr", "bl", "br"] as const;

// Root client: title, match, and victory
export function App() {
  const [screen, setScreen] = useState<"title" | "game">("title");
  const [unlocked, setUnlocked] = useState(() => localStorage.getItem(UNLOCK_KEY) === "1");
  const [state, setState] = useState<GameState | null>(null);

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
            players: draft.map((seat, index) => ({ heroId: index === 0 ? "guojing" : seat.heroId, isAI: seat.isAI })),
          });
          const started = startMatch(created).state;
          const bag = started.players[0]!;
          const showcase: ItemId[] = ["control_dice", "fly_cloud", "roadblock", "sleep_spell"];
          for (const itemId of showcase) {
            if (bag.items.length >= 4) break;
            if (!bag.items.includes(itemId)) bag.items.push(itemId);
          }
          seedReviewTown(started);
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
  const [mode, setMode] = useState<GameMode>("quick");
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
            <button className={"seat-pill" + (mode === "bankruptcy" ? " on" : "")} onClick={() => setMode("bankruptcy")}>
              经典破产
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
          <div className="jade-ribbon" style={{ backgroundImage: "url(" + jadeRibbonUrl() + ")" }}>{hero.buffName} · {hero.buffText}</div>
          <div className="orange-stamp" style={{ backgroundImage: "url(" + weaknessStampUrl() + ")" }}>{hero.debuffName} · {hero.debuffText}</div>
        </div>
      </div>
      <button className="start-seal" style={{ backgroundImage: "url(" + startSealUrl() + ")" }} onClick={startMatchNow}>
        <b>踏入江湖</b>
        <small>Start · Enter</small>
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
  const [speed, setSpeed] = useState<1 | 2>(1);
  const [rolling, setRolling] = useState(false);
  const [targetItem, setTargetItem] = useState<ItemId | null>(null);
  const [cheat, setCheat] = useState("");
  const [cheatOpen, setCheatOpen] = useState(false);
  const [cutin, setCutin] = useState<{ heroId: HeroId; title: string } | null>(null);
  const [chestPick, setChestPick] = useState<number | null>(null);
  const [stamp, setStamp] = useState(false);
  const [demo, setDemo] = useState<"chest" | "mini" | null>(null);
  const [dicePick, setDicePick] = useState(false);
  const player = state.players[state.currentPlayer]!;
  const humanTurn = !player.isAI && state.phase !== "GAME_OVER";

  stateRef.current = state;
  boardRef.current.speed = speed;

  // Dispatch a command, play juice, and keep React state in sync
  function dispatch(cmd: GameCommand) {
    let result = applyCommand(stateRef.current, cmd);
    if (result.events.some((event) => event.type === "reject")) {
      soundEngine.play("debuff_trigger");
      return;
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
    boardRef.current.sync(result.state, result.events);
    maybeCutin(result.state, result.events);
    onState(result.state);
    if (result.state.phase === "GAME_OVER") onWin();
  }

  // 0.8s portrait cut-in for signature beats
  function maybeCutin(next: GameState, events: GameEvent[]) {
    const hit = events.find((event) => event.type === "SKILL_CUTIN");
    if (!hit) return;
    const heroId = next.players[hit.playerId ?? next.currentPlayer]?.heroId;
    if (!heroId) return;
    setCutin({ heroId, title: hit.message });
    window.setTimeout(() => setCutin(null), speed === 2 ? 450 : 800);
  }

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const board = boardRef.current;
    board.sync(stateRef.current, []);
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      const viewW = canvas.clientWidth;
      const viewH = canvas.clientHeight;
      canvas.width = viewW * devicePixelRatio;
      canvas.height = viewH * devicePixelRatio;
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
    if (state.phase === "GAME_OVER" || state.phase === "AWAITING_MINIGAME") return;
    if (!player.isAI) return;
    const timer = window.setTimeout(() => {
      const cmd = chooseAiCommand(stateRef.current);
      dispatch(cmd);
    }, speed === 2 ? 180 : 360);
    return () => window.clearTimeout(timer);
  }, [state, speed]);

  useEffect(() => {
    const demoMini = demo === "mini";
    if (!demoMini && (state.phase !== "AWAITING_MINIGAME" || state.pending?.kind !== "minigame")) return;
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
  }, [state.phase, state.turnSerial, demo]);

  useEffect(() => {
    // Keyboard: space rolls, M overview, C recenter, arrows pick forks, Esc skips
    function onKey(event: KeyboardEvent) {
      if (event.key === " " && humanTurn && state.phase === "PRE_ROLL") {
        event.preventDefault();
        roll();
      }
      if (event.key === "m" || event.key === "M") boardRef.current.camera.overview = !boardRef.current.camera.overview;
      if (event.key === "c" || event.key === "C") {
        boardRef.current.camera.dragX = 0;
        boardRef.current.camera.dragY = 0;
      }
      if (event.key === "Escape") {
        if (state.phase === "AWAITING_PASS_BANK") dispatch({ type: "PASS_BANK", mode: "SKIP" });
        if (state.phase === "AWAITING_PASS_SHOP") dispatch({ type: "PASS_SHOP", action: "SKIP" });
      }
      if (state.phase === "AWAITING_DIRECTION" && state.pending?.kind === "direction") {
        const pick = arrowPick(state, event.key);
        if (pick) dispatch({ type: "CHOOSE_DIRECTION", nextNodeId: pick });
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state, humanTurn]);

  // Roll with dice-cup shake
  function roll(steps?: number) {
    setRolling(true);
    soundEngine.play("dice_roll");
    window.setTimeout(() => setRolling(false), 420);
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

  const monthLabel = useMemo(() => "第 " + state.month + " 月 · 第 " + state.round + " 回合", [state.month, state.round]);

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
          if (arrow && humanTurn) dispatch({ type: "CHOOSE_DIRECTION", nextNodeId: arrow });
        }}
        onPointerMove={(event) => {
          const canvas = canvasRef.current!;
          const rect = canvas.getBoundingClientRect();
          const world = boardRef.current.screenToWorld(event.clientX - rect.left, event.clientY - rect.top, rect.width, rect.height);
          boardRef.current.forkHover = boardRef.current.hitArrow(state, world.x, world.y);
        }}
      />

      <div className="month-pill" style={{ backgroundImage: "url(" + topRibbonUrl() + ")" }}>
        <span>{monthLabel}</span>
        <button onClick={() => setSpeed(speed === 1 ? 2 : 1)}>{speed}×</button>
        <button onClick={() => (boardRef.current.camera.overview = !boardRef.current.camera.overview)}>全景</button>
        <button onClick={() => soundEngine.setMuted(!soundEngine.muted)}>音律</button>
        <button onClick={() => setCheatOpen((open) => !open)}>秘籍</button>
      </div>

      <div className="demo-pills">
        <button
          onClick={() => {
            boardRef.current.flashGuojingReaction("happy");
            setDemo("chest");
          }}
        >
          试看宝箱
        </button>
        <button
          onClick={() => {
            boardRef.current.flashGuojingReaction("happy");
            setDemo("mini");
          }}
        >
          试看小游戏
        </button>
        <button
          onClick={() => {
            boardRef.current.flashGuojingReaction("shocked");
            setCutin({ heroId: player.heroId, title: "神雕掠阵！" });
            window.setTimeout(() => setCutin(null), speed === 2 ? 450 : 800);
          }}
        >
          试看技能
        </button>
        <button onClick={() => boardRef.current.flashGuojingReaction("happy", 1500)}>试看喜</button>
        <button onClick={() => boardRef.current.flashGuojingReaction("shocked", 1500)}>试看惊</button>
        <button onClick={() => boardRef.current.flashGuojingReaction("dizzy", 1500)}>试看晕</button>
      </div>

      {state.players.map((seat, index) => (
        <div
          key={seat.id}
          className={"hero-plaque " + CORNERS[index] + (seat.id === state.currentPlayer ? " active" : "") + (seat.alive ? "" : " out")}
          style={{ backgroundImage: "url(" + hudPlaqueUrl(seat.id === state.currentPlayer) + ")" }}
        >
          <div className="plaque-portrait">
            <Portrait heroId={seat.heroId} expression={seat.expression} size={64} mark={markForPlayer(seat)} />
          </div>
          <div className="plaque-body">
            <strong>{seat.name}</strong>
            <span><img src={badgeUrl("ingot")} alt="" />{seat.cash}</span>
            <span><img src={badgeUrl("safe")} alt="" />{seat.bank}</span>
            <span><img src={badgeUrl("deed")} alt="" />{state.properties.filter((prop) => prop.owner === seat.id).length}</span>
            <div className="status-row">
              {seat.bombTurns > 0 ? <img src={badgeUrl("bomb")} alt={"弹" + seat.bombTurns} /> : null}
              {seat.flyTurns > 0 ? <img src={badgeUrl("tiyunzong")} alt="梯云纵" /> : null}
              {seat.reverseTurns > 0 ? <img src={badgeUrl("douzhuan")} alt="斗转星移" /> : null}
              {seat.sleepTurns > 0 ? <img src={badgeUrl("sleep")} alt="昏睡" /> : null}
              {seat.cloneTurns > 0 ? <img src={badgeUrl("clone")} alt="分身" /> : null}
            </div>
          </div>
        </div>
      ))}

      <div className="action-dock">
        <div className="item-fan">
          {player.items.map((itemId, index) => (
            <button key={itemId + index} className="miji-card" style={{ transform: "rotate(" + (index - 1.5) * 6 + "deg)" }} onClick={() => humanTurn && state.phase === "PRE_ROLL" && useBagItem(itemId)} title={itemById(itemId).text}>
              <ItemGlyph id={itemId} />
              <b>{itemById(itemId).name}</b>
            </button>
          ))}
        </div>
        <button className={"dice-cup" + (rolling ? " shake" : "")} onClick={() => humanTurn && state.phase === "PRE_ROLL" && roll()} disabled={!humanTurn || state.phase !== "PRE_ROLL"}>
          <img src={diceCupUrl()} alt="掷骰" />
          <span>掷骰</span>
          <small>Space</small>
        </button>
      </div>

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

      {state.phase === "AWAITING_PASS_BANK" && humanTurn ? (
        <div className="shop-counter" style={{ backgroundImage: "url(" + shopCounterUrl() + ")" }}>
          <b>大宋钱庄</b>
          <button onClick={() => dispatch({ type: "PASS_BANK", mode: "DEPOSIT", amount: 500 })}>存500</button>
          <button onClick={() => dispatch({ type: "PASS_BANK", mode: "DEPOSIT", amount: Math.floor(player.cash / 2) })}>存一半</button>
          <button onClick={() => dispatch({ type: "PASS_BANK", mode: "DEPOSIT", amount: player.cash })}>全存</button>
          <button onClick={() => dispatch({ type: "PASS_BANK", mode: "WITHDRAW", amount: 500 })}>取500</button>
          <button onClick={() => dispatch({ type: "PASS_BANK", mode: "WITHDRAW", amount: player.bank })}>全取</button>
          <button onClick={() => dispatch({ type: "PASS_BANK", mode: "SKIP" })}>继续赶路</button>
        </div>
      ) : null}

      {state.phase === "AWAITING_PASS_SHOP" && state.pending?.kind === "shop" && humanTurn ? (
        <div className="shop-counter" style={{ backgroundImage: "url(" + shopCounterUrl() + ")" }}>
          <b>百宝阁</b>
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
      ) : null}

      {state.phase === "AWAITING_LAND_CHOICE" && state.pending && humanTurn ? (
        <div className={"deed-scroll" + (stamp ? " stamped" : "")} style={{ backgroundImage: "url(" + deedScrollUrl() + ")" }}>
          <h3>{nodeById(state.pending.kind === "buy" || state.pending.kind === "upgrade" ? state.pending.nodeId : "M0").name}</h3>
          <p>{state.pending.kind === "buy" ? "地价 " + state.pending.price + " 两" : "升级 " + (state.pending.kind === "upgrade" ? state.pending.cost : 0) + " 两"}</p>
          <button
            className="wax-seal"
            style={{ backgroundImage: "url(" + waxSealUrl() + ")" }}
            onClick={() => {
              setStamp(true);
              window.setTimeout(() => setStamp(false), 400);
              dispatch({ type: "BUY_OR_UPGRADE", accept: true, levels: state.pending && state.pending.kind === "upgrade" && state.pending.maxLevels >= 2 ? 2 : 1 });
            }}
          >
            {state.pending.kind === "buy" ? "盖章买下" : "升级建筑"}
          </button>
          <button className="seal-btn" onClick={() => dispatch({ type: "BUY_OR_UPGRADE", accept: false })}>
            算了
          </button>
        </div>
      ) : null}

      {(state.phase === "AWAITING_CHEST" && humanTurn) || demo === "chest" ? (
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

      {state.phase === "AWAITING_MINIGAME" || demo === "mini" ? <canvas ref={miniRef} className="mini-canvas" /> : null}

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

// Place four owned sample buildings so Turn 1 already shows a built-up town
function seedReviewTown(state: GameState): void {
  const samples = [
    { nodeId: "M1", owner: 0, level: 1 },
    { nodeId: "M8", owner: 1, level: 2 },
    { nodeId: "M12", owner: 2, level: 3 },
    { nodeId: "M19", owner: 3, level: 4 },
  ];
  for (const sample of samples) {
    if (sample.owner >= state.players.length) continue;
    const prop = state.properties.find((entry) => entry.nodeId === sample.nodeId);
    if (!prop) continue;
    prop.owner = sample.owner;
    prop.level = sample.level;
    prop.invested = 200 * sample.level;
    state.players[sample.owner]!.tilesBought += 1;
  }
}

// Map arrow keys onto the fork choice closest to that heading
function arrowPick(state: GameState, key: string): string | null {
  if (state.pending?.kind !== "direction") return null;
  const from = nodeById(state.players[state.currentPlayer]!.nodeId);
  let best: string | null = null;
  let bestScore = -1e9;
  for (const id of state.pending.choices) {
    const node = nodeById(id);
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
