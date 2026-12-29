const TIERS = ["deed", "hut", "house", "restaurant", "manor"] as const;
const WIDTHS = [48, 58, 70, 84, 100];
const ANCHOR_Y = [0.984, 0.988, 0.99, 0.991, 0.992];

// Clamp an engine land level onto the deed-to-manor art ladder
export function visualBuildingLevel(level: number): number {
  if (level <= 0) return 0;
  if (level >= 4) return 4;
  return level;
}

// Manifest style key for seats 0..3
export function buildingStyleKey(owner: number): string {
  return "p" + (Math.max(0, Math.min(3, owner)) + 1);
}

// Pre-coloured property sprite for an unowned deed or an owned tier
export function playerBuildingUrl(owner: number | null, level: number): string {
  if (owner === null || level <= 0) return "/assets/props/deed-neutral.webp";
  const tier = TIERS[visualBuildingLevel(level)] ?? "hut";
  return "/assets/props/" + tier + "-" + buildingStyleKey(owner) + ".webp";
}

// Map-pixel width of a lot sprite at 1.4× the tier's painted size
export function buildingDrawWidth(level: number): number {
  return 1.4 * (WIDTHS[visualBuildingLevel(level)] ?? 48);
}

// Bottom-centre anchor of a lot sprite
export function buildingAnchorY(level: number): number {
  return ANCHOR_Y[visualBuildingLevel(level)] ?? 0.99;
}

// Every propertyArt file the board loads after the first interactive frame
export function propertyArtUrls(): string[] {
  const urls = ["/assets/props/deed-neutral.webp"];
  for (let owner = 0; owner < 4; owner++) {
    for (let level = 0; level <= 4; level++) urls.push(playerBuildingUrl(owner, Math.max(1, level)));
    urls.push("/assets/props/deed-" + buildingStyleKey(owner) + ".webp");
  }
  urls.push(
    "/assets/props/fx-build-dust.webp",
    "/assets/props/fx-upgrade-burst.webp",
    "/assets/props/fx-flag-wave.webp",
    "/assets/props/fx-deed-stamp.webp",
    "/assets/props/fx-coin-fly.webp",
    "/assets/props/tile-plate.webp",
    "/assets/props/tile-plate-active.webp",
    "/assets/props/step-trail.webp",
    "/assets/props/landing-marker.webp",
    "/assets/props/token-ring.webp",
  );
  return [...new Set(urls)];
}

// Short name used by the upgrade sheet for the offered level
export function buildingLevelName(level: number): string {
  const names = ["地契", "茅屋", "瓦房", "酒楼", "宝塔庄园"];
  return names[visualBuildingLevel(level)] ?? "地契";
}
