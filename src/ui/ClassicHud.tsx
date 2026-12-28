import { useEffect, useState } from "react";
import { itemById } from "../data/items.ts";
import type { Expression, GameState, ItemId, PlayerState } from "../engine/types.ts";
import { diceCupUrl, hasHeroSheet, heroSheetUrl } from "../renderer/assetLoader.ts";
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

// Circular active-hero face, sliced from the 4-direction reaction row when possible
function HeroMedallion({ heroId, pose }: { heroId: PlayerState["heroId"]; pose: Expression }) {
  if (hasHeroSheet(heroId)) {
    const col = GUOJING_SHEET.reactionCol[pose];
    return (
      <span
        className="hero-medallion-face sheet"
        style={{
          backgroundImage: "url(" + heroSheetUrl(heroId) + ")",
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

// Pocket cash shown on the scoreboard and medallion
function silverOf(player: PlayerState): number {
  return player.cash;
}

// Count of lots this seat currently owns
function lotsOf(state: GameState, playerId: number): number {
  return state.properties.filter((prop) => prop.owner === playerId).length;
}

// 1998 Doraemon-style match HUD: scoreboard, turn prompt, dice, and hero medallion
export function ClassicHud({
  state,
  player,
  board,
  humanTurn,
  canRoll,
  rolling,
  dicePick,
  bagOpen,
  speed,
  overview,
  status,
  onRoll,
  onToggleBag,
  onToggleMute,
  onSpeed,
  onOverview,
  onUseItem,
}: {
  state: GameState;
  player: PlayerState;
  board: WorldBoard;
  humanTurn: boolean;
  canRoll: boolean;
  rolling: boolean;
  dicePick: boolean;
  bagOpen: boolean;
  speed: 1 | 2 | 3;
  overview: boolean;
  status: string;
  onRoll: () => void;
  onToggleBag: () => void;
  onToggleMute: () => void;
  onSpeed: (speed: 1 | 2 | 3) => void;
  onOverview: () => void;
  onUseItem: (itemId: ItemId) => void;
}) {
  const pose = useLivePose(board, player);

  return (
    <>
      <div className="score-scroll">
        <div className="score-goal">目标：15,000两 或 对手破产</div>
        <div className="score-row">
          {state.players.map((seat) => (
            <div key={seat.id} className={"score-seat" + (seat.id === player.id ? " on" : "") + (seat.alive ? "" : " out")}>
              <Portrait heroId={seat.heroId} expression={seat.expression} size={28} />
              <b>{seat.name}</b>
              <span>{silverOf(seat).toLocaleString("en-US")}两</span>
              <em>地产 {lotsOf(state, seat.id)} · 钱庄 {seat.bank.toLocaleString("en-US")}</em>
            </div>
          ))}
        </div>
      </div>

      <div className="status-pill">{status}</div>

      <div className="classic-tools">
        <div className="speed-pill" role="group" aria-label="游戏速度">
          {([1, 2, 3] as const).map((step) => (
            <button key={step} type="button" className={speed === step ? "on" : ""} onClick={() => onSpeed(step)}>
              {step}×
            </button>
          ))}
        </div>
        <button type="button" className={overview ? "on" : ""} onClick={onOverview}>
          {overview ? "跟随" : "全景"}
        </button>
        <button type="button" onClick={onToggleMute}>音效</button>
      </div>

      {bagOpen ? (
        <div className="item-tray">
          {player.items.length === 0 ? <span>行囊空空，走到牌坊或钱庄再买道具。</span> : null}
          {player.items.map((itemId, index) => (
            <button key={itemId + index} type="button" className="miji-card" onClick={() => canRoll && onUseItem(itemId)} title={itemById(itemId).text}>
              <ItemGlyph id={itemId} />
              <b>{itemById(itemId).name}</b>
            </button>
          ))}
        </div>
      ) : null}

      <div className="classic-left">
        <button
          type="button"
          className={"dice-roll-btn" + (canRoll ? " pulse" : "") + (rolling ? " shake" : "")}
          onClick={() => canRoll && onRoll()}
          disabled={!canRoll}
        >
          <img src={diceCupUrl()} alt="" />
          <span>掷骰子</span>
          <small>Space</small>
        </button>
        <button type="button" className="item-btn" onClick={onToggleBag}>
          道具
        </button>
      </div>

      <div className="classic-right">
        <div className="hero-medallion">
          <HeroMedallion heroId={player.heroId} pose={pose} />
        </div>
        <div className="hero-nameplate">{player.name}</div>
        <div className="cash-bar">
          <span>现银 {silverOf(player).toLocaleString("en-US")}两</span>
          <span>钱庄 {player.bank.toLocaleString("en-US")}两</span>
        </div>
        {dicePick ? <div className="dice-hint">点一个步数</div> : null}
        {humanTurn ? null : <div className="dice-hint">电脑回合</div>}
      </div>
    </>
  );
}
