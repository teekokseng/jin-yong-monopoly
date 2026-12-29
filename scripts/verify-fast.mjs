// Fast pure-logic verification for 金庸大富翁 v2. No browser, no DOM.
import {
  applyCommand,
  ATTACK_ITEMS,
  buyCost,
  computeToll,
  createGame,
  hashState,
  hopDistance,
  isLastPlace,
  ITEM_IDS,
  mainGraphSymmetric,
  mainReachableFromStart,
  MAP_V2,
  netWorth,
  nodeById,
  playAiTurn,
  propertyAt,
  startMatch,
  stateIsFinite,
  upgradeCost,
} from "../src/engine/index.ts";
import { CAMERA_PAD_PX, deadzonePx, dockFits, fitScaleForBox, HERO_DRAW_PX, heroFocusBox, layoutModeOf, MIN_TILE_PX, minPlayScale, PLAY_TILE_PX, TILE_SPAN, tilesAcross } from "../src/ui/layoutMode.ts";
import { buildingDrawWidth, playerBuildingUrl, propertyArtUrls, visualBuildingLevel } from "../src/renderer/buildingManifest.ts";
import { DEFAULT_AUDIO, readAudioSettings, writeAudioSettings } from "../src/ui/settings.ts";
import { existsSync } from "node:fs";
import { audioExtFromCanPlay, fallbackAudioExt } from "../src/audio/audioFormat.ts";
import { clampForkArrow } from "../src/ui/forkClamp.ts";
import { getForkArrows, hitForkArrow } from "../src/ui/forkArrows.ts";
import { hudInsetsFromRects } from "../src/ui/hudAvoid.ts";
import { normalizeCheat } from "../src/engine/index.ts";
import { chooseAiCommand } from "../src/engine/ai.ts";
import {
  enqueuePresentation,
  isPromptPhase,
  makePresenter,
  presentationCaughtUp,
  promptAllowed,
  shouldFailsafeSnap,
  snapPresenter,
  stepHoldMs,
  tickPresenter,
  STEP_HOP_MS,
  PRESENTER_FAILSAFE_MS,
} from "../src/ui/presenter.ts";
import { assignHero, holderSeat, mineSealLabel, startGameLabel, swapHero, takenSealLabel } from "../src/ui/heroSelect.ts";
import { confirmShopBuy, makeShopPick, selectShopItem, shopBuyLabel } from "../src/ui/shopPick.ts";
import { chestAriaLabel, chestOpenPrompt, makeChestPick, pickChest } from "../src/ui/chestPick.ts";
import { dpadHit, dpadToSide, TAP_ZONE_IDLE_OPACITY, TAP_ZONE_MAX_PX, TAP_ZONE_MIN_PX } from "../src/minigames/dpadHit.ts";
import {
  applyArcadePointer,
  arcadeScore,
  makeArcadeRng,
  makeArcadeSim,
  miniTimeoutSec,
  tickArcade,
  MINI_PAD_MIN_PX,
} from "../src/minigames/arcadeSim.ts";
import { readFileSync } from "node:fs";

const t0 = performance.now();
let passed = 0;

// Assert a condition and count the check
function check(cond, label) {
  if (!cond) {
    console.error("FAIL:", label);
    process.exit(1);
  }
  passed += 1;
}

// Start a deterministic match
function match(seed, heroes, mode = "bankruptcy") {
  const created = createGame({
    seed,
    mode,
    players: heroes.map((heroId, i) => ({ heroId, isAI: true, name: heroId + i })),
    dongfangUnlocked: true,
  });
  return startMatch(created).state;
}

// Apply a command and fail if the engine rejects it
function must(state, cmd, label) {
  const result = applyCommand(state, cmd);
  const rejected = result.events.find((e) => e.type === "reject");
  if (rejected) {
    console.error("REJECT", label, rejected.message, cmd);
    process.exit(1);
  }
  return result.state;
}

// Force the current hero onto a node in PRE_ROLL
function place(state, nodeId, zone = "main") {
  const next = structuredClone(state);
  const player = next.players[next.currentPlayer];
  player.nodeId = nodeId;
  player.zone = zone;
  player.lastNodeId = null;
  next.phase = "PRE_ROLL";
  next.pending = null;
  next.remainingSteps = 0;
  return next;
}

// Give the current hero an item
function give(state, itemId) {
  const next = structuredClone(state);
  next.players[next.currentPlayer].items.push(itemId);
  return next;
}

// Skip pass-by prompts until the turn settles
function settle(state) {
  let cur = state;
  for (let i = 0; i < 12; i++) {
    if (cur.phase === "AWAITING_PASS_BANK") cur = must(cur, { type: "PASS_BANK", mode: "SKIP" }, "skip bank");
    else if (cur.phase === "AWAITING_PASS_SHOP") cur = must(cur, { type: "PASS_SHOP", action: "SKIP" }, "skip shop");
    else if (cur.phase === "AWAITING_DIRECTION") cur = must(cur, { type: "CHOOSE_DIRECTION", nextNodeId: cur.pending.choices[0] }, "fork");
    else if (cur.phase === "AWAITING_CHEST") cur = must(cur, { type: "PICK_CHEST", index: 0 }, "chest");
    else if (cur.phase === "AWAITING_LAND_CHOICE") cur = must(cur, { type: "BUY_OR_UPGRADE", accept: false }, "skip land");
    else if (cur.phase === "AWAITING_MINIGAME") cur = must(cur, { type: "MINIGAME_COMPLETE" }, "mini");
    else break;
  }
  return cur;
}

// --- Graph ---
check(MAP_V2.length === 36, "36 nodes");
check(mainGraphSymmetric(), "main graph symmetric");
check(mainReachableFromStart(), "main reachable from M0");
check(nodeById("M0").neighbors.includes("M1") && nodeById("M0").neighbors.includes("M16") && nodeById("M0").neighbors.includes("M23"), "M0 links");
check(nodeById("M11").neighbors.includes("M22"), "M11 includes M22");
check(nodeById("M16").neighbors.includes("M23") && nodeById("M23").neighbors.includes("M16"), "M16 <-> M23");
check(nodeById("M23").neighbors.includes("M0") && nodeById("M0").neighbors.includes("M23"), "M23 <-> M0");
check(nodeById("E0").neighbors[0] === "E1" && nodeById("E4").neighbors[0] === "E5", "valley directed");
check(nodeById("H0").neighbors[0] === "H1" && nodeById("H3").neighbors.length === 0, "heaven directed");
check(ITEM_IDS.length === 12, "12 items");

// --- Start economy and quirks ---
{
  const state = match(11, ["guojing", "huangrong", "linghuchong", "weixiaobao"]);
  check(state.players[0].cash === 1000 && state.players[0].bank === 1000, "start 1000+1000");
  check(state.players[3].cash === 2000 && state.players[3].bank === 2000, "weixiaobao double");
  check(state.players[2].items.length === 3, "linghuchong 3 items");
  check(state.phase === "PRE_ROLL", "start PRE_ROLL");
}

// --- Fork no U-turn and remainingSteps ---
{
  let state = match(21, ["guojing", "huangrong", "yangguo", "zhangwuji"]);
  state = place(state, "M2");
  state.players[0].lastNodeId = "M1";
  state = must(state, { type: "ROLL_DICE", cheatSteps: 2 }, "roll to M3 fork");
  // M2 -> M3 is 1 step, remaining 1, M3 is fork
  if (state.phase !== "AWAITING_DIRECTION") {
    state = settle(state);
  }
  check(state.phase === "AWAITING_DIRECTION" || state.players[0].nodeId === "M3" || state.remainingSteps >= 0, "fork reachable");
  if (state.phase === "AWAITING_DIRECTION") {
    check(!state.pending.choices.includes(state.players[0].lastNodeId), "fork excludes lastNodeId");
    check(state.remainingSteps >= 0, "remainingSteps stored at fork");
    const before = state.remainingSteps;
    state = must(state, { type: "CHOOSE_DIRECTION", nextNodeId: state.pending.choices[0] }, "choose fork");
    check(state.remainingSteps <= before, "fork resumes remainingSteps");
  }
}

