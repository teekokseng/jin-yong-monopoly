import { useEffect, useRef, useState } from "react";
import { dateLabel, dayKind, isCalendar, nextWeekendEvent, weekdayLabel } from "../engine/calendar.ts";
import { netWorth } from "../engine/characters.ts";
import type { GameState, ItemId, PlayerState } from "../engine/types.ts";
import { diceCupUrl, heroMoodUrl, portraitUrl } from "../renderer/assetLoader.ts";
import type { WorldBoard } from "../renderer/worldBoard.ts";
import type { LayoutMode } from "./layoutMode.ts";
import { P12Icon } from "./p12Icon.tsx";

// Count of lots this seat currently owns
function lotsOf(state: GameState, playerId: number): number {
  return state.properties.filter((prop) => prop.owner === playerId).length;
}

// Place in the race by total worth, 1 for the leader
function rankOf(state: GameState, seat: PlayerState): number {
  const mine = netWorth(state, seat);
  return 1 + state.players.filter((other) => other.alive && other.id !== seat.id && netWorth(state, other) > mine).length;
}

// Silver that rolls to its new value and shows how much came or went
function Money({ value, float = true }: { value: number; float?: boolean }) {
  const [shown, setShown] = useState(value);
  const [change, setChange] = useState<{ by: number; key: number } | null>(null);
  const from = useRef(value);
  useEffect(() => {
    const start = from.current;
    if (start === value) return;
    from.current = value;
    setChange((prev) => ({ by: value - start, key: (prev?.key ?? 0) + 1 }));
    const began = performance.now();
    let frame = 0;
    const roll = () => {
      const t = Math.min(1, (performance.now() - began) / 620);
      setShown(Math.round(start + (value - start) * (1 - Math.pow(1 - t, 3))));
      if (t < 1) frame = requestAnimationFrame(roll);
    };
    frame = requestAnimationFrame(roll);
    const clear = window.setTimeout(() => setChange(null), 1700);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(clear);
      setShown(value);
    };
  }, [value]);
  return (
    <span className={"money" + (change ? (change.by > 0 ? " up" : " down") : "")}>
      {shown.toLocaleString("zh-CN")}
      {float && change ? (
        <i key={change.key} className={"money-change " + (change.by > 0 ? "up" : "down")}>
          {(change.by > 0 ? "+" : "−") + Math.abs(change.by).toLocaleString("zh-CN")}
        </i>
      ) : null}
    </span>
  );
}

// Portrait that shows how the hero is taking it
function Face({ seat }: { seat: PlayerState }) {
  const low = !seat.alive || seat.expression === "dizzy" || seat.expression === "shocked";
  return <img className="face" src={low ? heroMoodUrl(seat.heroId, seat.expression === "shocked" ? "angry" : "sad") : portraitUrl(seat.heroId)} alt="" />;
}

// One rival or the player on the scoreboard
function SeatCard({ state, seat, acting, onOpen }: { state: GameState; seat: PlayerState; acting: boolean; onOpen: () => void }) {
  const rank = rankOf(state, seat);
  return (
    <button type="button" className={"seat-card s" + seat.id + (acting ? " acting" : "") + (seat.alive ? "" : " out") + (seat.isAI ? "" : " me")} onClick={onOpen} aria-label={seat.name + " 现银" + seat.cash + "两，第" + rank}>
      <span className="seat-face">
        <Face seat={seat} />
      </span>
      <span className="seat-body">
        <span className="seat-name">
          {seat.name}
          <small>{seat.alive ? "地产 " + lotsOf(state, seat.id) : "出局"}</small>
        </span>
        <span className="seat-cash">
          <img src="/assets/ui/kit/icon-ingot.webp" alt="" />
          <Money value={seat.cash} />
        </span>
      </span>
      {seat.alive ? <i className={"seat-rank r" + rank}>{rank}</i> : null}
    </button>
  );
}

// Date, weekday, days left, and how far off the next weekend event is
function DayCard({ day, left }: { day: number; left: number | null }) {
  const next = nextWeekendEvent(day);
  const when = next.inDays === 0 ? "今日" : next.inDays === 1 ? "明日" : next.inDays + "天后";
  return (
    <div key={day} className={"day-card " + dayKind(day)} aria-label={dateLabel(day) + " " + weekdayLabel(day)}>
      <span>{weekdayLabel(day)}</span>
      <b>{dateLabel(day)}</b>
      <small>
        {when}
        {next.title}
      </small>
      <em className={left !== null && left <= 5 ? "late" : ""}>{left === null ? "无尽" : left <= 1 ? "最后一天" : "还剩" + left + "天"}</em>
    </div>
  );
}

// Named amount with its painted coin
function Purse({ icon, label, value }: { icon: string; label: string; value: number }) {
  return (
    <span className={"purse " + icon}>
      <img src={icon === "bank" ? "/assets/ui/kit/icon-seal.webp" : icon === "coin" ? "/assets/ui/kit/icon-coin.webp" : "/assets/ui/kit/icon-ingot.webp"} alt="" />
      <small>{label}</small>
      <Money value={value} float={icon === "cash"} />
    </span>
  );
}

