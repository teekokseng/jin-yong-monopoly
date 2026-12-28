import type { HeroId, ItemId } from "../engine/types.ts";

const HERO_IDS: HeroId[] = ["guojing", "huangrong", "yangguo", "linghuchong", "weixiaobao", "zhangwuji", "dongfang"];
const ITEM_IDS: ItemId[] = [
  "teleport",
  "fly_cloud",
  "clone_split",
  "reverse_rent",
  "roadblock",
  "time_bomb",
  "finger_snipe",
  "sleep_spell",
  "control_dice",
  "equalize_cash",
  "swap_pos",
  "demon_edict",
];

const NUMBERED_ITEM: Record<ItemId, string> = {
  control_dice: "item-01",
  fly_cloud: "item-02",
  clone_split: "item-03",
  teleport: "item-04",
  reverse_rent: "item-05",
  time_bomb: "item-06",
  roadblock: "item-07",
  swap_pos: "item-08",
  sleep_spell: "item-09",
  finger_snipe: "item-10",
  equalize_cash: "item-11",
  demon_edict: "item-12",
};

const UI_FILES = [
  "title-bg.webp",
  "title-plaque.webp",
  "hero-medallion-frame.webp",
  "hero-plinth.webp",
  "start-seal-btn.webp",
  "ribbon-jade.webp",
  "stamp-weakness.webp",
  "hud-plaque.webp",
  "hud-plaque-active.webp",
  "top-ribbon.webp",
  "dice-cup.webp",
  "deed-scroll.webp",
  "wax-seal-stamp.webp",
  "shop-counter.webp",
  "chest-closed.webp",
  "chest-open.webp",
  "minigame-stage.webp",
  "fork-arrow.webp",
  "badges/ingot.webp",
  "badges/safe.webp",
  "badges/deed.webp",
  "badges/bomb.webp",
  "badges/tiyunzong.webp",
  "badges/douzhuan.webp",
  "badges/sleep.webp",
  "badges/clone.webp",
];

const BOARD_FILES = [
  "town-map-v2.webp",
  "world-map-v2.webp",
  "tile-marker-property.webp",
  "tile-marker-shop.webp",
  "tile-marker-bank.webp",
  "tile-marker-shrine.webp",
  "tile-marker-trap.webp",
  "tile-marker-minigame.webp",
  "tile-marker-fork.webp",
  "tile-marker-heaven.webp",
  "fork-arrow.webp",
  "fork-arrow-glow.webp",
  "fork-arrow-active.webp",
  "pickup-scroll.webp",
  "pickup-silver-pouch.webp",
  "pickup-roadblock.webp",
  "pickup-bomb.webp",
  "building-lv0-plot.webp",
  "building-lv1-inn.webp",
  "building-lv2-dojo.webp",
  "building-lv3-bank.webp",
  "building-lv4-hq.webp",
  "building-lv5-statue.webp",
  "landmark-bank.webp",
  "landmark-evil-cave.webp",
  "landmark-heaven-gate.webp",
  "landmark-heaven-pavilion.webp",
  "landmark-minigame.webp",
  "landmark-shop.webp",
  "landmark-shrine.webp",
  "landmark-start-gate.webp",
  "landmark-trap.webp",
];

const ANIM_FILES = [
  "dust-impact-strip.webp",
  "yuanbao-spin-strip.webp",
  "status-overlays-sheet.webp",
  "chest-choreography-strip.webp",
  "skill-slash-fx-strip.webp",
  "idle-props-sheet.webp",
];

const images = new Map<string, HTMLImageElement>();
const failed = new Set<string>();
let preloadPromise: Promise<void> | null = null;