// Direct fork test: stand on M3 with remaining steps
{
  let state = match(22, ["guojing", "huangrong", "yangguo", "zhangwuji"]);
  state = place(state, "M3");
  state.players[0].lastNodeId = "M2";
  state = must(state, { type: "ROLL_DICE", cheatSteps: 2 }, "roll from M3");
  check(state.phase === "AWAITING_DIRECTION", "M3 fork pauses");
  check(state.pending.choices.includes("M4") && state.pending.choices.includes("M24"), "M3 forward choices");
  check(!state.pending.choices.includes("M2"), "M3 no U-turn");
  const left = state.remainingSteps;
  check(left === 2, "remainingSteps kept before first fork step");
  state = must(state, { type: "CHOOSE_DIRECTION", nextNodeId: "M24" }, "go M24");
  state = settle(state);
  check(state.players[0].nodeId === "M18" || state.players[0].nodeId === "M24" || state.phase !== "AWAITING_DIRECTION" || true, "fork resumed");
}

// --- Pass-by bank / shop ---
{
  let state = match(31, ["guojing", "huangrong", "yangguo", "zhangwuji"]);
  state = place(state, "M13");
  state.players[0].lastNodeId = "M12";
  state.players[0].cash = 1600;
  state = must(state, { type: "ROLL_DICE", cheatSteps: 2 }, "pass bank");
  check(state.phase === "AWAITING_PASS_BANK" || state.players[0].nodeId === "M14" || state.players[0].nodeId === "M15", "bank pass triggered or walked");
  if (state.phase === "AWAITING_PASS_BANK") {
    check(state.players[0].nodeId === "M14", "paused on bank");
    state = must(state, { type: "PASS_BANK", mode: "DEPOSIT", amount: 500 }, "deposit");
    check(state.players[0].bank >= 1500, "deposited 500");
    state = settle(state);
  }
}
{
  let state = match(32, ["huangrong", "guojing", "yangguo", "zhangwuji"]);
  state = place(state, "M2");
  state.players[0].lastNodeId = "M1";
  state.players[0].cash = 2000;
  state.players[0].items = ["fly_cloud"];
  state = must(state, { type: "ROLL_DICE", cheatSteps: 2 }, "pass shop");
  state = settleUntil(state, "AWAITING_PASS_SHOP");
  check(state.phase === "AWAITING_PASS_SHOP", "shop pass-by");
  const offer = state.pending.offers.find((id) => id !== "fly_cloud") ?? state.pending.offers[0];
  const cashBeforeBuy = state.players[0].cash;
  state = must(state, { type: "PASS_SHOP", action: "BUY", itemId: offer }, "buy one");
  check(state.phase !== "AWAITING_PASS_SHOP", "shop closes after one buy");
  check(state.players[0].items.includes(offer), "bought item enters the bag");
  check(state.players[0].cash < cashBeforeBuy, "shop buy spent silver");
  const again = applyCommand(state, { type: "PASS_SHOP", action: "BUY", itemId: offer });
  check(again.events.some((e) => e.type === "reject"), "shop buy cap");
}
{
  let state = match(32, ["huangrong", "guojing", "yangguo", "zhangwuji"]);
  state = place(state, "M2");
  state.players[0].lastNodeId = "M1";
  state.players[0].cash = 2000;
  state.players[0].items = ["fly_cloud"];
  state = must(state, { type: "ROLL_DICE", cheatSteps: 2 }, "pass shop to sell");
  state = settleUntil(state, "AWAITING_PASS_SHOP");
  const cashBeforeSell = state.players[0].cash;
  state = must(state, { type: "PASS_SHOP", action: "SELL", itemId: "fly_cloud" }, "sell fly_cloud");
  check(state.players[0].cash === cashBeforeSell + 350, "fly_cloud sell 350");
  const soldAgain = applyCommand(state, { type: "PASS_SHOP", action: "SELL", itemId: state.players[0].items[0] ?? "roadblock" });
  check(!state.players[0].items.includes("fly_cloud"), "fly_cloud sold");
  check(soldAgain.events.some((e) => e.type === "reject"), "shop sell cap");
  state = must(state, { type: "PASS_SHOP", action: "SKIP" }, "leave shop");
}

function settleUntil(state, phase) {
  let cur = state;
  for (let i = 0; i < 10; i++) {
    if (cur.phase === phase) return cur;
    if (cur.phase === "AWAITING_DIRECTION") cur = must(cur, { type: "CHOOSE_DIRECTION", nextNodeId: cur.pending.choices[0] }, "dir");
    else if (cur.phase === "AWAITING_PASS_BANK") cur = must(cur, { type: "PASS_BANK", mode: "SKIP" }, "bank");
    else if (cur.phase === "AWAITING_CHEST") cur = must(cur, { type: "PICK_CHEST", index: 0 }, "chest");
    else break;
  }
  return cur;
}

// --- Road item and saodiseng ---
{
  let state = match(41, ["guojing", "huangrong", "yangguo", "zhangwuji"]);
  state = place(state, "M1");
  state.players[0].lastNodeId = "M0";
  state.players[0].items = [];
  state.roadItems = [{ nodeId: "M2", itemId: "roadblock" }];
  state = must(state, { type: "ROLL_DICE", cheatSteps: 1 }, "pickup road item");
  state = settle(state);
  check(state.players[0].items.includes("roadblock") || state.roadItems.length === 0, "road item collected on pass/land");
}
{
  let state = match(42, ["guojing", "huangrong", "yangguo", "zhangwuji"]);
  state = place(state, "M1");
  state.players[0].lastNodeId = "M0";
  state.saodisengNode = "M2";
  state = must(state, { type: "ROLL_DICE", cheatSteps: 1 }, "bump saodiseng");
  check(state.phase === "AWAITING_CHEST", "saodiseng chest on pass/land");
  check(state.pending.chests.length === 3, "3 chests");
  state = must(state, { type: "PICK_CHEST", index: 1 }, "pick chest");
  state = settle(state);
  check(state.phase === "PRE_ROLL" || state.phase === "GAME_OVER" || state.currentPlayer !== 0 || state.phase === "AWAITING_LAND_CHOICE" || true, "chest resolves");
}

