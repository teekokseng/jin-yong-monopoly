import { useEffect, useRef, useState } from "react";
import { soundEngine } from "../audio/soundEngine.ts";
import { wuxiaAudio } from "../audio/wuxiaAudioV5.ts";
import { HEROES, heroById } from "../data/characters.ts";
import type { HeroId } from "../engine/types.ts";
import { DEFAULT_MATCH_DAYS, MATCH_LENGTHS, normalizeCheat } from "../engine/index.ts";
import { curtainUrl, lockedStandeeUrl, portraitUrl, standeeUrl } from "../renderer/assetLoader.ts";
import { skillBlurb } from "./pass15Copy.ts";
import { onlineEnabled } from "./onlineFlag.ts";
import { ScrollSheet, SheetButton } from "./ScrollSheet.tsx";
import { P12Icon } from "./p12Icon.tsx";
import {
  assignHero,
  holderSeat,
  mineSealLabel,
  selectionSummary,
  startGameLabel,
  swapHero,
  takenSealLabel,
  type SeatPick,
} from "./heroSelect.ts";

export type SeatDraft = SeatPick;

const DEFAULT_HEROES: HeroId[] = ["guojing", "huangrong", "yangguo", "linghuchong"];

// Painted title, swipe hero carousel, and match-setup sheet
export function TitleScreen({
  unlocked,
  onUnlock,
  onStart,
  onCreateRoom,
  onJoinRoom,
  onOpenMenu,
}: {
  unlocked: boolean;
  onUnlock: () => void;
  onStart: (seats: SeatDraft[], days: number | null, seed: number) => void;
  onCreateRoom: (seats: SeatDraft[], days: number | null, seed: number) => void;
  onJoinRoom: (roomId: string) => void;
  onOpenMenu: () => void;
}) {
  const [focusSeat, setFocusSeat] = useState(0);
  const [playerCount, setPlayerCount] = useState(4);
  const [days, setDays] = useState<number | null>(DEFAULT_MATCH_DAYS);
  const [cheat, setCheat] = useState("");
  const [cheatOpen, setCheatOpen] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [note, setNote] = useState(unlocked ? "东方不败已出山。" : "输入秘技解锁");
  const [seats, setSeats] = useState<SeatDraft[]>(
    DEFAULT_HEROES.map((heroId, index) => ({ heroId, isAI: index > 0 })),
  );
  const [cardIndex, setCardIndex] = useState(0);
  const [hopKey, setHopKey] = useState(0);
  const [landscape, setLandscape] = useState(() => typeof window !== "undefined" && window.innerWidth > window.innerHeight && window.innerHeight < 500);
  const [onlineOpen, setOnlineOpen] = useState(false);
  const [roomCode, setRoomCode] = useState("");
  const [swapHeroId, setSwapHeroId] = useState<HeroId | null>(null);
  const carouselRef = useRef<HTMLDivElement>(null);
  const activeSeats = seats.slice(0, playerCount);
  const seatIndex = Math.min(focusSeat, playerCount - 1);
  const chosen = activeSeats[seatIndex]!;
  const humanCount = activeSeats.filter((seat) => !seat.isAI).length;
  const aiCount = activeSeats.length - humanCount;
  const setupSummary = playerCount + "人 · " + humanCount + "玩家 " + aiCount + "电脑 · " + (MATCH_LENGTHS.find((entry) => entry.days === days)?.label ?? "") + " ▸";
  const chosenHero = heroById(chosen.heroId);

  // Start the match from the seal, Enter, or Space
  function startMatchNow() {
    soundEngine.unlock();
    wuxiaAudio.setMood("board");
    onStart(activeSeats, days, Date.now() % 100000);
  }

  // Assign a free hero, or offer a swap when another seat holds it
  function pickHero(heroId: HeroId) {
    if (heroId === "dongfang" && !unlocked) return;
    const takenBy = holderSeat(activeSeats, heroId, seatIndex);
    if (takenBy >= 0) {
      setSwapHeroId(heroId);
      return;
    }
    setSwapHeroId(null);
    setSeats((prev) => assignHero(prev, seatIndex, heroId));
    const nextIndex = HEROES.findIndex((entry) => entry.id === heroId);
    if (nextIndex >= 0) setCardIndex(nextIndex);
  }

  // Give the centred taken hero to this seat and move the old hero across
  function confirmSwap() {
    if (!swapHeroId) return;
    setSeats((prev) => swapHero(prev.slice(0, playerCount), seatIndex, swapHeroId).concat(prev.slice(playerCount)));
    setSwapHeroId(null);
  }

  // Scroll the chosen hero card into the centre of the carousel
  function scrollToCard(index: number) {
    const root = carouselRef.current;
    const card = root?.children[index] as HTMLElement | undefined;
    card?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
    setCardIndex(index);
  }

  useEffect(() => {
    const selected = HEROES.findIndex((entry) => entry.id === chosen.heroId);
    if (selected >= 0) scrollToCard(selected);
  }, [focusSeat, playerCount, seats]);

  useEffect(() => {
    const sync = () => setLandscape(window.innerWidth > window.innerHeight && window.innerHeight < 500);
    sync();
    window.addEventListener("resize", sync);
    window.addEventListener("orientationchange", sync);
    return () => {
      window.removeEventListener("resize", sync);
      window.removeEventListener("orientationchange", sync);
    };
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (cheatOpen || setupOpen) return;
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        startMatchNow();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cheatOpen, setupOpen, seats, days, playerCount]);

  // Index of the hero card nearest the carousel centre
  function centredCardIndex(): number {
    const root = carouselRef.current;
    if (!root) return cardIndex;
    const mid = root.scrollLeft + root.clientWidth / 2;
    let best = 0;
    let bestDist = Infinity;
    [...root.children].forEach((child, index) => {
      const el = child as HTMLElement;
      const dist = Math.abs(el.offsetLeft + el.offsetWidth / 2 - mid);
      if (dist < bestDist) {
        bestDist = dist;
        best = index;
      }
    });
    return best;
  }

  // Track which hero card is centred while the player swipes
  function onCarouselScroll() {
    setCardIndex(centredCardIndex());
  }

  // After a swipe settles, assign a free hero or offer a swap
  function onCarouselSettle() {
    const root = carouselRef.current;
    // The whole cast fits on a big screen, where only a click chooses
    if (root && root.scrollWidth <= root.clientWidth + 2) return;
    const best = centredCardIndex();
    setCardIndex(best);
    setHopKey((key) => key + 1);
    const entry = HEROES[best];
    if (entry && !(entry.hidden && !unlocked)) pickHero(entry.id);
  }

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

  // Change how many seats join the match
  function setCount(count: number) {
    setPlayerCount(count);
    setFocusSeat((seat) => Math.min(seat, count - 1));
  }

  const swapSeat = swapHeroId ? holderSeat(activeSeats, swapHeroId, seatIndex) : -1;

  return (
    <div className="title-stage curtain-stage" style={{ backgroundImage: "url(" + curtainUrl(landscape) + ")" }}>
      <div className="title-top">
        <img className="title-logo" src="/assets/ui/brand/title-logo.webp" alt="金庸大富翁" width={722} height={283} />
        <div className="title-tools">
          <button type="button" className="title-icon-btn" onClick={onOpenMenu} aria-label="音律">
            <P12Icon name="music" />
          </button>
          <button type="button" className="title-icon-btn" onClick={() => setCheatOpen((open) => !open)} aria-label="秘籍口令">
            <P12Icon name="scroll-secret" />
          </button>
        </div>
      </div>
      {cheatOpen ? (
        <div className="cheat-scroll">
          <input value={cheat} onChange={(event) => setCheat(event.target.value)} placeholder="输入秘技" />
          <button type="button" className="seal-btn" onClick={submitCheat}>
            念咒
          </button>
          <p>{note}</p>
        </div>
      ) : null}

      <div className="title-right">
        <div className="hero-carousel" role="list" ref={carouselRef} onScroll={onCarouselScroll} onPointerUp={onCarouselSettle} onTouchEnd={onCarouselSettle}>
          {HEROES.map((entry, index) => {
            const locked = Boolean(entry.hidden && !unlocked);
            const takenBy = holderSeat(activeSeats, entry.id, seatIndex);
            const taken = takenBy >= 0;
            const selected = !locked && chosen.heroId === entry.id;
            return (
              <button
                type="button"
                role="listitem"
                className={"hero-card p12-dialog" + (selected ? " on" : "") + (taken ? " taken" : "") + (locked ? " locked" : "") + (cardIndex === index ? " centre" : "") + (cardIndex === index ? " hop" : "")}
                key={entry.id + (cardIndex === index ? "-" + hopKey : "")}
                onClick={() => {
                  scrollToCard(index);
                  if (!locked) pickHero(entry.id);
                }}
              >
                {selected ? <span className="hero-seal mine">{mineSealLabel(seatIndex, !chosen.isAI)}</span> : null}
                {selected ? <span className="hero-seat-ribbon">{seatIndex + 1}席 · {chosen.isAI ? "电脑" : "你"}</span> : null}
                {taken ? <span className="hero-seal taken">{takenSealLabel(takenBy, activeSeats[takenBy]!.isAI)}</span> : null}
                {locked ? (
                  <span className="hero-locked-art">
                    <img className="hero-card-art" src={lockedStandeeUrl(entry.id)} alt="" />
                    <span className="hero-locked-copy">
                      <strong>？？？</strong>
                      <small>输入秘技解锁</small>
                    </span>
                  </span>
                ) : (
                  <>
                    <span className="hero-stage">
                      {cardIndex === index ? <i className="hero-burst" /> : null}
                      <img className="hero-card-art" src={standeeUrl(entry.id)} alt={entry.name} />
                      <img className="hero-card-plinth" src="/assets/ui/hero-plinth.webp" alt="" />
                    </span>
                    <span className="hero-info">
                      <strong className="p12-nameplate">{entry.name}</strong>
                      <em>{entry.title}</em>
                      <span className="hero-skill">
                        <P12Icon name="fire" />
                        绝技 · {entry.buffName}
                      </span>
                      <span className="hero-skill-blurb">{skillBlurb(entry.id).perk}</span>
                      <span className="hero-quirk">
                        <P12Icon name="dizzy" />
                        怪癖 · {entry.debuffName}
                      </span>
                      <span className="hero-quirk-blurb">{skillBlurb(entry.id).quirk}</span>
                    </span>
                  </>
                )}
              </button>
            );
          })}
        </div>
        <div className="hero-dots" role="tablist" aria-label="侠客名册">
          {HEROES.map((entry, index) => {
            const chosenDot = entry.id === chosen.heroId;
            return (
              <button
                key={entry.id}
                type="button"
                className={"hero-dot" + (chosenDot ? " on" : "") + (cardIndex === index ? " centre" : "")}
                aria-label={entry.hidden && !unlocked ? "未解锁侠客" : entry.name}
                onClick={() => scrollToCard(index)}
              />
            );
          })}
        </div>
      </div>

      <div className="title-actions">
        <div className="hero-summary p12-scroll">{selectionSummary(chosenHero.name, seatIndex)}</div>
        {swapHeroId && swapSeat >= 0 ? (
          <button type="button" className="setup-open p12-btn jade" onClick={confirmSwap}>
            与{swapSeat + 1}席交换
          </button>
        ) : null}
        <button type="button" className="setup-open p12-btn jade" onClick={() => setSetupOpen(true)}>
          {setupSummary}
        </button>
        {onlineEnabled ? (
          <button type="button" className="online-room setup-open p12-btn jade" onClick={() => setOnlineOpen(true)}>
            联机
          </button>
        ) : null}
        <button type="button" className="start-game p12-btn vermilion" onClick={startMatchNow}>
          {startGameLabel(chosenHero.name)}
        </button>
      </div>

      {onlineEnabled ? (
        <ScrollSheet
          title="联机"
          sheetClass="online-sheet"
          open={onlineOpen}
          onClose={() => setOnlineOpen(false)}
          footer={
            <SheetButton kind="parchment" onClick={() => setOnlineOpen(false)}>
              关闭
            </SheetButton>
          }
        >
          <button
            type="button"
            className="online-room start-game p12-btn vermilion"
            onClick={() => {
              setOnlineOpen(false);
              onCreateRoom(activeSeats, days, Date.now() % 100000);
            }}
          >
            创建房间
          </button>
          <label className="online-join">
            房间号
            <input value={roomCode} onChange={(event) => setRoomCode(event.target.value)} maxLength={12} />
          </label>
          <button
            type="button"
            className="online-room setup-open p12-btn jade"
            onClick={() => {
              const code = roomCode.trim();
              if (!code) return;
              setOnlineOpen(false);
              onJoinRoom(code);
            }}
          >
            加入房间
          </button>
        </ScrollSheet>
      ) : null}

      <ScrollSheet
        title="对局设置"
        sheetClass="setup-sheet"
        open={setupOpen}
        onClose={() => setSetupOpen(false)}
        footer={
          <SheetButton kind="parchment" onClick={() => setSetupOpen(false)}>
            完成
          </SheetButton>
        }
      >
        <div className="count-row">
          {[1, 2, 3, 4].map((count) => (
            <button
              key={count}
              type="button"
              className={"player-chip p12-btn" + (playerCount === count ? " on vermilion" : " jade")}
              onClick={() => setCount(count)}
            >
              {count}P
            </button>
          ))}
        </div>
        <div className="seat-setup">
          {activeSeats.map((seat, index) => (
            <div key={index} className={"seat-setup-row" + (focusSeat === index ? " on" : "")}>
              <button type="button" className="player-chip seat-pick" onClick={() => setFocusSeat(index)}>
                <img src={portraitUrl(seat.heroId)} alt="" />
                <b>
                  {index + 1}席 {heroById(seat.heroId).name}
                </b>
                {focusSeat === index ? <em className="seat-editing">选侠客中</em> : null}
              </button>
              <button
                type="button"
                className="player-chip"
                onClick={() => setSeats((prev) => prev.map((entry, i) => (i === index ? { ...entry, isAI: !entry.isAI } : entry)))}
              >
                {seat.isAI ? "电脑" : "玩家"}
              </button>
            </div>
          ))}
        </div>
        <p className="p12-section">对局时长 · 期满身家最高者胜</p>
        <div className="mode-row">
          {MATCH_LENGTHS.map((entry) => (
            <SheetButton key={entry.label} kind={days === entry.days ? "lacquer" : "parchment"} onClick={() => setDays(entry.days)}>
              {entry.label} · {entry.note}
            </SheetButton>
          ))}
        </div>
      </ScrollSheet>
    </div>
  );
}
