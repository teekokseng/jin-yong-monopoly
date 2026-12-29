// Shop selection before a confirmed purchase. Pure data, no DOM.

import type { ItemId } from "../engine/types.ts";

export interface ShopPick {
  selected: ItemId | null;
}

// Fresh shop with no row selected
export function makeShopPick(): ShopPick {
  return { selected: null };
}

// Tapping a row selects it; a second tap on the same row keeps the selection
export function selectShopItem(pick: ShopPick, itemId: ItemId): ShopPick {
  return { selected: itemId };
}

// Confirm buys only the selected offer
export function confirmShopBuy(pick: ShopPick): ItemId | null {
  return pick.selected;
}

// Price-button copy for the selected or idle row
export function shopBuyLabel(price: number, shortfall: number, selected: boolean): string {
  if (shortfall > 0) return "差" + shortfall + "两";
  return selected ? "买下 " + price + "两" : price + "两";
}
