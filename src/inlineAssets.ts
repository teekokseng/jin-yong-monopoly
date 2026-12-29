import type { ItemId } from "./engine/types.ts";
import cloneSplit from "./assets/ui/items/clone_split.webp?inline";
import controlDice from "./assets/ui/items/control_dice.webp?inline";
import demonEdict from "./assets/ui/items/demon_edict.webp?inline";
import equalizeCash from "./assets/ui/items/equalize_cash.webp?inline";
import fingerSnipe from "./assets/ui/items/finger_snipe.webp?inline";
import flyCloud from "./assets/ui/items/fly_cloud.webp?inline";
import reverseRent from "./assets/ui/items/reverse_rent.webp?inline";
import roadblock from "./assets/ui/items/roadblock.webp?inline";
import sleepSpell from "./assets/ui/items/sleep_spell.webp?inline";
import swapPos from "./assets/ui/items/swap_pos.webp?inline";
import teleport from "./assets/ui/items/teleport.webp?inline";
import timeBomb from "./assets/ui/items/time_bomb.webp?inline";
import dice1 from "./assets/ui/signifiers/dice-1.webp?inline";
import dice2 from "./assets/ui/signifiers/dice-2.webp?inline";
import dice3 from "./assets/ui/signifiers/dice-3.webp?inline";
import dice4 from "./assets/ui/signifiers/dice-4.webp?inline";
import dice5 from "./assets/ui/signifiers/dice-5.webp?inline";
import dice6 from "./assets/ui/signifiers/dice-6.webp?inline";
import forkDown from "./assets/ui/signifiers/fork-arrow-down.webp?inline";
import forkLeft from "./assets/ui/signifiers/fork-arrow-left.webp?inline";
import forkRight from "./assets/ui/signifiers/fork-arrow-right.webp?inline";
import forkUp from "./assets/ui/signifiers/fork-arrow-up.webp?inline";
import flagP1 from "./assets/ui/signifiers/owner-flag-p1.webp?inline";
import flagP2 from "./assets/ui/signifiers/owner-flag-p2.webp?inline";
import flagP3 from "./assets/ui/signifiers/owner-flag-p3.webp?inline";
import flagP4 from "./assets/ui/signifiers/owner-flag-p4.webp?inline";

const ITEM_ICON: Record<ItemId, string> = {
  teleport,
  fly_cloud: flyCloud,
  clone_split: cloneSplit,
  reverse_rent: reverseRent,
  roadblock,
  time_bomb: timeBomb,
  finger_snipe: fingerSnipe,
  sleep_spell: sleepSpell,
  control_dice: controlDice,
  equalize_cash: equalizeCash,
  swap_pos: swapPos,
  demon_edict: demonEdict,
  shrink_bone: teleport,
};

const DICE_FACE: Record<number, string> = {
  1: dice1,
  2: dice2,
  3: dice3,
  4: dice4,
  5: dice5,
  6: dice6,
};

const FORK_ARROW: Record<string, string> = {
  up: forkUp,
  down: forkDown,
  left: forkLeft,
  right: forkRight,
};

const OWNER_FLAG = [flagP1, flagP2, flagP3, flagP4];

// Inlined shop and bag icon, painted with zero network requests
export function inlineItemUrl(itemId: ItemId): string {
  return ITEM_ICON[itemId];
}

// Inlined dice face for the roll callout
export function inlineDiceUrl(face: number): string {
  return DICE_FACE[face] ?? dice1;
}

// Inlined fork arrow for a road heading
export function inlineForkUrl(dir: string): string {
  return FORK_ARROW[dir] ?? forkRight;
}

// Inlined owner roof flag for seats 0..3
export function inlineOwnerFlagUrl(owner: number): string {
  const seat = Math.max(0, Math.min(3, owner));
  return OWNER_FLAG[seat] ?? flagP1;
}

// Every inlined icon that the canvas and shop need on frame 1
export function inlineAssetUrls(): string[] {
  return [
    ...Object.values(ITEM_ICON),
    ...Object.values(DICE_FACE),
    ...Object.values(FORK_ARROW),
    ...OWNER_FLAG,
  ];
}