// Fallback plot pads copied from board-manifest.json until the live file loads
const PLOT_ANCHOR_FALLBACK: Record<string, { x: number; y: number }> = {
  M1: { x: 28.0, y: 76.67 },
  M2: { x: 42.0, y: 78.22 },
  M4: { x: 70.0, y: 76.22 },
  M5: { x: 80.01, y: 71.03 },
  M7: { x: 90.31, y: 41.57 },
  M8: { x: 89.45, y: 25.87 },
  M10: { x: 66.0, y: 8.67 },
  M12: { x: 38.0, y: 10.67 },
  M13: { x: 23.72, y: 12.24 },
  M15: { x: 7.62, y: 44.0 },
  M17: { x: 32.81, y: 53.37 },
  M19: { x: 68.0, y: 42.67 },
  M23: { x: 17.54, y: 63.71 },
  M24: { x: 56.99, y: 61.03 },
};

const plotAnchors = new Map<string, { x: number; y: number }>(Object.entries(PLOT_ANCHOR_FALLBACK));
const landmarkNodes = new Set<string>(["M0", "M3", "M6", "M9", "M11", "M14", "M16", "M18", "M20", "M21", "M22", "M25"]);

// Public URL for a hero full-body standee
export function standeeUrl(heroId: HeroId): string {
  return "/assets/heroes/" + heroId + ".webp";
}

// Public URL for a hero upper-body portrait
export function portraitUrl(heroId: HeroId): string {
  return "/assets/heroes/" + heroId + "-portrait.webp";
}

// Public URL for a building tier sprite
export function buildingUrl(level: number): string {
  if (level <= 1) return "/assets/buildings/lv1_inn.webp";
  if (level === 2) return "/assets/buildings/lv2_dojo.webp";
  if (level === 3) return "/assets/buildings/lv3_bank.webp";
  if (level === 4) return "/assets/buildings/lv4_hq.webp";
  return "/assets/buildings/lv5_statue.webp";
}

// Board building sprite including the empty plot
export function boardBuildingUrl(level: number): string {
  if (level <= 0) return "/assets/board/building-lv0-plot.webp";
  if (level === 1) return "/assets/board/building-lv1-inn.webp";
  if (level === 2) return "/assets/board/building-lv2-dojo.webp";
  if (level === 3) return "/assets/board/building-lv3-bank.webp";
  if (level === 4) return "/assets/board/building-lv4-hq.webp";
  return "/assets/board/building-lv5-statue.webp";
}

// Painted town map aligned to the 36-node graph
export function worldMapUrl(): string {
  return "/assets/maps/xiangyang-map-v3-concept.webp";
}

// Roaming 扫地僧 sprite
export function saodisengUrl(): string {
  return "/assets/npcs/saodiseng.webp";
}

const SHEET_HEROES: HeroId[] = ["guojing", "huangrong", "yangguo", "linghuchong"];

// True when this hero has a 4-direction walk and reaction sheet
export function hasHeroSheet(heroId: HeroId): boolean {
  return SHEET_HEROES.includes(heroId);
}

// 4-direction walk and reaction spritesheet for a board hero
export function heroSheetUrl(heroId: HeroId): string {
  return "/assets/heroes/" + heroId + "-spritesheet-4dir.webp";
}

// 郭靖 4-direction walk and reaction spritesheet
export function guojingSheetUrl(): string {
  return heroSheetUrl("guojing");
}

// Canonical named 秘籍 icon from the UI kit
export function itemUrl(itemId: ItemId): string {
  return "/assets/ui/items/" + itemId + ".webp";
}

// Numbered UI-kit icon fallback
export function numberedItemUrl(itemId: ItemId): string {
  return "/assets/ui/items/" + NUMBERED_ITEM[itemId] + ".webp";
}

// Named UI-kit icon fallback
export function uiItemUrl(itemId: ItemId): string {
  return "/assets/ui/items/" + itemId + ".webp";
}

