import { useEffect, useState } from "react";
import { itemById } from "../data/items.ts";
import type { Expression, GameState, ItemId, PlayerState } from "../engine/types.ts";
import { diceCupUrl, guojingSheetUrl } from "../renderer/assetLoader.ts";
import { GUOJING_SHEET } from "../renderer/heroSprite.ts";
import type { WorldBoard } from "../renderer/worldBoard.ts";
import { ItemGlyph, Portrait } from "./portraits.tsx";

// Live medallion expression, preferring the board reaction pose
function useLivePose(board: WorldBoard, player: PlayerState): Expression {
  const [pose, setPose] = useState<Expression>(player.expression);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const next = board.liveExpression(player);
      setPose((prev) => (prev === next ? prev : next));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [board, player]);
  return pose;
}

// Circular active-hero face, sliced from 郭靖's reaction row when possible
function HeroMedallion({ heroId, pose }: { heroId: PlayerState["heroId"]; pose: Expression }) {
  if (heroId === "guojing") {
    const col = GUOJING_SHEET.reactionCol[pose];
    return (
      <span
        className="hero-medallion-face sheet"
        style={{
          backgroundImage: "url(" + guojingSheetUrl() + ")",
          backgroundPosition: -(col * 120) + "px -240px",
        }}
      />
    );
  }
  return (
    <span className="hero-medallion-face">
      <Portrait heroId={heroId} expression={pose} size={104} />
    </span>
  );
}

// 1998 Doraemon-style match HUD: day clock, dice, and one active-hero medallion
export function ClassicHud({
  state,
  player,
  board,
  humanTurn,
  rolling,
  dicePick,
  bagOpen,
  demoOpen,
  speed,
  onRoll,
  onToggleBag,
  onToggleMute,
  onToggleDemo,
  onSpeed,
  onUseItem,
  onHappy,
  onShocked,
  onDizzy,
  onChest,
  onMini,
  onPickTitle,
}: {
  state: GameState;
  player: PlayerState;
  board: WorldBoard;
  humanTurn: boolean;
  rolling: boolean;
  dicePick: boolean;
  bagOpen: boolean;
  demoOpen: boolean;
  speed: 1 | 2 | 3;
  onRoll: () => void;
  onToggleBag: () => void;
  onToggleMute: () => void;
  onToggleDemo: () => void;
  onSpeed: (speed: 1 | 2 | 3) => void;
  onUseItem: (itemId: ItemId) => void;
  onHappy: () => void;
  onShocked: () => void;
  onDizzy: () => void;
  onChest: () => void;
  onMini: () => void;
  onPickTitle: () => void;
}) {
  const pose = useLivePose(board, player);
  const canRoll = humanTurn && state.phase === "PRE_ROLL";

  return (
    <>
      <div className="classic-tools">
        <div className="speed-pill" role="group" aria-label="游戏速度">
          {([1, 2, 3] as const).map((step) => (
            <button key={step} type="button" className={speed === step ? "on" : ""} onClick={() => onSpeed(step)}>
              {step}×
            </button>
          ))}
        </div>
        <button type="button" onClick={onToggleBag}>🎒 秘籍</button>
        <button type="button" onClick={onToggleMute}>🔊</button>
        <button type="button" onClick={onToggleDemo}>🎬 试看</button>
        {demoOpen ? (
          <div className="demo-drawer">
            <button type="button" onClick={onHappy}>喜</button>
            <button type="button" onClick={onShocked}>惊</button>
            <button type="button" onClick={onDizzy}>晕</button>
            <button type="button" onClick={onChest}>宝箱</button>
            <button type="button" onClick={onMini}>小游戏</button>
            <button type="button" onClick={onPickTitle}>选角</button>
          </div>
        ) : null}
      </div>

      {bagOpen ? (
        <div className="item-tray">
          {player.items.length === 0 ? <span>行囊空空</span> : null}
          {player.items.map((itemId, index) => (
            <button key={itemId + index} type="button" className="miji-card" onClick={() => humanTurn && state.phase === "PRE_ROLL" && onUseItem(itemId)} title={itemById(itemId).text}>
              <ItemGlyph id={itemId} />
              <b>{itemById(itemId).name}</b>
            </button>
          ))}
        </div>
      ) : null}

      <div className="classic-left">
        <div className="day-badge">第 {state.round} 天</div>
        <button
          type="button"
          className={"dice-cup" + (rolling ? " shake" : "")}
          onClick={() => canRoll && onRoll()}
          disabled={!canRoll}
        >
          <img src={diceCupUrl()} alt="掷骰" />
          <span>掷骰</span>
          <small>Space</small>
        </button>
      </div>

      <div className="classic-right">
        <div className="hero-medallion">
          <HeroMedallion heroId={player.heroId} pose={pose} />
        </div>
        <div className="cash-bar">
          <span>💰 {player.cash.toLocaleString("en-US")}</span>
          <span>🏦 {player.bank.toLocaleString("en-US")}</span>
        </div>
        {dicePick ? <div className="dice-hint">控步骰</div> : null}
      </div>
    </>
  );
}