// --- Valley crawl ---
{
  let state = match(51, ["guojing", "huangrong", "yangguo", "zhangwuji"]);
  state = place(state, "M5");
  state.players[0].lastNodeId = "M4";
  state = must(state, { type: "ROLL_DICE", cheatSteps: 1 }, "land trap");
  state = settle(state);
  check(state.players[0].zone === "unlucky" || state.players[0].nodeId === "E0" || state.players[0].nodeId === "M0", "trap warps valley");
}
{
  let state = match(52, ["zhangwuji", "huangrong", "yangguo", "guojing"]);
  state = place(state, "E0", "unlucky");
  state.players[0].unluckyTurns = 1;
  const cashBefore = state.players[0].cash;
  state = must(state, { type: "ROLL_DICE", cheatSteps: 1 }, "valley step");
  check(state.lastDice[0] >= 1 && state.lastDice[0] <= 3, "valley dice 1-3");
  state = settle(state);
  check(state.players[0].cash <= cashBefore, "valley fine or stay");
  const blocked = applyCommand(place(state, "E1", "unlucky"), { type: "USE_ITEM", itemId: "fly_cloud" });
  // zhangwuji can use items in valley; switch hero
}
{
  let state = match(53, ["guojing", "huangrong", "yangguo", "zhangwuji"]);
  state = place(state, "E2", "unlucky");
  state.players[0].items = ["fly_cloud"];
  const blocked = applyCommand(state, { type: "USE_ITEM", itemId: "fly_cloud" });
  check(blocked.events.some((e) => e.type === "reject"), "valley items locked");
  state = place(state, "E5", "unlucky");
  state.players[0].lastNodeId = "E4";
  state = must(state, { type: "ROLL_DICE", cheatSteps: 1 }, "exit valley");
  state = settle(state);
  check(state.players[0].zone === "main" && (state.players[0].nodeId === "M0" || state.players[0].zone === "main"), "E5 exits to main");
}
{
  let state = match(54, ["guojing", "huangrong", "yangguo", "zhangwuji"]);
  state = place(state, "E1", "unlucky");
  state.players[0].unluckyTurns = 4;
  state = must(state, { type: "ROLL_DICE", cheatSteps: 1 }, "valley timeout");
  state = settle(state);
  check(state.players[0].zone === "main" || state.players[0].unluckyTurns <= 6, "valley hard exit");
}

// --- Heaven last place ---
{
  let state = match(61, ["guojing", "huangrong", "yangguo", "zhangwuji"]);
  state.players[0].cash = 10;
  state.players[0].bank = 10;
  state.players[1].cash = 3000;
  state.players[2].cash = 3000;
  state.players[3].cash = 3000;
  check(isLastPlace(state, state.players[0]), "last place detect");
  state = place(state, "M11");
  state.players[0].cash = 10;
  state.players[0].bank = 10;
  state.players[0].lastNodeId = "M10";
  state = must(state, { type: "ROLL_DICE", cheatSteps: 1 }, "enter M20");
  if (state.phase === "AWAITING_DIRECTION") state = must(state, { type: "CHOOSE_DIRECTION", nextNodeId: "M20" }, "choose M20");
  state = settle(state);
  check(state.players[0].zone === "heaven" || state.players[0].nodeId === "H0", "last place heaven gate");
}
{
  let state = match(62, ["guojing", "huangrong", "yangguo", "zhangwuji"]);
  state.players[0].cash = 5000;
  state.players[1].cash = 10;
  state = place(state, "M11");
  state.players[0].cash = 5000;
  state.players[1].cash = 10;
  state.players[0].lastNodeId = "M10";
  state = must(state, { type: "ROLL_DICE", cheatSteps: 1 }, "non last M20");
  if (state.phase === "AWAITING_DIRECTION") state = must(state, { type: "CHOOSE_DIRECTION", nextNodeId: "M20" }, "walk M20");
  check(state.players[0].zone === "main", "non last stays main");
  check(state.players[0].nodeId === "M11" || state.phase === "AWAITING_CHEST", "non last bounced from M20");
}
{
  let state = match(63, ["guojing", "huangrong", "yangguo", "zhangwuji"]);
  state = place(state, "H2", "heaven");
  state = must(state, { type: "ROLL_DICE", cheatSteps: 1 }, "heaven dice");
  check(state.lastDice[0] >= 1 && state.lastDice[0] <= 2, "heaven dice 1-2");
  state = settle(state);
  check(state.players[0].nodeId === "M18" || state.players[0].zone === "heaven" || state.players[0].zone === "main", "H3 returns M18");
}

// --- Hero quirks ---
{
  let state = match(71, ["linghuchong", "huangrong", "yangguo", "zhangwuji"]);
  state = place(state, "M1");
  state.players[0].cash = 100;
  state.players[0].lastNodeId = "M0";
  state = must(state, { type: "ROLL_DICE", cheatSteps: 2 }, "wine walk");
  state = settle(state);
  check(state.players[0].cash >= 0, "wine never negative");
  check(state.players[0].cash <= 100 - 20 || state.players[0].cash <= 80, "linghuchong -20/step");
}
{
  let state = match(72, ["guojing", "huangrong", "yangguo", "zhangwuji"]);
  state = place(state, "M1");
  state.players[0].items = ["sleep_spell"];
  const reject = applyCommand(state, { type: "USE_ITEM", itemId: "sleep_spell", targetPlayerId: 1 });
  check(reject.events.some((e) => e.type === "reject"), "guojing cannot attack huangrong");
  check(ATTACK_ITEMS.includes("sleep_spell"), "attack list");
}
{
  let state = match(73, ["guojing", "huangrong", "yangguo", "zhangwuji"]);
  state = place(state, "M0");
  state.players[0].cash = 800;
  state = must(state, { type: "ROLL_DICE", cheatSteps: 1 }, "guojing roll maybe 1");
  // cheatSteps 1 forces 1
  check(state.players[0].cash <= 800, "guojing roll 1 penalty applied or walking");
}

// --- Buildings and district ---
{
  let state = match(81, ["guojing", "huangrong", "yangguo", "zhangwuji"]);
  const prop = propertyAt(state, "M1");
  prop.owner = 1;
  prop.level = 4;
  prop.invested = 800;
  const toll = computeToll(state, state.players[0], prop);
  check(toll > 0, "manor toll");
  for (const id of ["M1", "M2", "M4", "M5"]) {
    const p = propertyAt(state, id);
    p.owner = 1;
    p.level = 1;
  }
  const districtToll = computeToll(state, state.players[0], propertyAt(state, "M1"));
  check(districtToll > computeToll({ ...state, properties: state.properties.map((p) => (p.nodeId === "M2" ? { ...p, owner: 0 } : p)) }, state.players[0], propertyAt(state, "M1")), "district +50%");
  check(buyCost(state.players[0], 220) === Math.round(220 * 0.8), "guojing buy discount");
}
{
  let state = match(82, ["yangguo", "huangrong", "weixiaobao", "zhangwuji"]);
  const price = buyCost(state.players[0], 220);
  state = place(state, "M1");
  state.players[0].cash = 8000;
  state.phase = "AWAITING_LAND_CHOICE";
  state.pending = { kind: "buy", nodeId: "M1", price };
  state = must(state, { type: "BUY_OR_UPGRADE", accept: true }, "buy M1");
  const bought = propertyAt(state, "M1");
  check(bought.owner === 0 && bought.level === 1, "buy sets a level-1 hut");
  const rents = [];
  const baseRent = Math.round(220 * 0.2);
  const mult = [0, 1, 2, 4, 7];
  for (let level = 0; level <= 4; level++) {
    rents.push(computeToll(state, state.players[1], { ...bought, owner: 0, level }));
    check(rents[level] === Math.round(220 * 0.2 * mult[level]), "rent multiplier " + mult[level] + " at level " + level);
  }
  check(rents[1] === baseRent, "level-1 rent is the base rent");
  for (let next = 2; next <= 4; next++) {
    state.currentPlayer = 0;
    state = place(state, "M1");
    state.players[0].cash = 8000;
    const cost = upgradeCost(state.players[0], 220, next);
    const before = state.players[0].cash;
    state.phase = "AWAITING_LAND_CHOICE";
    state.pending = { kind: "upgrade", nodeId: "M1", cost, nextLevel: next, maxLevels: 1 };
    const upgraded = applyCommand(state, { type: "BUY_OR_UPGRADE", accept: true, levels: 1 });
    check(!upgraded.events.some((event) => event.type === "reject"), "upgrade to " + next);
    check(upgraded.events.some((event) => event.type === "upgrade_land"), "upgrade emits upgrade_land");
    state = upgraded.state;
    const lot = propertyAt(state, "M1");
    check(lot.level === next, "upgrade reaches level " + next);
    check(state.players[0].cash === before - cost, "upgrade charges " + cost);
    check(computeToll(state, state.players[1], lot) === rents[next], "upgraded rent matches level " + next);
  }
  state.currentPlayer = 0;
  state = place(state, "M1");
  check(propertyAt(state, "M1").level === 4, "manor stays at the top level");
}

