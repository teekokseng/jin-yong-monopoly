import { useState } from "react";
import type { Expression, HeroId, ItemId, PlayerState } from "../engine/types.ts";
import { imageFailed, itemUrl, markImageFailed, portraitUrl, standeeUrl } from "../renderer/assetLoader.ts";

const SKIN = "#F6D7B0";
const INK = "#2B1E17";

export type DebuffMark = "sweat" | "chicken" | "petals" | "wine" | "hoop" | "stars" | null;

const HAIR: Record<HeroId, string> = {
  guojing: "#3A2A22",
  huangrong: "#5A2A28",
  yangguo: "#1E1A18",
  linghuchong: "#2C241C",
  weixiaobao: "#241C18",
  zhangwuji: "#2A2420",
  dongfang: "#6B1E2A",
};

const ROBE: Record<HeroId, string> = {
  guojing: "#3FA37A",
  huangrong: "#D94436",
  yangguo: "#3B7DD8",
  linghuchong: "#C9842A",
  weixiaobao: "#8C47B8",
  zhangwuji: "#F7EED8",
  dongfang: "#D94436",
};

// Illustrated portrait with comic expression overlays, SVG only if the WebP fails
export function Portrait({
  heroId,
  expression,
  size = 72,
  mark = null,
}: {
  heroId: HeroId;
  expression: Expression;
  size?: number;
  mark?: DebuffMark;
}) {
  const url = portraitUrl(heroId);
  const [failed, setFailed] = useState(() => imageFailed(url));
  return (
    <span className={"portrait-frame expr-" + expression} style={{ width: size, height: size }}>
      {failed ? (
        <FallbackPortrait heroId={heroId} expression={expression} size={size} />
      ) : (
        <img
          src={url}
          alt=""
          width={size}
          height={size}
          onError={() => {
            markImageFailed(url);
            setFailed(true);
          }}
        />
      )}
      <ExpressionOverlay expression={expression} mark={mark} />
    </span>
  );
}

// Full-body standee for title cards and cut-ins
export function StandeeArt({ heroId, className }: { heroId: HeroId; className?: string }) {
  const url = standeeUrl(heroId);
  const [failed, setFailed] = useState(() => imageFailed(url));
  if (failed) return <FallbackPortrait heroId={heroId} expression="idle" size={120} />;
  return (
    <img
      className={className}
      src={url}
      alt=""
      onError={() => {
        markImageFailed(url);
        setFailed(true);
      }}
    />
  );
}

// Pick a comic mark from the live player state
export function markForPlayer(player: PlayerState): DebuffMark {
  if (player.heroId === "huangrong" && player.turnsTaken % 5 === 0) return "chicken";
  if (player.heroId === "yangguo" && player.turnsTaken % 4 === 0) return "petals";
  if (player.heroId === "linghuchong" && player.expression === "dizzy") return "wine";
  if (player.heroId === "dongfang" && player.turnsTaken > 0 && player.turnsTaken % 6 === 0) return "hoop";
  if (player.expression === "dizzy") return "stars";
  if (player.expression === "shocked") return "sweat";
  return null;
}

// Comic overlays for happy, shocked, and dizzy
function ExpressionOverlay({ expression, mark }: { expression: Expression; mark: DebuffMark }) {
  const kind = mark ?? (expression === "shocked" ? "sweat" : expression === "dizzy" ? "stars" : expression === "happy" ? "spark" : null);
  if (!kind) return null;
  return (
    <span className={"comic-mark mark-" + kind} aria-hidden="true">
      <ComicIcon kind={kind} />
    </span>
  );
}