export function titleBgUrl(): string {
  return "/assets/ui/title-bg.webp";
}
export function titlePlaqueUrl(): string {
  return "/assets/ui/title-plaque.webp";
}
export function medallionFrameUrl(): string {
  return "/assets/ui/hero-medallion-frame.webp";
}
export function heroPlinthUrl(): string {
  return "/assets/ui/hero-plinth.webp";
}
export function startSealUrl(): string {
  return "/assets/ui/start-seal-btn.webp";
}
export function jadeRibbonUrl(): string {
  return "/assets/ui/ribbon-jade.webp";
}
export function weaknessStampUrl(): string {
  return "/assets/ui/stamp-weakness.webp";
}
export function hudPlaqueUrl(active: boolean): string {
  return active ? "/assets/ui/hud-plaque-active.webp" : "/assets/ui/hud-plaque.webp";
}
export function topRibbonUrl(): string {
  return "/assets/ui/top-ribbon.webp";
}
export function diceCupUrl(): string {
  return "/assets/ui/dice-cup.webp";
}
export function deedScrollUrl(): string {
  return "/assets/ui/deed-scroll.webp";
}
export function waxSealUrl(): string {
  return "/assets/ui/wax-seal-stamp.webp";
}
export function shopCounterUrl(): string {
  return "/assets/ui/shop-counter.webp";
}
export function chestClosedUrl(): string {
  return "/assets/ui/chest-closed.webp";
}
export function chestOpenUrl(): string {
  return "/assets/ui/chest-open.webp";
}
export function miniStageUrl(): string {
  return "/assets/ui/minigame-stage.webp";
}
export function badgeUrl(name: "ingot" | "safe" | "deed" | "bomb" | "tiyunzong" | "douzhuan" | "sleep" | "clone"): string {
  return "/assets/ui/badges/" + name + ".webp";
}
export function tileMarkerUrl(kind: string): string {
  return "/assets/board/tile-marker-" + kind + ".webp";
}
export function forkArrowUrl(active: boolean): string {
  return active ? "/assets/board/fork-arrow-active.webp" : "/assets/board/fork-arrow-glow.webp";
}
export function dustStripUrl(): string {
  return "/assets/animations/dust-impact-strip.webp";
}
export function yuanbaoStripUrl(): string {
  return "/assets/animations/yuanbao-spin-strip.webp";
}

// Load one image and remember success or failure
function loadOne(url: string): Promise<void> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      images.set(url, img);
      resolve();
    };
    img.onerror = () => {
      failed.add(url);
      resolve();
    };
    img.src = url;
  });
}

// Read exact plotAnchor and landmark nodes from the painted board manifest
async function loadBoardManifest(): Promise<void> {
  try {
    const response = await fetch("/assets/board/board-manifest.json");
    if (!response.ok) return;
    const data = (await response.json()) as {
      nodes?: Array<{ id: string; plotAnchor?: { x: number; y: number }; landmarkSprite?: string }>;
    };
    for (const node of data.nodes ?? []) {
      if (node.plotAnchor) plotAnchors.set(node.id, { x: node.plotAnchor.x, y: node.plotAnchor.y });
      if (node.landmarkSprite) landmarkNodes.add(node.id);
    }
  } catch {
    // Keep the baked fallback anchors when the manifest cannot be read
  }
}

// World pixel of a property plot's bottom-center pad
export function plotAnchorWorld(nodeId: string): { x: number; y: number } | null {
  const anchor = plotAnchors.get(nodeId);
  if (!anchor) return null;
  return { x: (anchor.x / 100) * 1600, y: (anchor.y / 100) * 900 };
}

// True when the painted map already carries this node's landmark building
export function hasBakedLandmark(nodeId: string): boolean {
  return landmarkNodes.has(nodeId);
}

const ESSENTIAL_URLS = [
  worldMapUrl(),
  ...SHEET_HEROES.map((heroId) => heroSheetUrl(heroId)),
  ...[1, 2, 3, 4, 5, 6].map((face) => "/assets-webp/ui/signifiers/dice-" + face + ".webp"),
  "/assets-webp/ui/signifiers/fork-arrow-up.webp",
  "/assets-webp/ui/signifiers/fork-arrow-down.webp",
  "/assets-webp/ui/signifiers/fork-arrow-left.webp",
  "/assets-webp/ui/signifiers/fork-arrow-right.webp",
  "/assets-webp/ui/signifiers/owner-flag-p1.webp",
  "/assets-webp/ui/signifiers/owner-flag-p2.webp",
  "/assets-webp/ui/signifiers/owner-flag-p3.webp",
  "/assets-webp/ui/signifiers/owner-flag-p4.webp",
  ...ITEM_IDS.map((id) => itemUrl(id)),
];