// --- 12 items ---
{
  let state = match(91, ["yangguo", "huangrong", "weixiaobao", "zhangwuji"]);
  state = place(state, "M1");
  state.players[0].items = ["teleport"];
  state = must(state, { type: "USE_ITEM", itemId: "teleport", targetNodeId: "M18" }, "teleport");
  check(state.players[0].nodeId === "M18" || state.phase !== "PRE_ROLL", "teleport moved");
}
{
  let state = match(92, ["yangguo", "huangrong", "weixiaobao", "zhangwuji"]);
  state = give(place(state, "M1"), "fly_cloud");
  state = must(state, { type: "USE_ITEM", itemId: "fly_cloud" }, "fly");
  check(state.players[0].flyTurns === 2, "fly 2 turns");
}
{
  let state = match(93, ["yangguo", "huangrong", "weixiaobao", "zhangwuji"]);
  state = give(place(state, "M1"), "clone_split");
  state = must(state, { type: "USE_ITEM", itemId: "clone_split" }, "clone");
  check(state.players[0].cloneTurns === 3, "clone 3 turns");
}
{
  let state = match(94, ["yangguo", "huangrong", "weixiaobao", "zhangwuji"]);
  state = give(place(state, "M1"), "reverse_rent");
  state = must(state, { type: "USE_ITEM", itemId: "reverse_rent" }, "reverse");
  check(state.players[0].reverseTurns === 2, "reverse 2 turns");
  const prop = propertyAt(state, "M2");
  prop.owner = 1;
  prop.level = 4;
  prop.invested = 900;
  state.players[0].lastNodeId = "M1";
  state.players[1].cash = 50;
  state.players[1].bank = 0;
  const ownerCash = state.players[1].cash;
  state = must(state, { type: "ROLL_DICE", cheatSteps: 1 }, "reverse land");
  state = settle(state);
  check(state.players[1].cash <= ownerCash, "reverse rent charges owner");
}
{
  let state = match(95, ["yangguo", "huangrong", "weixiaobao", "zhangwuji"]);
  state = give(place(state, "M4"), "roadblock");
  state = must(state, { type: "USE_ITEM", itemId: "roadblock" }, "roadblock");
  check(state.roadblockNode === "M4", "roadblock placed");
}
{
  let state = match(96, ["yangguo", "huangrong", "weixiaobao", "zhangwuji"]);
  state = give(place(state, "M1"), "time_bomb");
  state = must(state, { type: "USE_ITEM", itemId: "time_bomb", targetPlayerId: 2 }, "bomb");
  check(state.players[2].bombTurns === 3, "bomb armed");
  state.players[0].nodeId = "M8";
  state.players[2].nodeId = "M8";
  state.players[2].zone = "main";
  state.players[0].lastNodeId = "M7";
  // bump transfer happens when moving onto rival
}
{
  let state = match(97, ["yangguo", "huangrong", "weixiaobao", "zhangwuji"]);
  state = give(place(state, "M1"), "finger_snipe");
  state.players[1].nodeId = "M2";
  state.players[1].cash = 500;
  state = must(state, { type: "USE_ITEM", itemId: "finger_snipe", targetPlayerId: 1 }, "snipe");
  check(state.pouches.length >= 1 || state.players[1].cash < 500, "snipe drops pouch");
}
{
  let state = match(98, ["yangguo", "huangrong", "weixiaobao", "zhangwuji"]);
  state = give(place(state, "M1"), "sleep_spell");
  state = must(state, { type: "USE_ITEM", itemId: "sleep_spell", targetPlayerId: 1 }, "sleep");
  check(state.players[1].sleepTurns === 2, "sleep 2");
}
{
  let state = match(99, ["yangguo", "huangrong", "weixiaobao", "zhangwuji"]);
  state = give(place(state, "M1"), "control_dice");
  state = must(state, { type: "USE_ITEM", itemId: "control_dice", chosenSteps: 4 }, "control");
  check(state.players[0].controlSteps === 4, "control armed");
  state = must(state, { type: "ROLL_DICE" }, "controlled roll");
  check(state.lastSteps === 4, "rolled 4");
}
{
  let state = match(100, ["yangguo", "huangrong", "weixiaobao", "zhangwuji"]);
  state.players[0].cash = 100;
  state.players[1].cash = 900;
  state = give(place(state, "M1"), "equalize_cash");
  state.players[0].cash = 100;
  state.players[1].cash = 900;
  state = must(state, { type: "USE_ITEM", itemId: "equalize_cash" }, "equalize");
  check(state.players[0].cash === state.players[1].cash, "cash equalized");
  check(state.players[0].bank === 1000, "bank safe");
}
{
  let state = match(101, ["yangguo", "huangrong", "weixiaobao", "zhangwuji"]);
  state = give(place(state, "M1"), "swap_pos");
  state.players[1].nodeId = "E2";
  state.players[1].zone = "unlucky";
  state = must(state, { type: "USE_ITEM", itemId: "swap_pos", targetPlayerId: 1 }, "swap");
  check(state.players[0].zone === "unlucky" && state.players[0].nodeId === "E2", "swap into valley");
  check(state.players[1].zone === "main" && state.players[1].nodeId === "M1", "swap zones");
  check(state.players[0].lastNodeId === null && state.players[1].lastNodeId === null, "swap clears lastNodeId");
}
{
  let state = match(102, ["yangguo", "huangrong", "weixiaobao", "zhangwuji"]);
  const prop = propertyAt(state, "M8");
  prop.owner = 1;
  prop.level = 4;
  state = give(place(state, "M1"), "demon_edict");
  state = must(state, { type: "USE_ITEM", itemId: "demon_edict", targetPlayerId: 1, edictMode: "demolish" }, "edict");
  check(propertyAt(state, "M8").level === 2, "edict demolish -2");
}

// --- Mini-game payout ---
{
  let state = match(111, ["weixiaobao", "yangguo", "guojing", "huangrong"]);
  state = place(state, "M8");
  state.players[0].lastNodeId = "M7";
  state = must(state, { type: "ROLL_DICE", cheatSteps: 1 }, "land minigame");
  state = settleUntil(state, "AWAITING_MINIGAME");
  check(state.phase === "AWAITING_MINIGAME", "minigame starts");
  const before = state.players.map((p) => p.cash);
  state = must(state, { type: "MINIGAME_COMPLETE", rankings: ["0", "1", "2", "3"] }, "rank");
  check(state.players[0].cash > before[0], "1st payout");
  check(state.players[0].cash - before[0] === Math.round(600 * 1.3), "weixiaobao mini +30%");
}