// Tiny 2D comic glyph for a reaction overlay
function ComicIcon({ kind }: { kind: Exclude<DebuffMark, null> | "spark" }) {
  if (kind === "sweat") {
    return (
      <svg viewBox="0 0 32 32">
        <path d="M16 4 C10 14 8 18 8 22 a8 8 0 0 0 16 0 C24 18 22 14 16 4Z" fill="#7EC8F0" stroke="#2B1E17" strokeWidth="2" />
        <text x="22" y="12" fontSize="12" fontWeight="700" fill="#D94436">?</text>
      </svg>
    );
  }
  if (kind === "chicken") {
    return (
      <svg viewBox="0 0 32 32">
        <ellipse cx="16" cy="18" rx="10" ry="8" fill="#C9842A" stroke="#2B1E17" strokeWidth="2" />
        <circle cx="22" cy="12" r="5" fill="#E8B15A" stroke="#2B1E17" strokeWidth="2" />
        <path d="M26 12 l4 -2" stroke="#D94436" strokeWidth="2" />
      </svg>
    );
  }
  if (kind === "petals") {
    return (
      <svg viewBox="0 0 32 32">
        <circle cx="16" cy="16" r="4" fill="#F2B830" stroke="#2B1E17" strokeWidth="1.5" />
        <ellipse cx="16" cy="8" rx="4" ry="6" fill="#E38BB5" stroke="#2B1E17" strokeWidth="1.5" />
        <ellipse cx="16" cy="24" rx="4" ry="6" fill="#E38BB5" stroke="#2B1E17" strokeWidth="1.5" />
        <ellipse cx="8" cy="16" rx="6" ry="4" fill="#D94436" stroke="#2B1E17" strokeWidth="1.5" />
        <ellipse cx="24" cy="16" rx="6" ry="4" fill="#D94436" stroke="#2B1E17" strokeWidth="1.5" />
      </svg>
    );
  }
  if (kind === "wine") {
    return (
      <svg viewBox="0 0 32 32">
        <circle cx="10" cy="20" r="5" fill="#F4A0B5" stroke="#2B1E17" strokeWidth="1.5" />
        <circle cx="20" cy="14" r="6" fill="#F7C1CF" stroke="#2B1E17" strokeWidth="1.5" />
        <circle cx="24" cy="23" r="3.5" fill="#F4A0B5" stroke="#2B1E17" strokeWidth="1.5" />
      </svg>
    );
  }
  if (kind === "hoop") {
    return (
      <svg viewBox="0 0 32 32">
        <circle cx="16" cy="16" r="10" fill="none" stroke="#2B1E17" strokeWidth="2.5" />
        <circle cx="16" cy="16" r="7" fill="#F7EED8" stroke="#D94436" strokeWidth="1.5" />
        <path d="M12 16 h8 M16 12 v8" stroke="#8C47B8" strokeWidth="1.5" />
      </svg>
    );
  }
  if (kind === "stars") {
    return (
      <svg viewBox="0 0 32 32" className="spin-stars">
        <path d="M8 8 l2 4 4 1-4 1-2 4-2-4-4-1 4-1z" fill="#F2B830" stroke="#2B1E17" strokeWidth="1" />
        <path d="M22 16 l2 4 4 1-4 1-2 4-2-4-4-1 4-1z" fill="#F2B830" stroke="#2B1E17" strokeWidth="1" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 32 32">
      <path d="M16 4 l3 8 8 1-6 5 2 8-7-4-7 4 2-8-6-5 8-1z" fill="#F2B830" stroke="#2B1E17" strokeWidth="1.5" />
    </svg>
  );
}

// Clean SVG fallback used only when a portrait WebP fails to load
function FallbackPortrait({ heroId, expression, size }: { heroId: HeroId; expression: Expression; size: number }) {
  const eyeY = expression === "dizzy" ? 30 : 28;
  const mouth =
    expression === "happy" ? "M28 40 Q36 48 44 40" : expression === "shocked" ? "M33 42 Q36 48 39 42" : expression === "dizzy" ? "M30 43 Q36 40 42 43" : "M31 42 Q36 45 41 42";
  return (
    <svg width={size} height={size} viewBox="0 0 72 72" aria-hidden="true">
      <circle cx="36" cy="38" r="30" fill="#F7EED8" stroke={INK} strokeWidth="2" />
      <ellipse cx="36" cy="58" rx="18" ry="12" fill={ROBE[heroId]} stroke={INK} strokeWidth="2" />
      <circle cx="36" cy="32" r="16" fill={SKIN} stroke={INK} strokeWidth="2" />
      <path d={hairPath(heroId)} fill={HAIR[heroId]} stroke={INK} strokeWidth="1.5" />
      {expression === "dizzy" ? (
        <>
          <path d="M26 28 l6 6 M32 28 l-6 6" stroke={INK} strokeWidth="2" />
          <path d="M40 28 l6 6 M46 28 l-6 6" stroke={INK} strokeWidth="2" />
        </>
      ) : (
        <>
          <circle cx="30" cy={eyeY} r={expression === "shocked" ? 3.2 : 2.3} fill={INK} />
          <circle cx="42" cy={eyeY} r={expression === "shocked" ? 3.2 : 2.3} fill={INK} />
        </>
      )}
      <path d={mouth} fill="none" stroke={INK} strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

// Hair silhouette for the SVG fallback
function hairPath(heroId: HeroId): string {
  if (heroId === "huangrong") return "M20 30 Q22 12 36 12 Q52 12 54 32 Q48 20 36 20 Q24 20 20 30 Z";
  if (heroId === "dongfang") return "M18 34 Q20 10 36 10 Q54 12 54 34 L50 22 Q36 16 22 24 Z";
  if (heroId === "weixiaobao") return "M22 28 Q24 14 36 14 Q50 14 52 28 Q44 18 36 18 Q28 18 22 28 Z";
  if (heroId === "zhangwuji") return "M20 32 Q22 14 36 13 Q50 14 52 32 Q46 20 36 19 Q26 20 20 32 Z";
  return "M21 30 Q23 13 36 13 Q49 13 51 30 Q45 18 36 18 Q27 18 21 30 Z";
}

// Illustrated 秘籍 icon from the named kit, then the numbered UI sheet
export function ItemGlyph({ id }: { id: string }) {
  const itemId = id as ItemId;
  const primary = itemUrl(itemId);
  return (
    <img
      className="item-glyph"
      src={primary}
      alt=""
      width={48}
      height={48}
      onError={(event) => {
        const img = event.currentTarget;
        const fallback = "/assets/items/" + itemId + ".webp";
        if (!img.src.endsWith(fallback)) img.src = fallback;
      }}
    />
  );
}
