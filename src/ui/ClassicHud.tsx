import { useEffect, useState } from "react";
import { itemById } from "../data/items.ts";
import type { Expression, GameState, ItemId, PlayerState } from "../engine/types.ts";
import { diceCupUrl, hasHeroSheet, heroSheetUrl } from "../renderer/assetLoader.ts";
import { GUOJING_SHEET } from "../renderer/heroSprite.ts";
import type { WorldBoard } from "../renderer/worldBoard.ts";
import type { LayoutMode } from "./layoutMode.ts";
import { ItemGlyph, Portrait } from "./portraits.tsx";

const RING = ["#E8453C", "#2E86DE", "#27AE60", "#F4B400"];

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

// One compact phone chip: owner ring, portrait, and cash
function StripChip({ seat }: { seat: PlayerState }) {
  return (
    <span className={"strip-chip p" + seat.id} style={{ ["--ring" as string]: RING[seat.id] ?? RING[0] }}>
      <Portrait heroId={seat.heroId} expression={seat.expression} size={22} />
      <small>{silverOf(seat).toLocaleString("zh-CN")}</small>
    </span>
  );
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
  layout,
  onRoll,
  onToggleBag,
  onOpenMenu,
  onOverview,
  onUseItem,
  onOpenProfile,
  onOpenScoreboard,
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
  layout: LayoutMode;
  onRoll: () => void;
  onToggleBag: () => void;
  onOpenMenu: () => void;
  onOverview: () => void;
  onUseItem: (itemId: ItemId) => void;
  onOpenProfile: (seatId: number) => void;
  onOpenScoreboard: () => void;
}) {
  const pose = useLivePose(board, player);
  const phone = layout === "phone-portrait" || layout === "phone-landscape";
  const compact = layout !== "desktop";
  const leftSeats = state.players.slice(0, Math.ceil(state.players.length / 2));
  const rightSeats = state.players.slice(Math.ceil(state.players.length / 2));

  return (
    <>
      {phone ? (
        <button type="button" className="score-strip" onClick={onOpenScoreboard} aria-label="打开战况">
          <span className="score-strip-side">
            {leftSeats.map((seat) => (
              <StripChip key={seat.id} seat={seat} />
            ))}
          </span>
          <span className="score-strip-banner">{status}</span>
          <span className="score-strip-side">
            {rightSeats.map((seat) => (
              <StripChip key={seat.id} seat={seat} />
            ))}
          </span>
        </button>
      ) : (
        <div className={"score-scroll" + (compact ? " compact" : "")}>
          {compact ? null : <div className="score-goal">目标：一万五千两 或 对手破产</div>}
          <div className="score-row">
            {state.players.map((seat) => (
              <button
                key={seat.id}
                type="button"
                className={"score-seat" + (seat.id === player.id ? " on" : "") + (seat.alive ? "" : " out")}
                onClick={() => onOpenProfile(seat.id)}
              >
                <Portrait heroId={seat.heroId} expression={seat.expression} size={compact ? 36 : 28} />
                <b>{seat.name}</b>
                <span>{silverOf(seat).toLocaleString("zh-CN")}两</span>
                <em>地产 {lotsOf(state, seat.id)}</em>
              </button>
            ))}
          </div>
        </div>
      )}

      {phone ? null : (
        <div className="status-pill">
          <span>{status}</span>
          <small>第{state.round}回合</small>
        </div>
      )}

      {compact ? null : (
        <div className="classic-tools">
          <button type="button" className={overview ? "on" : ""} onClick={onOverview}>
            {overview ? "跟随" : "全景"}
          </button>
          <button type="button" onClick={onOpenMenu}>
            菜单
          </button>
        </div>
      )}

      {bagOpen ? (
        <div className="item-tray">
          {player.items.length === 0 ? <span>行囊空空，走到牌坊或钱庄再买道具。</span> : null}
          {player.items.map((itemId, index) => (
            <button key={itemId + index} type="button" className="miji-card" onClick={() => canRoll && onUseItem(itemId)}>
              <ItemGlyph id={itemId} />
              <b>{itemById(itemId).name}</b>
              <small>{itemById(itemId).text}</small>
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
        </button>
        <button type="button" className="item-btn" onClick={onToggleBag}>
          道具
        </button>
        {compact ? (
          <button type="button" className="item-btn" onClick={onOverview}>
            {overview ? "跟随" : "全景"}
          </button>
        ) : null}
        {compact ? (
          <button type="button" className="item-btn gear-btn" onClick={onOpenMenu} aria-label="设置">
            ⚙
          </button>
        ) : null}
      </div>

      <div className="classic-right">
        <button type="button" className="hero-medallion" onClick={() => onOpenProfile(player.id)} aria-label={player.name + "的侠客谱"}>
          <HeroMedallion heroId={player.heroId} pose={pose} />
        </button>
        <div className="hero-nameplate">{player.name}</div>
        <div className="cash-bar">
          <span>现银 {silverOf(player).toLocaleString("zh-CN")}两</span>
          <span>钱庄 {player.bank.toLocaleString("zh-CN")}两</span>
        </div>
        {dicePick ? <div className="dice-hint">点一个步数</div> : null}
        {humanTurn ? null : <div className="dice-hint">电脑回合</div>}
        {compact && !phone ? <div className="speed-read">速度 {speed === 1 ? "常速" : speed === 2 ? "加快" : "飞快"}</div> : null}
      </div>
    </>
  );
}