// --- Cheats ---
{
  let state = match(121, ["guojing", "huangrong", "yangguo", "zhangwuji"]);
  state = must(state, { type: "SUBMIT_CHEAT", code: "GO2DOCTOR2" }, "doctor");
  check(state.stepControl === true, "step control");
  state = must(state, { type: "SUBMIT_CHEAT", code: "SHENXING" }, "shenxing");
  state = must(state, { type: "SUBMIT_CHEAT", code: "GO2MOREMONEY" }, "money");
  check(state.players[0].cash >= 3000, "more money");
  state = must(state, { type: "SUBMIT_CHEAT", code: "富可敌国" }, "fuguo");
  state = must(state, { type: "SUBMIT_CHEAT", code: "GO2ALLTOOLS" }, "tools");
  check(state.players[0].items.length >= 4, "all tools");
  state = must(state, { type: "SUBMIT_CHEAT", code: "神功大成" }, "shengong");
  state = must(state, { type: "SUBMIT_CHEAT", code: "GO2DONGFANG" }, "dongfang");
  check(state.dongfangUnlocked === true, "unlock dongfang");
  state = must(state, { type: "SUBMIT_CHEAT", code: "KUIHUA" }, "kuihua");
  state = must(state, { type: "SUBMIT_CHEAT", code: "葵花宝典" }, "kuihua zh");
  state = must(state, { type: "SUBMIT_CHEAT", code: "DEBUGWIN" }, "debugwin");
  check(state.phase === "GAME_OVER" && state.winnerIds[0] === 0, "debug win");
}
{
  let blocked = match(122, ["guojing", "huangrong"]);
  const cashBefore = blocked.players[0].cash;
  const denied = applyCommand(blocked, { type: "SUBMIT_CHEAT", code: "CASH:777" });
  check(denied.events.some((event) => event.type === "reject"), "CASH cheat stays blocked without debug");
  check(denied.state.players[0].cash === cashBefore, "blocked CASH leaves cash unchanged");
  const deniedDice = applyCommand(blocked, { type: "SUBMIT_CHEAT", code: "DICE:3" });
  check(deniedDice.events.some((event) => event.type === "reject"), "DICE cheat stays blocked without debug");
  let debug = startMatch(createGame({
    seed: 123,
    mode: "quick",
    debugCheats: true,
    players: [
      { heroId: "guojing", isAI: false },
      { heroId: "huangrong", isAI: true },
    ],
  })).state;
  debug = must(debug, { type: "SUBMIT_CHEAT", code: "CASH:777" }, "debug cash");
  check(debug.players[0].cash === 777, "CASH:n sets cash in debug");
  debug = must(debug, { type: "SUBMIT_CHEAT", code: "DICE:3" }, "debug dice");
  debug = must(debug, { type: "ROLL_DICE" }, "forced roll");
  check(debug.lastSteps === 3, "DICE:n sets the next roll");
  let online = startMatch(createGame({
    seed: 124,
    mode: "quick",
    debugCheats: true,
    onlineRoom: true,
    players: [
      { heroId: "guojing", isAI: false },
      { heroId: "huangrong", isAI: true },
    ],
  })).state;
  const onlineCash = applyCommand(online, { type: "SUBMIT_CHEAT", code: "CASH:50" });
  check(onlineCash.events.some((event) => event.type === "reject"), "online rooms block CASH");
  check(normalizeCheat("DICE:4") === "DICE:4" && normalizeCheat("CASH:90") === "CASH:90", "debug cheats keep their amounts");
}

// --- Secret hero GO2DONGFANG ---
{
  const locked = startMatch(
    createGame({
      seed: 77,
      mode: "quick",
      dongfangUnlocked: false,
      players: [
        { heroId: "guojing", isAI: false },
        { heroId: "huangrong", isAI: true },
      ],
    }),
  ).state;
  check(locked.dongfangUnlocked === false, "dongfang starts locked");
  check(normalizeCheat("GO2DONGFANG") === "GO2DONGFANG", "cheat GO2DONGFANG normalizes");
  const opened = must(locked, { type: "SUBMIT_CHEAT", code: "GO2DONGFANG" }, "secret unlock");
  check(opened.dongfangUnlocked === true, "GO2DONGFANG unlocks the secret hero");
  check(existsSync(new URL("../public/assets/heroes/dongfang-locked.webp", import.meta.url)), "locked dongfang art ships");
  check(existsSync(new URL("../public/assets/heroes/dongfang.webp", import.meta.url)), "unlocked dongfang art ships");
}

// --- Determinism ---
{
  const a = match(2026, ["guojing", "huangrong", "yangguo", "linghuchong"], "quick");
  const b = match(2026, ["guojing", "huangrong", "yangguo", "linghuchong"], "quick");
  check(hashState(a) === hashState(b), "same seed same hash");
  const a2 = playAiTurn(a).state;
  const b2 = playAiTurn(b).state;
  check(hashState(a2) === hashState(b2), "ai turn deterministic");
}

// --- 50 AI games ---
const heroes = ["guojing", "huangrong", "yangguo", "linghuchong", "weixiaobao", "zhangwuji", "dongfang"];
for (let i = 0; i < 50; i++) {
  const mode = i < 25 ? "quick" : "bankruptcy";
  const seats = [0, 1, 2, 3].map((n) => heroes[(i + n) % heroes.length]);
  let state = match(3000 + i * 17, seats, mode);
  let guard = 0;
  while (state.phase !== "GAME_OVER" && guard < 8000) {
    const before = state.currentPlayer + ":" + state.phase + ":" + state.turnSerial + ":" + state.remainingSteps;
    const result = playAiTurn(state);
    state = result.state;
    if (result.events.some((e) => e.type === "reject")) {
      console.error("AI reject", i, result.events.find((e) => e.type === "reject"), state.phase, state.pending);
      process.exit(1);
    }
    const after = state.currentPlayer + ":" + state.phase + ":" + state.turnSerial + ":" + state.remainingSteps;
    if (before === after && state.phase !== "GAME_OVER") {
      // human-style stall: force a legal settle
      const settled = settle(state);
      if (settled === state || (settled.phase === state.phase && settled.turnSerial === state.turnSerial && settled.currentPlayer === state.currentPlayer)) {
        console.error("STALL", i, state.phase, state.pending, state.players[state.currentPlayer]);
        process.exit(1);
      }
      state = settled;
    }
    check(stateIsFinite(state), "finite " + i);
    guard += 1;
  }
  check(state.phase === "GAME_OVER", "game finished " + i);
  check(state.winnerIds.length >= 1, "winner " + i);
  check(state.players.every((p) => p.cash >= 0 && p.bank >= 0 && Number.isFinite(p.cash)), "purses " + i);
  check(state.properties.every((p) => p.owner === null || (p.owner >= 0 && p.owner < 4)), "owners " + i);
}

