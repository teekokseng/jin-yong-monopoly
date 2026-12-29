import { PROMPT_HERO_GAP_PX } from "./layoutMode.ts";

export interface PromptPoint {
  x: number;
  y: number;
}

export interface PromptSize {
  w: number;
  h: number;
}

export interface PromptView {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface PromptBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

// Gap in CSS px from a hero point to the nearest edge of a prompt box
export function promptGapToHero(box: PromptBox, hero: PromptPoint): number {
  const dx = hero.x < box.left ? box.left - hero.x : hero.x > box.right ? hero.x - box.right : 0;
  const dy = hero.y < box.top ? box.top - hero.y : hero.y > box.bottom ? hero.y - box.bottom : 0;
  return Math.hypot(dx, dy);
}

// Place a prompt so its nearest edge stays within 24px of the hero
export function placePromptNearHero(hero: PromptPoint, sheet: PromptSize, view: PromptView, gap = 16): PromptBox {
  const useGap = Math.min(Math.max(0, gap), PROMPT_HERO_GAP_PX);
  const width = Math.min(sheet.w, Math.max(120, view.right - view.left - 16));
  const height = Math.min(sheet.h, Math.max(80, view.bottom - view.top - 16));
  let left = hero.x - width / 2;
  left = Math.min(Math.max(left, view.left + 8), Math.max(view.left + 8, view.right - width - 8));
  const below = hero.y + useGap;
  const above = hero.y - useGap - height;
  let top = below;
  if (below + height > view.bottom - 8 && above >= view.top + 8) top = above;
  else if (below + height > view.bottom - 8) top = Math.min(Math.max(hero.y - height / 2, view.top + 8), Math.max(view.top + 8, view.bottom - height - 8));
  top = Math.min(Math.max(top, view.top + 8), Math.max(view.top + 8, view.bottom - height - 8));
  const box = { left, top, right: left + width, bottom: top + height };
  if (promptGapToHero(box, hero) > PROMPT_HERO_GAP_PX) {
    top = Math.min(Math.max(hero.y - height / 2, view.top + 8), Math.max(view.top + 8, view.bottom - height - 8));
    left = Math.min(Math.max(hero.x - width / 2, view.left + 8), Math.max(view.left + 8, view.right - width - 8));
    return { left, top, right: left + width, bottom: top + height };
  }
  return box;
}