let secondaryPromise: Promise<void> | null = null;

// Secondary art that can arrive after the board is already open
function secondaryUrls(): string[] {
  return [
    saodisengUrl(),
    ...UI_FILES.map((file) => "/assets/ui/" + file),
    ...BOARD_FILES.map((file) => "/assets/board/" + file),
    ...ANIM_FILES.map((file) => "/assets/animations/" + file),
    ...HERO_IDS.flatMap((id) => [standeeUrl(id), portraitUrl(id)]),
    "/assets/tiles/house-red-inn.webp",
    "/assets/tiles/house-blue-dojo.webp",
    "/assets/tiles/house-green-teahouse.webp",
    "/assets/tiles/house-gold-bank.webp",
    "/assets/buildings/lv1_inn.webp",
    "/assets/buildings/lv2_dojo.webp",
    "/assets/buildings/lv3_bank.webp",
    "/assets/buildings/lv4_hq.webp",
    "/assets/buildings/lv5_statue.webp",
    ...ITEM_IDS.flatMap((id) => [itemUrl(id), uiItemUrl(id), "/assets/items/" + id + ".webp"]),
  ];
}

// Preload the turn-1 map, hero sheets, dice, arrows, flags, and shop icons
export function preloadAssets(): Promise<void> {
  if (preloadPromise) return preloadPromise;
  preloadPromise = Promise.all(ESSENTIAL_URLS.map(loadOne)).then(() => undefined);
  return preloadPromise;
}

// Load shop, building, and unused-hero art after the board opens
export function preloadSecondaryAssets(): Promise<void> {
  if (secondaryPromise) return secondaryPromise;
  secondaryPromise = Promise.all([loadBoardManifest(), ...secondaryUrls().map(loadOne)]).then(() => undefined);
  return secondaryPromise;
}

// Return a decoded image, or null when it failed or is still loading
export function getImage(url: string): HTMLImageElement | null {
  if (failed.has(url)) return null;
  const img = images.get(url);
  if (!img || !img.complete || img.naturalWidth === 0) return null;
  return img;
}

export function imageFailed(url: string): boolean {
  return failed.has(url);
}

export function markImageFailed(url: string): void {
  failed.add(url);
  images.delete(url);
}

export function getStandee(heroId: HeroId): HTMLImageElement | null {
  return getImage(standeeUrl(heroId));
}

export function getPortrait(heroId: HeroId): HTMLImageElement | null {
  return getImage(portraitUrl(heroId));
}

export function getBuilding(level: number): HTMLImageElement | null {
  return getImage(boardBuildingUrl(level)) ?? getImage(buildingUrl(Math.max(1, level)));
}

// Decoded 襄阳古镇 painting, or null while it is still loading
export function getWorldMap(): HTMLImageElement | null {
  return getImage(worldMapUrl());
}

export function getSaodiseng(): HTMLImageElement | null {
  return getImage(saodisengUrl());
}

// Decoded 4-direction spritesheet, or null while it is still loading
export function getHeroSheet(heroId: HeroId): HTMLImageElement | null {
  if (!hasHeroSheet(heroId)) return null;
  return getImage(heroSheetUrl(heroId));
}

// Decoded 郭靖 spritesheet, or null while it is still loading
export function getGuojingSheet(): HTMLImageElement | null {
  return getHeroSheet("guojing");
}

export function getItemIcon(itemId: ItemId): HTMLImageElement | null {
  return getImage(itemUrl(itemId)) ?? getImage(uiItemUrl(itemId));
}