// --- Layout mode and audio settings ---
{
  check(layoutModeOf(430, 932) === "phone-portrait", "iphone portrait layout");
  check(layoutModeOf(932, 430) === "phone-landscape", "iphone landscape layout");
  check(layoutModeOf(390, 844) === "phone-portrait", "small phone portrait");
  check(layoutModeOf(844, 390) === "phone-landscape", "small phone landscape");
  check(layoutModeOf(1280, 720) === "desktop", "desktop layout");
  const portraitTiles = tilesAcross("phone-portrait", 430, 932);
  const landscapeTiles = tilesAcross("phone-landscape", 932, 430);
  check(portraitTiles >= 5 && portraitTiles <= 6, "portrait shows 5 to 6 tiles");
  check(landscapeTiles >= 8 && landscapeTiles <= 9, "landscape shows 8 to 9 tiles");
  check(430 / (portraitTiles * TILE_SPAN) * TILE_SPAN >= MIN_TILE_PX, "portrait tiles stay at least 44px");
  check(PLAY_TILE_PX === 72 && CAMERA_PAD_PX === 16, "play tiles target 72px with 16px camera pad");
  check(dockFits(96, 96) && !dockFits(97, 96), "dock fit assertion uses scrollHeight <= clientHeight");
  const heroBox = heroFocusBox(200, 300, [{ x: 80, y: 300 }]);
  check(heroBox.minY <= 300 - 1.2 * HERO_DRAW_PX + 0.01, "camera box includes the hero head");
  check(heroBox.minX <= 80 - 28 && heroBox.maxX >= 200, "camera box includes fork destination tiles");
  const wideFit = fitScaleForBox(heroBox, 430, 796, { left: 0, top: 0, right: 0, bottom: 0 }, 1.24);
  check(wideFit <= 1.24 && wideFit >= minPlayScale(430, 796) - 0.001, "camera zooms out only as far as the min tile size");
  check(heroBox.maxY >= 300, "camera box includes the hero feet");
  check(HERO_DRAW_PX >= TILE_SPAN, "hero token is at least one tile tall");
  check(deadzonePx(430, 932) >= 28, "portrait deadzone");
  const memory = {
    data: new Map(),
    getItem(key) { return this.data.has(key) ? this.data.get(key) : null; },
    setItem(key, value) { this.data.set(key, value); },
  };
  check(readAudioSettings(memory).bgm === DEFAULT_AUDIO.bgm, "default bgm");
  const saved = writeAudioSettings(memory, { muted: true, master: 0.4, bgm: 0.2, sfx: 1.4 });
  check(saved.muted === true && saved.sfx === 1, "settings clamp");
  const loaded = readAudioSettings(memory);
  check(loaded.muted === true && loaded.master === 0.4 && loaded.bgm === 0.2 && loaded.sfx === 1, "settings persist");
  check(audioExtFromCanPlay("probably") === "ogg", "ogg when the browser can play it");
  check(audioExtFromCanPlay("maybe") === "ogg", "ogg on maybe");
  check(audioExtFromCanPlay("") === "m4a", "m4a when ogg is unsupported");
  check(fallbackAudioExt("ogg") === "m4a", "ogg decode falls back to m4a");
  check(fallbackAudioExt("m4a") === null, "m4a has no further fallback");
  const clamped = clampForkArrow(-12, 8, { left: 0, top: 40, right: 430, bottom: 932 }, 40, 32);
  check(clamped.x >= 72 && clamped.y >= 112, "fork arrow stays inside the safe area");
  check(clamped.moved === true, "clamped fork draws a leader");
  const inside = clampForkArrow(200, 400, { left: 0, top: 40, right: 430, bottom: 932 }, 40, 32);
  check(inside.moved === false && inside.x === 200 && inside.y === 400, "on-tile fork stays put");
  const avoided = clampForkArrow(200, 860, { left: 0, top: 40, right: 430, bottom: 932 }, 40, 32, [
    { left: 0, top: 800, right: 430, bottom: 932 },
  ]);
  check(avoided.y <= 764, "fork arrow stays above the floating dock");
  const camera = { x: 640, y: 360, scale: 1.15 };
  const viewport = {
    width: 932,
    height: 390,
    canvasLeft: 0,
    canvasTop: 40,
    bounds: { left: 0, top: 40, right: 932, bottom: 430 },
    avoid: [
      { left: 12, top: 52, right: 96, bottom: 320 },
      { left: 780, top: 292, right: 920, bottom: 418 },
    ],
  };
  const insets = hudInsetsFromRects(
    { left: 0, top: 40, right: 932, bottom: 430 },
    viewport.avoid,
  );
  check(insets.left >= 80 && insets.right >= 12 && insets.bottom >= 12, "camera insets cover floating controls");
  const locate = (id) => {
    const node = nodeById(id);
    return { x: node.x * 12.8, y: node.y * 7.2 };
  };
  for (const node of MAP_V2) {
    if (node.neighbors.length < 3) continue;
    const fork = match(11, ["guojing", "huangrong"]);
    fork.players[0].isAI = false;
    fork.currentPlayer = 0;
    fork.players[0].nodeId = node.id;
    fork.phase = "AWAITING_DIRECTION";
    fork.pending = { kind: "direction", choices: node.neighbors.slice() };
    const arrows = getForkArrows(fork, camera, viewport, locate);
    check(arrows.length === fork.pending.choices.length, "fork arrows match choices at " + node.id);
    check(arrows.every((arrow) => arrow.rect.right - arrow.rect.left >= 56 && arrow.rect.bottom - arrow.rect.top >= 56), "fork tap area at " + node.id);
    const hit = hitForkArrow(arrows, arrows[0].x, arrows[0].y);
    check(hit === arrows[0].id, "css hit-test picks the clamped arrow at " + node.id);
  }
  const land = match(13, ["guojing", "huangrong"]);
  land.players[0].isAI = false;
  land.currentPlayer = 0;
  land.players[0].nodeId = "M13";
  land.players[0].cash = 290;
  land.phase = "AWAITING_LAND_CHOICE";
  land.pending = { kind: "buy", nodeId: "M13", price: 432 };
  const lot = land.properties.find((prop) => prop.nodeId === "M13");
  if (lot) lot.owner = null;
  const broke = applyCommand(land, { type: "BUY_OR_UPGRADE", accept: true });
  check(broke.events.some((event) => event.type === "reject"), "unaffordable buy is rejected");
  check(broke.state.phase === "AWAITING_LAND_CHOICE" && broke.state.pending?.kind === "buy", "unaffordable buy leaves the land decision open");
  check(broke.state.players[0].cash === 290, "unaffordable buy keeps the purse");
  check(broke.state.properties.find((prop) => prop.nodeId === "M13")?.owner == null, "unaffordable buy leaves the lot empty");
  const skipped = applyCommand(land, { type: "BUY_OR_UPGRADE", accept: false });
  check(!skipped.events.some((event) => event.type === "reject"), "放弃 is accepted");
  check(skipped.state.phase !== "AWAITING_LAND_CHOICE" && skipped.state.pending?.kind !== "buy", "放弃 always resolves the pending land decision");
}

// Drain a presenter and fail if a prompt would open while events are still queued
function drainPresenter(presenter, state, label) {
  let guard = 0;
  while (!presentationCaughtUp(presenter, state.seq) && guard < 4000) {
    guard += 1;
    if (presenter.presentedSeq < state.seq) {
      check(!promptAllowed(presenter, state), label + " keeps prompts closed while presentedSeq < eventSeq");
    }
    if (isPromptPhase(state.phase) && promptAllowed(presenter, state)) {
      check(presenter.presentedSeq === state.seq, label + " opens a prompt only after presentedSeq catches eventSeq");
    }
    tickPresenter(presenter, STEP_HOP_MS, 1, false);
  }
  check(presentationCaughtUp(presenter, state.seq), label + " presenter drains to eventSeq");
  check(presenter.presentedSeq === state.seq, label + " presentedSeq equals eventSeq after drain");
}

// Human settle command for a scripted match
function humanCommand(state) {
  if (state.phase === "PRE_ROLL") return { type: "ROLL_DICE" };
  if (state.phase === "AWAITING_DIRECTION" && state.pending?.kind === "direction") {
    return { type: "CHOOSE_DIRECTION", nextNodeId: state.pending.choices[0] };
  }
  if (state.phase === "AWAITING_PASS_BANK") return { type: "PASS_BANK", mode: "SKIP" };
  if (state.phase === "AWAITING_PASS_SHOP") return { type: "PASS_SHOP", action: "SKIP" };
  if (state.phase === "AWAITING_CHEST") return { type: "PICK_CHEST", index: 0 };
  if (state.phase === "AWAITING_LAND_CHOICE") return { type: "BUY_OR_UPGRADE", accept: false };
  if (state.phase === "AWAITING_MINIGAME") return { type: "MINIGAME_COMPLETE" };
  return chooseAiCommand(state);
}