// Match HUD: scoreboard, turn banner, calendar, and the player's own dock
export function ClassicHud({
  state,
  player,
  board,
  humanTurn,
  canRoll,
  rolling,
  overview,
  status,
  layout,
  actingId,
  day,
  aiming,
  onRoll,
  onRelease,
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
  day: number;
  aiming: boolean;
  onRoll: () => void;
  onRelease: (held: number) => void;
  onToggleBag: () => void;
  onOpenMenu: () => void;
  onOverviewHold: (on: boolean) => void;
  onUseItem: (itemId: ItemId) => void;
  onOpenProfile: (seatId: number) => void;
  onOpenScoreboard: () => void;
}) {
  const phone = layout === "phone-portrait" || layout === "phone-landscape";
  const landscape = layout === "phone-landscape";
  const walkLeft = board.walkLeft;
  const calendar = isCalendar(state);
  const roundsLeft = state.maxRounds ? Math.max(0, state.maxRounds - day + 1) : null;
  const lastFive = roundsLeft !== null && roundsLeft > 0 && roundsLeft <= 5;
  const finalRound = roundsLeft === 1;
  const steps = walkLeft > 0 ? walkLeft : state.phase === "AWAITING_DIRECTION" && humanTurn ? state.remainingSteps : 0;
  // The dock always belongs to the person playing, even while a computer moves
  const own = state.players.find((seat) => !seat.isAI && seat.id === player.id) ?? state.players.find((seat) => !seat.isAI) ?? player;
  const acting = state.players[actingId];

  const cards = state.players.map((seat) => (
    <SeatCard key={seat.id} state={state} seat={seat} acting={seat.id === actingId} onOpen={() => (phone ? onOpenScoreboard() : onOpenProfile(seat.id))} />
  ));
  // Hold and let go, or tap to start and tap to stop; a click without a pointer comes from the keyboard
  const pressedAt = useRef(0);
  const dice = (
    <button
      type="button"
      className={"dice-roll-btn" + (aiming ? " aiming" : canRoll ? " pulse" : "") + (rolling ? " shake" : "")}
      disabled={!canRoll}
      onPointerDown={() => {
        pressedAt.current = performance.now();
        if (canRoll) onRoll();
      }}
      onPointerUp={() => onRelease(performance.now() - pressedAt.current)}
      onClick={(event) => {
        if (event.detail === 0 && canRoll) onRoll();
      }}
    >
      <img src={diceCupUrl()} alt="" />
      <span>{aiming ? "出手" : "掷骰"}</span>
    </button>
  );
  const bag = (
    <button type="button" className="tool-btn dock-bag" onClick={onToggleBag} aria-label={"道具 " + own.items.length + " 件"}>
      <img src="/assets/ui/pass12b/icon-scroll-secret.webp" alt="" />
      <span>道具</span>
      <i>{own.items.length}</i>
    </button>
  );
  const overviewHold = {
    onPointerDown: () => onOverviewHold(true),
    onPointerUp: () => onOverviewHold(false),
    onPointerCancel: () => onOverviewHold(false),
    onPointerLeave: () => onOverviewHold(false),
  };

  return (
    <>
      <div className={"score-strip" + (phone ? "" : " roomy")}>
        <div className="seat-list">{cards}</div>
        {landscape ? null : (
          <button type="button" className="tool-btn gear-btn" onClick={onOpenMenu} aria-label="设置">
            <P12Icon name="settings" />
          </button>
        )}
        {!calendar && roundsLeft !== null ? <span className={"round-pill" + (lastFive ? " danger" : "")}>{finalRound ? "最终回合" : "剩" + roundsLeft + "回合"}</span> : null}
      </div>

      <div key={status} className={"turn-banner s" + actingId + (acting && !acting.isAI ? " mine" : "")} role="status">
        <span>{status}</span>
      </div>

      {calendar ? <DayCard day={day} left={roundsLeft} /> : null}

      {phone ? null : (
        <div className="classic-tools">
          <button type="button" className={"overview-hold" + (overview ? " on" : "")} {...overviewHold}>
            全景
          </button>
        </div>
      )}

      {landscape ? (
        <>
          <div className="classic-left">
            {dice}
            {bag}
            <button type="button" className={"tool-btn overview-hold" + (overview ? " on" : "")} {...overviewHold}>
              <span>全景</span>
            </button>
            <button type="button" className="tool-btn gear-btn" onClick={onOpenMenu} aria-label="设置">
              <P12Icon name="settings" />
            </button>
          </div>
          <div className="classic-right">
            <button type="button" className={"hero-medallion s" + own.id} onClick={() => onOpenProfile(own.id)} aria-label={own.name + "的侠客谱"}>
              <Face seat={own} />
              <b>{own.name}</b>
            </button>
            <Purse icon="cash" label="现银" value={own.cash} />
            <Purse icon="bank" label="钱庄" value={own.bank} />
            {calendar ? <Purse icon="coin" label="铜钱" value={own.coins ?? 0} /> : null}
          </div>
        </>
      ) : (
        <div className={"classic-dock s" + own.id}>
          <button type="button" className={"hero-medallion s" + own.id} onClick={() => onOpenProfile(own.id)} aria-label={own.name + "的侠客谱"}>
            <Face seat={own} />
            <b>{own.name}</b>
          </button>
          <div className="dock-purses">
            <Purse icon="cash" label="现银" value={own.cash} />
            <Purse icon="bank" label="钱庄" value={own.bank} />
            {calendar ? <Purse icon="coin" label="铜钱" value={own.coins ?? 0} /> : null}
          </div>
          {bag}
          {steps > 0 && humanTurn ? (
            <div className="dock-steps" aria-label={"剩" + steps + "步"}>
              <b>{steps}</b>
              <span>步</span>
            </div>
          ) : (
            dice
          )}
        </div>
      )}
      {lastFive ? <div className="last-five-banner">{calendar ? (finalRound ? "最后一天" : "最后" + roundsLeft + "天!") : finalRound ? "最终回合" : "最后5回合!"}</div> : null}
    </>
  );
}
