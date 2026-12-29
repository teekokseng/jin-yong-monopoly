import { useEffect, useState } from "react";
import { soundEngine } from "../audio/soundEngine.ts";
import { wuxiaAudio } from "../audio/wuxiaAudioV3.ts";
import { HEROES, heroById } from "../data/characters.ts";
import type { GameMode, HeroId } from "../engine/types.ts";
import { normalizeCheat } from "../engine/index.ts";
import { portraitUrl, standeeUrl, titleBgUrl, titlePlaqueUrl } from "../renderer/assetLoader.ts";
import { SheetButton } from "./ScrollSheet.tsx";

export type SeatDraft = { heroId: HeroId; isAI: boolean };

// Painted title and swipe-card hero select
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
  const roster = HEROES.filter((hero) => !hero.hidden || unlocked);
  const [focusSeat, setFocusSeat] = useState(0);
  const [mode, setMode] = useState<GameMode>("bankruptcy");
  const [cheat, setCheat] = useState("");
  const [cheatOpen, setCheatOpen] = useState(false);
  const [note, setNote] = useState(unlocked ? "东方不败已出山。" : "赢下一局，或输入葵花宝典，可请出东方不败。");
  const [seats, setSeats] = useState<SeatDraft[]>([
    { heroId: "guojing", isAI: false },
    { heroId: "huangrong", isAI: true },
    { heroId: "yangguo", isAI: true },
    { heroId: "linghuchong", isAI: true },
  ]);
  const hero = heroById(seats[focusSeat]!.heroId);

  // Start the match from the seal, Enter, or Space
  function startMatchNow() {
    soundEngine.unlock();
    wuxiaAudio.setMood("board");
    onStart(seats, mode, Date.now() % 100000);
  }

  // Assign the focused hero to the active seat when nobody else holds it
  function pickHero(heroId: HeroId) {
    setSeats((prev) => {
      if (prev.some((seat, index) => index !== focusSeat && seat.heroId === heroId)) return prev;
      return prev.map((seat, index) => (index === focusSeat ? { ...seat, heroId } : seat));
    });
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
          <button type="button" className="scroll-btn" onClick={onOpenMenu}>
            音律
          </button>
          <button type="button" className="scroll-btn" onClick={() => setCheatOpen((open) => !open)}>
            秘籍口令
          </button>
        </div>
      </div>
      {cheatOpen ? (
        <div className="cheat-scroll">
          <input value={cheat} onChange={(event) => setCheat(event.target.value)} placeholder="葵花宝典" />
          <button type="button" className="seal-btn" onClick={submitCheat}>
            念咒
          </button>
          <p>{note}</p>
        </div>
      ) : null}

      <div className="seat-strip">
        {seats.map((seat, index) => (
          <button
            key={index}
            type="button"
            className={"seat-card" + (focusSeat === index ? " on" : "")}
            onClick={() => setFocusSeat(index)}
          >
            <img src={portraitUrl(seat.heroId)} alt="" />
            <b>
              {index + 1}席 {heroById(seat.heroId).name}
            </b>
            <span
              className="seat-toggle"
              onClick={(event) => {
                event.stopPropagation();
                setSeats((prev) => prev.map((entry, i) => (i === index ? { ...entry, isAI: !entry.isAI } : entry)));
              }}
            >
              {seat.isAI ? "电脑" : "玩家"}
            </span>
          </button>
        ))}
      </div>

      <div className="hero-carousel" role="list">
        {roster.map((entry) => {
          const taken = seats.some((seat, index) => index !== focusSeat && seat.heroId === entry.id);
          const selected = seats[focusSeat]!.heroId === entry.id;
          return (
            <button
              key={entry.id}
              type="button"
              role="listitem"
              className={"hero-card" + (selected ? " on" : "") + (taken ? " taken" : "")}
              onClick={() => pickHero(entry.id)}
            >
              <img className="hero-card-art" src={standeeUrl(entry.id)} alt={entry.name} />
              <strong>{entry.name}</strong>
              <em>{entry.title}</em>
              <span>绝技 {entry.buffName}</span>
              <small>{entry.buffText}</small>
              <span>怪癖 {entry.debuffName}</span>
              <small>{entry.debuffText}</small>
            </button>
          );
        })}
      </div>

      <div className="title-choice">
        <p className="speech">{hero.banter[0]}</p>
        <div className="mode-row">
          <SheetButton kind={mode === "bankruptcy" ? "lacquer" : "parchment"} onClick={() => setMode("bankruptcy")}>
            目标一万五千两
          </SheetButton>
          <SheetButton kind={mode === "quick" ? "lacquer" : "parchment"} onClick={() => setMode("quick")}>
            三十回合速战
          </SheetButton>
        </div>
      </div>

      <button type="button" className="start-game" onClick={startMatchNow}>
        踏入江湖
      </button>
    </div>
  );
}
