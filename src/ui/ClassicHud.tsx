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

// One compact phone chip: fixed portrait column and tabular cash
function StripChip({ seat, acting }: { seat: PlayerState; acting: boolean }) {
  return (
    <span className={"strip-chip p" + seat.id + (acting ? " acting" : "")} style={{ ["--ring" as string]: RING[seat.id] ?? RING[0] }}>
      <span className="strip-portrait">
        <Portrait heroId={seat.heroId} expression={seat.expression} size={22} />
      </span>
      <small>{silverOf(seat)}</small>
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
  onOverviewHold,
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
  onOverviewHold: (on: boolean) => void;
  onUseItem: (itemId: ItemId) => void;
  onOpenProfile: (seatId: number) => void;
  onOpenScoreboard: () => void;
}) {
  const phone = layout === "phone-portrait" || layout === "phone-landscape";
  const landscape = layout === "phone-landscape";
  const compact = layout !== "desktop";
  const leftSeats = state.players.slice(0, Math.ceil(state.players.length / 2));
  const rightSeats = state.players.slice(Math.ceil(state.players.length / 2));
  const walkLeft = board.walkLeft;
  const roundsLeft = state.maxRounds ? Math.max(0, state.maxRounds - state.round + 1) : null;
  const lastFive = roundsLeft !== null && roundsLeft > 0 && roundsLeft <= 5;
  const finalRound = roundsLeft === 1;
  void dicePick;
  void humanTurn;
  void speed;

  return (
    <>
      {phone ? (
        <div className="score-strip">
          <button type="button" className="score-strip-main" onClick={onOpenScoreboard} aria-label="打开战况">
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
          {roundsLeft !== null ? (
            <span className={"round-pill" + (lastFive ? " danger" : "")}>{finalRound ? "最终回合" : "剩" + roundsLeft + "回合"}</span>
          ) : null}
          {landscape ? null : (
            <>
              <button
                type="button"
                className={"strip-hold" + (overview ? " on" : "")}
                onPointerDown={() => onOverviewHold(true)}
                onPointerUp={() => onOverviewHold(false)}
                onPointerCancel={() => onOverviewHold(false)}
                onPointerLeave={() => onOverviewHold(false)}
              >
                全景
              </button>
              <button type="button" className="strip-hold gear-btn" onClick={onOpenMenu} aria-label="设置">
                <P12Icon name="settings" />
              </button>
            </>
          )}
        </div>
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
          <button
            type="button"
            className={overview ? "on" : ""}
            onPointerDown={() => onOverviewHold(true)}
            onPointerUp={() => onOverviewHold(false)}
            onPointerCancel={() => onOverviewHold(false)}
          >
            全景
          </button>
          <button type="button" onClick={onOpenMenu}>
            菜单
          </button>
        </div>
      )}

      {landscape ? (
        <>
          <div className="classic-left">
            <button
              type="button"
              className={"dice-roll-btn p12-btn gold" + (canRoll ? " pulse" : "") + (rolling ? " shake" : "")}
              onClick={() => canRoll && onRoll()}
              disabled={!canRoll}
            >
              <img src={diceCupUrl()} alt="" />
              <span>掷骰</span>
            </button>
            <button type="button" className="item-btn" onClick={onToggleBag}>
              道具
            </button>
            <button
              type="button"
              className={"item-btn" + (overview ? " on" : "")}
              onPointerDown={() => onOverviewHold(true)}
              onPointerUp={() => onOverviewHold(false)}
              onPointerCancel={() => onOverviewHold(false)}
              onPointerLeave={() => onOverviewHold(false)}
            >
              全景
            </button>
            <button type="button" className="item-btn gear-btn" onClick={onOpenMenu} aria-label="设置">
              <P12Icon name="settings" />
            </button>
          </div>
          <div className="classic-right">
            <button type="button" className="hero-medallion" onClick={() => onOpenProfile(player.id)} aria-label={player.name + "的侠客谱"}>
              <P12Medal seatId={player.id} size={48}>
                <img className="portrait" src={portraitUrl(player.heroId)} alt="" />
              </P12Medal>
            </button>
            <div className="hero-nameplate">{player.name}</div>
            <div className="cash-bar">
              <span>现银 {silverOf(player).toLocaleString("zh-CN")}两</span>
              <span>钱庄 {player.bank.toLocaleString("zh-CN")}两</span>
            </div>
          </div>
        </>
      ) : (
        <div className="classic-dock">
          <button type="button" className="hero-medallion" onClick={() => onOpenProfile(player.id)} aria-label={player.name + "的侠客谱"}>
            <P12Medal seatId={player.id} size={48}>
              <img className="portrait" src={portraitUrl(player.heroId)} alt="" />
            </P12Medal>
          </button>
          <div className="dock-cash">
            <span>现银</span>
            <b className="p12-num">{silverOf(player).toLocaleString("zh-CN")}</b>
          </div>
          <div className="dock-left">剩{walkLeft}</div>
          <button
            type="button"
            className={"dice-roll-btn p12-btn gold" + (canRoll ? " pulse" : "") + (rolling ? " shake" : "")}
            onClick={() => canRoll && onRoll()}
            disabled={!canRoll}
          >
            <img src={diceCupUrl()} alt="" />
            <span>掷骰</span>
          </button>
        </div>
      )}
      {lastFive ? <div className="last-five-banner">{finalRound ? "最终回合" : "最后5回合!"}</div> : null}
    </>
  );
}
