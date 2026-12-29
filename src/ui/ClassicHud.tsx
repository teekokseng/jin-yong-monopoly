import type { GameState, ItemId, PlayerState } from "../engine/types.ts";
import { diceCupUrl, portraitUrl } from "../renderer/assetLoader.ts";
import type { WorldBoard } from "../renderer/worldBoard.ts";
import type { LayoutMode } from "./layoutMode.ts";
import { Portrait } from "./portraits.tsx";
import { P12Icon, P12Medal } from "./p12Icon.tsx";

const RING = ["#E8453C", "#2E86DE", "#27AE60", "#F4B400"];

// Pocket cash shown on the scoreboard and medallion
function silverOf(player: PlayerState): number {
  return player.cash;
}

// Count of lots this seat currently owns
function lotsOf(state: GameState, playerId: number): number {
  return state.properties.filter((prop) => prop.owner === playerId).length;
}

// One compact phone chip: owner ring, portrait, and cash
function StripChip({ seat, acting }: { seat: PlayerState; acting: boolean }) {
  return (
    <span className={"strip-chip p" + seat.id + (acting ? " acting" : "")} style={{ ["--ring" as string]: RING[seat.id] ?? RING[0] }}>
      <Portrait heroId={seat.heroId} expression={seat.expression} size={26} />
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
  speed,
  overview,
  status,
  layout,
  actingId,
  onRoll,
  onToggleBag,
  onOpenMenu,
  onOverview,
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
  actingId: number;
  onRoll: () => void;
  onToggleBag: () => void;
  onOpenMenu: () => void;
  onOverview: () => void;
  onUseItem: (itemId: ItemId) => void;
  onOpenProfile: (seatId: number) => void;
  onOpenScoreboard: () => void;
}) {
  const phone = layout === "phone-portrait" || layout === "phone-landscape";
  const landscape = layout === "phone-landscape";
  const compact = layout !== "desktop";
  const leftSeats = state.players.slice(0, Math.ceil(state.players.length / 2));
  const rightSeats = state.players.slice(Math.ceil(state.players.length / 2));
  void board;
  void dicePick;

  return (
    <>
      {phone ? (
        <button type="button" className="score-strip" onClick={onOpenScoreboard} aria-label="打开战况">
          <P12Icon name="scoreboard" className="score-strip-icon" />
          <span className="score-strip-side">
            {leftSeats.map((seat) => (
              <StripChip key={seat.id} seat={seat} acting={seat.id === actingId} />
            ))}
          </span>
          <span className="score-strip-banner">
            <i className={"seat-dot p" + actingId} />
            {status}
          </span>
          <span className="score-strip-side">
            {rightSeats.map((seat) => (
              <StripChip key={seat.id} seat={seat} acting={seat.id === actingId} />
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

      <div className="classic-dock">
        <div className="classic-left">
          <button
            type="button"
            className={"dice-roll-btn p12-btn gold" + (canRoll ? " pulse" : "") + (rolling ? " shake" : "")}
            onClick={() => canRoll && onRoll()}
            disabled={!canRoll}
          >
            <img src={diceCupUrl()} alt="" />
            <span>{landscape ? "掷骰" : "掷骰子"}</span>
          </button>
          <button type="button" className="item-btn p12-btn jade" onClick={onToggleBag}>
            道具
          </button>
          {compact ? (
            <button type="button" className="item-btn p12-btn jade" onClick={onOverview}>
              {overview ? "跟随" : "全景"}
            </button>
          ) : null}
          {compact ? (
            <button type="button" className="item-btn gear-btn p12-btn jade" onClick={onOpenMenu} aria-label="设置">
              <P12Icon name="settings" />
            </button>
          ) : null}
        </div>

        <div className={"classic-right" + (player.isAI ? " ai-acting" : "")}>
          <button type="button" className="hero-medallion" onClick={() => onOpenProfile(player.id)} aria-label={player.name + "的侠客谱"}>
            <P12Medal seatId={player.id} size={48}>
              <img className="portrait" src={portraitUrl(player.heroId)} alt="" />
            </P12Medal>
            <span className={"actor-tag" + (player.isAI ? " ai" : " you")}>{player.isAI ? "电脑" : "你"}</span>
          </button>
          <div className="hero-nameplate p12-nameplate">{player.name}</div>
          <div className="cash-bar">
            <span>
              <i className="p12-coin" />
              现银 {silverOf(player).toLocaleString("zh-CN")}
            </span>
            <span>
              <i className="p12-ingot" />
              钱庄 {player.bank.toLocaleString("zh-CN")}
            </span>
          </div>
          {player.isAI ? <div className="ai-turn-line">电脑行动中</div> : null}
          {compact && !phone ? <div className="speed-read">速度 {speed === 1 ? "常速" : speed === 2 ? "加快" : "飞快"}</div> : null}
        </div>
      </div>
    </>
  );
}