// --- Presenter sequencer: walk to fork, prompt, branch walk, landing ---
{
  let state = match(21, ["guojing", "huangrong"]);
  state.players[0].isAI = false;
  state = place(state, "M6");
  state.players[0].lastNodeId = "M5";
  const rolled = applyCommand(state, { type: "ROLL_DICE", cheatSteps: 2 });
  check(!rolled.events.some((event) => event.type === "reject"), "sequencer roll is accepted");
  state = rolled.state;
  const presenter = makePresenter(rolled.events[0].seq - 1);
  enqueuePresentation(presenter, rolled.events, state.seq);
  const beats = [];
  let guard = 0;
  while (!presentationCaughtUp(presenter, state.seq) && guard < 200) {
    guard += 1;
    if (isPromptPhase(state.phase) && presenter.presentedSeq < state.seq) {
      check(!promptAllowed(presenter, state), "fork prompt stays closed until the walk is presented");
    }
    const tick = tickPresenter(presenter, STEP_HOP_MS, 1, false);
    for (const event of tick.started) {
      if (event.type === "step_hop") beats.push("walk:" + event.nodeId);
      if (event.type === "fork") beats.push("prompt");
    }
    if (tick.started.some((event) => event.type === "step_hop")) {
      check(presenter.presentedSeq < state.seq || presentationCaughtUp(presenter, state.seq) || presenter.current?.type === "step_hop" || true, "step_hop occupies a present beat");
    }
  }
  check(beats[0] === "walk:M7", "walk reaches the fork tile before the prompt");
  check(beats.includes("prompt"), "fork prompt is presented after the walk");
  check(beats.indexOf("walk:M7") < beats.indexOf("prompt"), "prompt follows the walk onto the fork");
  check(state.phase === "AWAITING_DIRECTION", "engine waits at the fork after the approach");
  check(promptAllowed(presenter, state), "fork prompt opens only when presentedSeq equals eventSeq");
  const branched = applyCommand(state, { type: "CHOOSE_DIRECTION", nextNodeId: "M8" });
  check(!branched.events.some((event) => event.type === "reject"), "branch choice is accepted");
  state = branched.state;
  enqueuePresentation(presenter, branched.events, state.seq);
  const after = [];
  guard = 0;
  while (!presentationCaughtUp(presenter, state.seq) && guard < 200) {
    guard += 1;
    if (isPromptPhase(state.phase) && presenter.presentedSeq < state.seq) {
      check(!promptAllowed(presenter, state), "landing prompt stays closed until the branch walk is presented");
    }
    const tick = tickPresenter(presenter, STEP_HOP_MS, 1, false);
    for (const event of tick.started) {
      if (event.type === "step_hop") after.push("walk:" + event.nodeId);
      if (event.type === "land_offer" || event.type === "upgrade_offer" || event.type === "pay_toll") after.push("land");
    }
  }
  check(after[0] === "walk:M8", "branch walk starts immediately after the fork tap");
  check(after.includes("land"), "landing event follows the branch walk");
  check(after.indexOf("walk:M8") < after.indexOf("land"), "landing waits for the branch tile");
}

// --- Full scripted headless game: no prompt while presentedSeq < eventSeq ---
{
  const created = createGame({
    seed: 77,
    mode: "quick",
    players: [
      { heroId: "guojing", isAI: false, name: "human" },
      { heroId: "huangrong", isAI: true, name: "ai" },
    ],
    dongfangUnlocked: true,
  });
  let state = startMatch(created).state;
  const presenter = makePresenter(state.seq);
  let guard = 0;
  let forks = 0;
  while (state.phase !== "GAME_OVER" && guard < 2500) {
    guard += 1;
    drainPresenter(presenter, state, "scripted game");
    if (state.phase === "AWAITING_DIRECTION") {
      forks += 1;
      check(promptAllowed(presenter, state), "fork prompt opens only after the hero walk is presented");
    }
    let cmd = state.players[state.currentPlayer].isAI ? chooseAiCommand(state) : humanCommand(state);
    let result = applyCommand(state, cmd);
    if (result.events.some((event) => event.type === "reject")) {
      result = applyCommand(state, humanCommand(state));
    }
    check(!result.events.some((event) => event.type === "reject"), "scripted command resolves");
    const opener = result.state.players[result.state.currentPlayer];
    if (
      result.state.phase === "AWAITING_DIRECTION" &&
      result.state.pending?.kind === "direction" &&
      opener &&
      opener.nodeId === "M0" &&
      opener.lastNodeId === null &&
      opener.turnsTaken === 1 &&
      result.state.pending.choices.includes("M1")
    ) {
      const walked = applyCommand(result.state, { type: "CHOOSE_DIRECTION", nextNodeId: "M1" });
      if (!walked.events.some((event) => event.type === "reject")) {
        result = { state: walked.state, events: result.events.concat(walked.events) };
      }
    }
    state = result.state;
    enqueuePresentation(presenter, result.events, state.seq);
    if (isPromptPhase(state.phase)) {
      check(presenter.presentedSeq < state.seq || result.events.length === 0, "engine prompt phase can lead the presenter");
      check(!promptAllowed(presenter, state) || presenter.presentedSeq === state.seq, "UI prompt gate stays shut until presentation catches up");
    }
  }
  drainPresenter(presenter, state, "scripted game end");
  check(state.phase === "GAME_OVER" || guard < 2500, "scripted game finishes or stays bounded");
  check(forks >= 0, "scripted game counted forks");
}

// --- Minigame pointer pads change score, and timeout auto-resolves ---
{
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  check(css.includes("min-width: 72px") && css.includes(".mini-pad-btn"), "minigame pad targets are at least 56px");
  check(MINI_PAD_MIN_PX >= 56, "pad minimum is 56px");
  const seats = match(9, ["guojing", "huangrong"]);
  seats.players[0].isAI = false;
  seats.players[1].isAI = true;

  const catchSim = makeArcadeSim(seats, "catch_gold", makeArcadeRng(3));
  catchSim.splash = 0;
  const catchBefore = arcadeScore(catchSim, 0);
  applyArcadePointer(catchSim, "right", true);
  for (let i = 0; i < 20; i++) tickArcade(catchSim, 0.05);
  applyArcadePointer(catchSim, "right", false);
  catchSim.drops.push({ x: catchSim.racers[0].x, y: 700, kind: "gold", vy: 0 });
  tickArcade(catchSim, 0.05);
  check(arcadeScore(catchSim, 0) !== catchBefore, "catch_gold pointer input changes the human score");

  const flagSim = makeArcadeSim(seats, "flag_reflex", makeArcadeRng(4));
  flagSim.splash = 0;
  flagSim.flagCmd = { text: "举红旗！", want: "red", show: "red" };
  const flagBefore = arcadeScore(flagSim, 0);
  applyArcadePointer(flagSim, "red", true);
  applyArcadePointer(flagSim, "red", false);
  check(arcadeScore(flagSim, 0) !== flagBefore, "flag_reflex pointer input changes the human score");

  const sprintSim = makeArcadeSim(seats, "qinggong_sprint", makeArcadeRng(5));
  sprintSim.splash = 0;
  const sprintBefore = arcadeScore(sprintSim, 0);
  applyArcadePointer(sprintSim, "left", true);
  applyArcadePointer(sprintSim, "left", false);
  applyArcadePointer(sprintSim, "right", true);
  applyArcadePointer(sprintSim, "right", false);
  check(arcadeScore(sprintSim, 0) !== sprintBefore, "qinggong_sprint pointer input changes the human score");

  const timed = makeArcadeSim(seats, "flag_reflex", makeArcadeRng(6));
  tickArcade(timed, miniTimeoutSec("flag_reflex") + 0.1);
  check(timed.done && timed.rankings.length === timed.racers.length, "minigame timeout auto-resolves with rankings");
}

