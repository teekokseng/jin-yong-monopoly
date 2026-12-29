import { useEffect, useRef, useState } from "react";
import { soundEngine } from "../audio/soundEngine.ts";
import { wuxiaAudio } from "../audio/wuxiaAudioV4.ts";
import { HEROES, heroById } from "../data/characters.ts";
import type { GameMode, HeroId } from "../engine/types.ts";
import { normalizeCheat } from "../engine/index.ts";
import { lockedStandeeUrl, portraitUrl, standeeUrl, titleBgUrl } from "../renderer/assetLoader.ts";
import { ScrollSheet, SheetButton } from "./ScrollSheet.tsx";

export type SeatDraft = { heroId: HeroId; isAI: boolean };

const DEFAULT_HEROES: HeroId[] = ["guojing", "huangrong", "yangguo", "linghuchong"];

// Painted title, swipe hero carousel, and match-setup sheet
export function TitleScreen({
  unlocked,
  onUnlock,
  onStart,
  onOpenMenu,
}: {
  unlocked: boolean;
  onUnlock: () => void;
  onStart: (seats: SeatDraft[], mode: GameMode, seed: number) => void;
  onOpenMenu: () => void;
}) {
  const [focusSeat, setFocusSeat] = useState(0);
  const [playerCount, setPlayerCount] = useState(4);
  const [mode, setMode] = useState<GameMode>("bankruptcy");
  const [cheat, setCheat] = useState("");
  const [cheatOpen, setCheatOpen] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [note, setNote] = useState(unlocked ? "东方不败已出山。" : "输入秘技解锁");
  const [seats, setSeats] = useState<SeatDraft[]>(
    DEFAULT_HEROES.map((heroId, index) => ({ heroId, isAI: index > 0 })),
  );
  const [cardIndex, setCardIndex] = useState(0);
  const carouselRef = useRef<HTMLDivElement>(null);
  const activeSeats = seats.slice(0, playerCount);
  const humanCount = activeSeats.filter((seat) => !seat.isAI).length;
  const aiCount = activeSeats.length - humanCount;
  const setupSummary = playerCount + "人 · " + humanCount + "玩家 " + aiCount + "电脑 ▸";

  // Start the match from the seal, Enter, or Space
  function startMatchNow() {
    soundEngine.unlock();
    wuxiaAudio.setMood("board");
    onStart(activeSeats, mode, Date.now() % 100000);
  }

  // Assign the focused hero to the active seat when nobody else holds it
  function pickHero(heroId: HeroId) {
    if (heroId === "dongfang" && !unlocked) return;
    const seatIndex = Math.min(focusSeat, playerCount - 1);
    setSeats((prev) => {
      if (prev.slice(0, playerCount).some((seat, index) => index !== seatIndex && seat.heroId === heroId)) return prev;
      return prev.map((seat, index) => (index === seatIndex ? { ...seat, heroId } : seat));
    });
    const nextIndex = HEROES.findIndex((entry) => entry.id === heroId);
    if (nextIndex >= 0) setCardIndex(nextIndex);
  }

  // Scroll the chosen hero card into the centre of the carousel
  function scrollToCard(index: number) {
    const root = carouselRef.current;
    const card = root?.children[index] as HTMLElement | undefined;
    card?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
    setCardIndex(index);
  }

  useEffect(() => {
    const selected = HEROES.findIndex((entry) => entry.id === activeSeats[Math.min(focusSeat, playerCount - 1)]!.heroId);
    if (selected >= 0) scrollToCard(selected);
  }, [focusSeat, playerCount, seats]);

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
  }, [cheatOpen, setupOpen, seats, mode, playerCount]);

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

  // After a swipe settles, assign the centred unlocked hero
  function onCarouselSettle() {
    const best = centredCardIndex();
    setCardIndex(best);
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

  return (
    <div className="title-stage" style={{ backgroundImage: "url(" + titleBgUrl() + ")" }}>
      <div className="title-top">
        <img className="title-logo" src="/assets/ui/brand/title-logo.webp" alt="金庸大富翁" width={722} height={283} />
        <div className="title-tools">
          <button type="button" className="title-icon-btn" onClick={onOpenMenu} aria-label="音律">
            音
          </button>
          <button type="button" className="title-icon-btn" onClick={() => setCheatOpen((open) => !open)} aria-label="秘籍口令">
            秘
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
            const taken = activeSeats.some((seat, seatIndex) => seatIndex !== Math.min(focusSeat, playerCount - 1) && seat.heroId === entry.id);
            const selected = !locked && activeSeats[Math.min(focusSeat, playerCount - 1)]!.heroId === entry.id;
            return (
              <button
                key={entry.id}
                type="button"
                role="listitem"
                className={"hero-card" + (selected ? " on" : "") + (taken ? " taken" : "") + (locked ? " locked" : "") + (cardIndex === index ? " centre" : "")}
                onClick={() => {
                  scrollToCard(index);
                  if (!locked) pickHero(entry.id);
                }}
              >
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
                    <img className="hero-card-art" src={standeeUrl(entry.id)} alt={entry.name} />
                    <span className="hero-info">
                      <strong>{entry.name}</strong>
                      <em>{entry.title}</em>
                      <span className="hero-skill">🔥 绝技 {entry.buffName}</span>
                      <span className="hero-quirk">😵 {entry.debuffName}</span>
                    </span>
                  </>
                )}
              </button>
            );
          })}
        </div>
        <div className="hero-dots" role="tablist" aria-label="侠客名册">
          {HEROES.map((entry, index) => (
            <button
              key={entry.id}
              type="button"
              className={"hero-dot" + (cardIndex === index ? " on" : "")}
              aria-label={entry.hidden && !unlocked ? "未解锁侠客" : entry.name}
              onClick={() => scrollToCard(index)}
            />
          ))}
        </div>
      </div>

      <div className="title-actions">
        <button type="button" className="setup-open" onClick={() => setSetupOpen(true)}>
          {setupSummary}
        </button>
        <button type="button" className="start-game" onClick={startMatchNow}>
          开始游戏
        </button>
      </div>

      <ScrollSheet title="对局设置" open={setupOpen} onClose={() => setSetupOpen(false)}>
        <div className="count-row">
          {[1, 2, 3, 4].map((count) => (
            <button
              key={count}
              type="button"
              className={"player-chip" + (playerCount === count ? " on" : "")}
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
        <div className="mode-row">
          <SheetButton kind={mode === "bankruptcy" ? "lacquer" : "parchment"} onClick={() => setMode("bankruptcy")}>
            目标一万五千两
          </SheetButton>
          <SheetButton kind={mode === "quick" ? "lacquer" : "parchment"} onClick={() => setMode("quick")}>
            三十回合速战
          </SheetButton>
        </div>
      </ScrollSheet>
    </div>
  );
}
