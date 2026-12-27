import type { Expression, HeroId } from "../engine/types.ts";

const SKIN = "#F6D7B0";
const INK = "#2B1E17";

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

// Parametric chibi bust with four live expressions
export function Portrait({ heroId, expression, size = 72 }: { heroId: HeroId; expression: Expression; size?: number }) {
  const eyeY = expression === "dizzy" ? 30 : 28;
  const mouth =
    expression === "happy" ? "M28 40 Q36 48 44 40" : expression === "shocked" ? "M33 42 Q36 48 39 42" : expression === "dizzy" ? "M30 43 Q36 40 42 43" : "M31 42 Q36 45 41 42";
  return (
    <svg width={size} height={size} viewBox="0 0 72 72" aria-hidden="true">
      <circle cx="36" cy="38" r="30" fill="#F7EED8" stroke={INK} strokeWidth="2" />
      <ellipse cx="36" cy="58" rx="18" ry="12" fill={ROBE[heroId]} stroke={INK} strokeWidth="2" />
      <circle cx="36" cy="32" r="16" fill={SKIN} stroke={INK} strokeWidth="2" />
      <path d={hairPath(heroId)} fill={HAIR[heroId]} stroke={INK} strokeWidth="1.5" />
      {heroId === "yangguo" ? <path d="M50 40 L62 34" stroke={INK} strokeWidth="3" /> : null}
      {heroId === "dongfang" ? <path d="M22 18 Q36 8 50 18" fill="none" stroke="#F2B830" strokeWidth="2" /> : null}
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
      {expression === "happy" ? <circle cx="26" cy="36" r="2" fill="#D94436" opacity="0.45" /> : null}
      {expression === "happy" ? <circle cx="46" cy="36" r="2" fill="#D94436" opacity="0.45" /> : null}
    </svg>
  );
}

// Hair silhouette per hero
function hairPath(heroId: HeroId): string {
  if (heroId === "huangrong") return "M20 30 Q22 12 36 12 Q52 12 54 32 Q48 20 36 20 Q24 20 20 30 Z";
  if (heroId === "dongfang") return "M18 34 Q20 10 36 10 Q54 12 54 34 L50 22 Q36 16 22 24 Z";
  if (heroId === "weixiaobao") return "M22 28 Q24 14 36 14 Q50 14 52 28 Q44 18 36 18 Q28 18 22 28 Z";
  if (heroId === "zhangwuji") return "M20 32 Q22 14 36 13 Q50 14 52 32 Q46 20 36 19 Q26 20 20 32 Z";
  return "M21 30 Q23 13 36 13 Q49 13 51 30 Q45 18 36 18 Q27 18 21 30 Z";
}

// Tiny item glyph
export function ItemGlyph({ id }: { id: string }) {
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
      <rect x="2" y="2" width="24" height="24" rx="4" fill="#F7EED8" stroke={INK} strokeWidth="2" />
      <text x="14" y="18" textAnchor="middle" fontSize="11" fill="#D94436">
        {id.slice(0, 1).toUpperCase()}
      </text>
    </svg>
  );
}