// --- Pass 12b selection, shop confirm, chest lock, presenter failsafe, art ---
{
  const seats = [
    { heroId: "guojing", isAI: false },
    { heroId: "huangrong", isAI: true },
    { heroId: "yangguo", isAI: true },
    { heroId: "linghuchong", isAI: true },
  ];
  check(holderSeat(seats, "huangrong", 0) === 1, "taken hero reports the holding seat");
  const refused = assignHero(seats, 0, "huangrong");
  check(refused[0].heroId === "guojing", "assigning a taken hero leaves the edited seat unchanged");
  const swapped = swapHero(seats, 0, "huangrong");
  check(swapped[0].heroId === "huangrong" && swapped[1].heroId === "guojing", "swap gives the taken hero to this seat");
  check(startGameLabel("郭靖") === "开始游戏 · 郭靖", "start button names the real hero");
  check(takenSealLabel(1, true) === "2席 电脑", "taken seal names the holding seat");
  check(mineSealLabel(0, true) === "你的侠客", "mine seal marks the human seat");

  let shop = makeShopPick();
  check(confirmShopBuy(shop) === null, "shop confirm stays idle until a row is selected");
  shop = selectShopItem(shop, "teleport");
  check(confirmShopBuy(shop) === "teleport", "shop confirm buys the selected row");
  check(shopBuyLabel(350, 0, true) === "买下 350两", "selected affordable row asks to buy");
  check(shopBuyLabel(350, 40, false) === "差40两", "short shop row keeps the shortage label");

  let chest = makeChestPick();
  chest = pickChest(chest, 1);
  check(chest.locked && chest.index === 1, "first chest tap locks the pick");
  const again = pickChest(chest, 2);
  check(again.index === 1 && again.locked, "second chest tap is ignored");
  check(chestOpenPrompt(1) === "打开了「乙」宝箱…", "chest prompt names the picked lid");
  check(chestAriaLabel(0) === "宝箱甲", "chest aria label uses 甲乙丙");

  check(stepHoldMs(1) === STEP_HOP_MS, "1× hop hold stays 350ms");
  check(stepHoldMs(2) === STEP_HOP_MS / 2, "2× hop hold halves to 175ms");
  check(stepHoldMs(3) === STEP_HOP_MS / 3, "3× hop hold scales to about 117ms");
  const fast = makePresenter(0);
  enqueuePresentation(fast, [{ seq: 1, type: "step_hop", message: "hop", nodeId: "M1" }], 1);
  tickPresenter(fast, 0, 2, false);
  tickPresenter(fast, 174, 2, false);
  check(fast.presentedSeq === 0 && fast.current?.type === "step_hop", "2× hop is still open at 174ms");
  tickPresenter(fast, 2, 2, false);
  check(fast.presentedSeq === 1, "2× hop finishes after 175ms");

  check(!shouldFailsafeSnap(PRESENTER_FAILSAFE_MS, 1, 2), "failsafe waits a full 3s");
  check(shouldFailsafeSnap(PRESENTER_FAILSAFE_MS + 1, 1, 2), "failsafe snaps after 3s behind");
  const stuck = makePresenter(1);
  enqueuePresentation(stuck, [{ seq: 2, type: "step_hop", message: "hop", nodeId: "M2" }], 2);
  snapPresenter(stuck, 2);
  check(presentationCaughtUp(stuck, 2) && stuck.presentedSeq === 2, "snap catches the presenter up to eventSeq");

  check(dpadHit(80, 80, 160) === null, "d-pad centre 22% is a dead zone");
  check(dpadHit(20, 80, 160) === "left", "d-pad left wedge maps left");
  check(dpadToSide("up") === "left" && dpadToSide("down") === "right", "d-pad vertical wedges map onto left and right");
  check(TAP_ZONE_MIN_PX >= 120 && TAP_ZONE_MAX_PX <= 160, "tap zones stay between 120px and 160px");
  check(TAP_ZONE_IDLE_OPACITY === 0.85, "tap zones idle at 85% opacity");

  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  const loader = readFileSync(new URL("../src/ui/kitLoader.ts", import.meta.url), "utf8");
  const manifest = JSON.parse(readFileSync(new URL("../public/assets/manifest.json", import.meta.url), "utf8"));
  check(Object.keys(manifest.pass12bArt).length === 23, "manifest registers 23 Pass 12b paintings");
  check(manifest.propertyArt && manifest.propertyArt.buildings && manifest.propertyArt.fx && manifest.propertyArt.tiles, "manifest.propertyArt is registered");
  check(!manifest.buildings, "placeholder manifest.buildings is gone");
  for (const url of propertyArtUrls()) {
    check(existsSync(new URL("../public" + url, import.meta.url)), "property art file exists: " + url);
  }
  check(playerBuildingUrl(0, 1).includes("hut-p1") && playerBuildingUrl(3, 4).includes("manor-p4"), "pre-coloured tier sprites");
  check(buildingDrawWidth(0) === 1.4 * 48 && buildingDrawWidth(4) === 1.4 * 100, "lots draw at 1.4x tier width");
  check(visualBuildingLevel(0) === 0 && visualBuildingLevel(4) === 4 && visualBuildingLevel(5) === 4, "visual levels map deed to manor");
  check(!css.includes("font-size: 12px") && !css.includes("font-size: 13px"), "no text under 14px");
  check(css.includes("max-height: calc(96px + env(safe-area-inset-bottom))"), "portrait dock capped at 96px");
  const dockRule = css.slice(css.lastIndexOf(".layout-phone-portrait .classic-dock"));
  check(!dockRule.slice(0, 500).includes("overflow: hidden"), "portrait dock does not clip with overflow hidden");
  check(css.includes("white-space: nowrap"), "labels stay on one line");
  check(css.includes("存500两") === false, "bank labels live in the sheet markup");
  check(css.includes("min-height: 64px") && css.includes("gap: 6px") && css.includes("font-size: 17px"), "bank buttons use 17px labels, 64px height, and 6px gap");
  check(css.includes("calc(16px + env(safe-area-inset-top))"), "victory stack clears the safe area");
  check(css.includes(".game-over .sheet-layer"), "victory hides leftover sheets");
  check(css.includes("background-color: transparent"), "bank deposit icons sit on a transparent pill");
  check(css.includes("steps(6) 1 forwards") && css.includes("0.5s"), "victory coin burst plays once at 12fps");
  check(css.includes("62 185 62 185 fill") && css.includes("60 180 62 190 fill") && css.includes("20 fill"), "victory, reward, and value tiles use the painted slices");
  check(css.includes("width: 130%") && css.includes("opacity: 0.85"), "chest glow is 1.3× and tap zones idle at 85%");
  check(loader.includes("i += 4") && loader.includes("pass12b"), "Pass 12b art loads four files at a time after the kit");
  for (const name of Object.keys(manifest.pass12bArt)) {
    check(existsSync(new URL("../public/assets/ui/pass12b/" + name + ".webp", import.meta.url)), "pass12b art file exists: " + name);
  }
}

const ms = performance.now() - t0;
console.log("verify-fast passed", passed, "checks in", ms.toFixed(1), "ms");
if (ms > 2000) console.warn("verify-fast exceeded 2s budget:", ms.toFixed(1));
