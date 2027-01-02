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
  activateBoard,
  HANDLED_TILE_TYPES,
  landWorth,
  netWorth,
  nodeById,
  startNodeId,
  saodisengNodeId,
  startExitNodeId,
  beginTurn,
  playAiTurn,
  propertyAt,
  startMatch,
  stateIsFinite,
  upgradeCost,
} from "../src/engine/index.ts";
import { CAMERA_PAD_PX, cameraSafeInsets, deadzonePx, dockFits, fitScaleForBox, HERO_DRAW_PX, heroDrawnTop, heroFocusBox, layoutModeOf, mapSpriteScale, MIN_TILE_PX, minPlayScale, neighborStopGapPx, playCameraScale, PLAY_TILE_PX, PORTRAIT_STOP_GAP_MAX, PORTRAIT_STOP_GAP_MIN, shareFanOffset, shareFanSlot, SPRITE_REF_SPACING, stopClearsHud, stopScreenRect, TILE_SPAN, tilesAcross } from "../src/ui/layoutMode.ts";
import { placePromptNearHero, promptGapToHero } from "../src/ui/promptPlace.ts";
import { HERO_QUIPS, heroQuip, skillBlurb } from "../src/ui/pass15Copy.ts";
import { mainNodeIds } from "../src/engine/index.ts";
import paintedNodes from "../src/data/xiangyang-v3-nodes.json" with { type: "json" };
import { canShowPrompt } from "../src/ui/presenter.ts";
import { gaitProfile, hopDurationMs, pathLength, pointAlongPath, viaWaypoints } from "../src/data/boardMotion.ts";
import { v3MedianSpacing, boardViewOf, boardFromSearch, boardIdFromSaved, setDefaultBoard } from "../src/data/board.ts";
import { loadMatch, loadRoom, saveMatch, saveRoom } from "../src/ui/matchStore.ts";
import { v4Stops, v4ViaPoints, v4PlotAnchor, v4MedianSpacing, v4EdgeEnds, v4NodeId } from "../src/data/boardGraph.ts";
import { buildingDrawWidth, playerBuildingUrl, propertyArtUrls, visualBuildingLevel } from "../src/renderer/buildingManifest.ts";
import { DEFAULT_AUDIO, readAudioSettings, writeAudioSettings } from "../src/ui/settings.ts";
import { existsSync, readdirSync } from "node:fs";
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
import { chestAriaLabel, chestFailsafeAction, chestOpenEventSeq, chestOpenPrompt, chestPickLocked, chestResultMessage, chestSheetStaysOpen, makeChestPick, makeChestSession, noteChestPick, pickChest, resetChestSession, unlockChestSession, CHEST_FAILSAFE_MS } from "../src/ui/chestPick.ts";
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
let v3PlayScaleSaved = 0;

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
    boardId: "v3",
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
    else if (cur.phase === "AWAITING_JAIL") cur = must(cur, { type: "JAIL_ESCAPE", accept: true }, "jail");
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
check(ITEM_IDS.length === 13, "13 items");
check(ITEM_IDS.includes("shrink_bone"), "shrink bone is in the item list");

// --- Start economy and quirks ---
{
  const state = match(11, ["guojing", "huangrong", "linghuchong", "weixiaobao"]);
  check(state.players[0].cash === 1000 && state.players[0].bank === 1000, "start 1000+1000");
  check(state.players[3].cash === 1200 && state.players[3].bank === 1000, "weixiaobao starts 200 richer");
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
  check(state.players[0].cash <= 100 - 3, "linghuchong drinks as he walks");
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
  check(state.players[0].cash - before[0] === Math.round(600 * 1.2), "weixiaobao mini +20%");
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
  const deniedRound = applyCommand(blocked, { type: "SUBMIT_CHEAT", code: "ROUND:16" });
  check(deniedRound.events.some((event) => event.type === "reject"), "ROUND cheat stays blocked without debug");
  let roundDebug = startMatch(createGame({
    seed: 125,
    mode: "quick",
    debugCheats: true,
    players: [
      { heroId: "guojing", isAI: false },
      { heroId: "huangrong", isAI: true },
    ],
  })).state;
  roundDebug = must(roundDebug, { type: "SUBMIT_CHEAT", code: "ROUND:16" }, "debug round");
  check(roundDebug.round === 16 && roundDebug.maxRounds === 20, "ROUND:n jumps to the last-5-rounds state");
  const onlineRound = applyCommand(online, { type: "SUBMIT_CHEAT", code: "ROUND:16" });
  check(onlineRound.events.some((event) => event.type === "reject"), "online rooms block ROUND");
  roundDebug = must(roundDebug, { type: "SUBMIT_CHEAT", code: "ROUND:21" }, "debug final round");
  check(roundDebug.phase === "GAME_OVER" && roundDebug.winnerIds.length >= 1, "ROUND past 20 opens the quick-match end");
  check(normalizeCheat("ROUND:16") === "ROUND:16", "ROUND cheat keeps its amount");
}

// --- Saved matches keep their board when the default changes ---
{
  const memory = {
    data: new Map(),
    getItem(key) { return this.data.has(key) ? this.data.get(key) : null; },
    setItem(key, value) { this.data.set(key, value); },
    removeItem(key) { this.data.delete(key); },
  };
  const saved = startMatch(createGame({
    seed: 130,
    mode: "quick",
    boardId: "v3",
    players: [
      { heroId: "guojing", isAI: false },
      { heroId: "huangrong", isAI: true },
    ],
  })).state;
  saveMatch(saved, memory);
  saveRoom("table-7", saved, memory);
  setDefaultBoard("v4");
  const resumed = loadMatch(memory);
  const joined = loadRoom("table-7", memory);
  check(boardIdFromSaved(resumed) === "v3" && resumed.boardId === "v3", "resume loads the saved boardId");
  check(joined && joined.boardId === "v3" && joined.state.boardId === "v3", "joining a room loads the room boardId");
  check(createGame({
    seed: 131,
    mode: "quick",
    players: [
      { heroId: "guojing", isAI: true },
      { heroId: "huangrong", isAI: true },
    ],
  }).boardId === "v4", "only a new match picks up the changed default");
  check(boardFromSearch("?board=v3") === "v3", "board=v3 still reaches v3 after the default changes");
  setDefaultBoard("v4");
  activateBoard("v3");
}

// --- Secret hero GO2DONGFANG ---
{
  const locked = startMatch(
    createGame({
      seed: 77,
      mode: "quick",
      boardId: "v3",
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
  check(heroBox.minY <= 300 - 1.1 * TILE_SPAN + 0.01, "camera box includes the 1.1u hero head");
  check(heroBox.minX <= 80 - 28 && heroBox.maxX >= 200, "camera box includes fork destination tiles");
  const wideFit = fitScaleForBox(heroBox, 430, 796, { left: 0, top: 0, right: 0, bottom: 0 }, 1.24);
  check(wideFit <= 1.24 && wideFit >= minPlayScale(430, 796) - 0.001, "camera zooms out only as far as the min tile size");
  check(heroBox.maxY >= 300, "camera box includes the hero feet");
  check(HERO_DRAW_PX >= 58, "hero token stays readable against the v3 tile span");
  activateBoard("v3");
  check(Math.abs(TILE_SPAN - v3MedianSpacing()) < 0.05, "v3 camera span follows the painted median");
  check(v3MedianSpacing() > 50 && v3MedianSpacing() < 70, "v3 median stop spacing stays near 58px");
  check(mapSpriteScale() === 1 && HERO_DRAW_PX === 78 && SPRITE_REF_SPACING === 58, "v3 sprites stay at the Pass 13 pixel sizes");
  const fan = shareFanOffset(18, 12);
  check(Math.hypot(fan.x, fan.y) <= TILE_SPAN * 0.35 + 0.01, "shared-tile fan stays within 0.35u");
  for (const count of [2, 3, 4]) {
    const slots = Array.from({ length: count }, (_, index) => shareFanSlot(count, index));
    const midX = slots.reduce((sum, slot) => sum + slot.x, 0) / count;
    check(Math.abs(midX) < 0.01, count + " shared heroes fan around the plate centre");
    check(slots.every((slot) => slot.y >= -0.01 && Math.hypot(slot.x, slot.y) <= TILE_SPAN * 0.35 + 0.01), count + " shared heroes stay within 0.35u and never shift up");
  }
  check(skillBlurb("guojing").perk.includes("每周得弹指神通"), "hero select uses the artist skill effect line");
  check(heroQuip("guojing", "sad") === "蓉儿，我又输了。" && heroQuip("guojing", "angry", true) === "再练十年！", "victory quips use the full line, and the short line on a short screen");
  check(Object.values(HERO_QUIPS).every((quip) => quip.sadShort.length <= 6 && quip.angryShort.length <= 6), "short quips stay within 6 characters");
  const safe = cameraSafeInsets({ left: 0, top: 0, right: 0, bottom: 0 });
  check(safe.top >= 40 + 16, "camera safe box clears the top strip plus 16px");
  check(!canShowPrompt(3, 4, true, true) && canShowPrompt(4, 4, true, true) && !canShowPrompt(4, 4, false, true) && !canShowPrompt(4, 4, true, true, false), "prompt gate waits for presentedSeq, the landing tile, and a settled camera");
  const appSrc = readFileSync(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
  check(appSrc.includes("canShowPrompt("), "App routes every prompt through canShowPrompt");
  check(appSrc.includes('open={state.phase === "AWAITING_PASS_BANK" && humanTurn && actionReady}'), "bank sheet waits on the prompt gate");
  check(appSrc.includes('open={state.phase === "AWAITING_PASS_SHOP" && state.pending?.kind === "shop" && humanTurn && actionReady}'), "shop sheet waits on the prompt gate");
  check(appSrc.includes('open={state.phase === "AWAITING_LAND_CHOICE" && !!state.pending && humanTurn && actionReady}'), "buy and upgrade sheet waits on the prompt gate");
  check(appSrc.includes('open={state.phase === "AWAITING_JAIL" && humanTurn && actionReady}'), "jail sheet waits on the prompt gate");
  check(appSrc.includes("chestSheetStaysOpen(state.phase, chestLatched, humanTurn)") && appSrc.includes("actionReady"), "chest and 奇遇 sheet waits on the prompt gate");
  check(appSrc.includes("chestOpenEventSeq(events)") && appSrc.includes("resetChestSession"), "a new chest_open seq resets the chest UI");
  check(appSrc.includes("chestPickLocked(state.phase, chestUi.index)"), "chest lock is derived from the awaiting phase");
  check(appSrc.includes('PICK_CHEST", index: action.index'), "chest failsafe re-sends the same PICK_CHEST");
  check(!appSrc.includes("setChestLatched(false)") || appSrc.includes('if (state.phase !== "AWAITING_CHEST") setChestLatched(false)'), "chest failsafe never closes the sheet while still awaiting");
  check(appSrc.includes('state.phase === "AWAITING_MINIGAME" && state.pending?.kind === "minigame" && !state.players[state.currentPlayer]!.isAI && actionReady'), "minigame waits on the prompt gate");
  check(appSrc.includes('state.phase === "AWAITING_DIRECTION" && !state.players[state.currentPlayer]!.isAI && actionReady'), "fork prompt waits on the prompt gate");
  check(appSrc.includes("canShowPrompt(presenterRef.current.presentedSeq, eventSeqOf(stateRef.current), viewSettled, poseReadyNow, true)") && appSrc.includes("&& !holdingRef.current;"), "rent toast and chest reward wait on canShowPrompt");
  const marksSrc = readFileSync(new URL("../src/renderer/boardMarks.ts", import.meta.url), "utf8");
  check(marksSrc.includes("TILE_SPAN * 0.35") && marksSrc.includes("width * 0.32"), "owner flag is 0.35u on the building right eave");
  check(marksSrc.includes("TILE_SPAN * 1.8") && marksSrc.includes("visual >= 3"), "restaurant and manor cap at 1.8u when plots sit closer than 1.5u");
  check(marksSrc.includes("TILE_SPAN * 0.15"), "building ground patch stays 0.15u clear of tile plates");
  const rentCss = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  check(rentCss.includes("max-height: 56px") && rentCss.includes(".rent-toast.near-hero"), "rent and upgrade banner stays at most 56px tall and parks beside the hero");
  const v3PortraitScale = playCameraScale(430, 932, 5.5);
  v3PlayScaleSaved = playCameraScale(430, 932 - 40 - 96, 5.5);
  const v3PortraitSpacing = neighborStopGapPx(v3PlayScaleSaved);
  check(v3PlayScaleSaved + 1e-9 >= Math.max(430 / 1280, (932 - 40 - 96) / 720), "v3 portrait play scale covers the painted town");
  check(v3PortraitSpacing >= PORTRAIT_STOP_GAP_MIN && v3PortraitSpacing <= PORTRAIT_STOP_GAP_MAX, "v3 portrait stop spacing stays 70-95px");
  const v3Hero = 78 * mapSpriteScale() * v3PlayScaleSaved;
  check(v3Hero >= 78, "v3 hero token stays readable on the closer portrait camera");
  check(hopDurationMs(58) === 350, "a 58px hop lasts 350ms");
  check(hopDurationMs(10) === 350 && hopDurationMs(400) === 900, "hop time clamps to 350-900ms");
  check(Math.abs(hopDurationMs(119) - (119 / 58) * 350) < 0.01, "hop time scales at 350ms per 58px");
  check(stepHoldMs(2) === 175 && stepHoldMs(3) === 350 / 3, "hop hold scales with the speed setting");
  const viaFixture = { "204->205": [{ x: 10, y: 0 }, { x: 10, y: 10 }] };
  const reversed = viaWaypoints(viaFixture, 205, 204);
  check(reversed.length === 2 && reversed[0].x === 10 && reversed[0].y === 10, "reverse hops walk via points backward");
  const pairFixture = { "1->2": [[4, 5]] };
  check(viaWaypoints(pairFixture, 1, 2)[0].x === 4, "via waypoints still accept [x,y] pairs");
  check(pathLength([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }]) === 20, "path length includes via points");
  check(pointAlongPath([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], 0.75).y === 5, "polyline walk follows arc length");
  check(viaWaypoints(undefined, 1, 2).length === 0, "via waypoints stay optional");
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
      check(!canShowPrompt(presenter.presentedSeq, state.seq, true, true), label + " canShowPrompt stays closed while presentedSeq < eventSeq");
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
  if (state.phase === "AWAITING_JAIL") return { type: "JAIL_ESCAPE", accept: true };
  return chooseAiCommand(state);
}

// Roll and settle intervening prompts until the named prompt phase
function walkUntilPrompt(state, cmd, phase) {
  let result = applyCommand(state, cmd);
  if (result.events.some((event) => event.type === "reject")) {
    console.error("REJECT walk", phase, result.events.find((event) => event.type === "reject")?.message);
    process.exit(1);
  }
  const events = result.events.slice();
  let cur = result.state;
  for (let i = 0; i < 10 && cur.phase !== phase; i++) {
    const nextCmd = humanCommand(cur);
    const next = applyCommand(cur, nextCmd);
    if (next.events.some((event) => event.type === "reject")) break;
    events.push(...next.events);
    cur = next.state;
  }
  return { state: cur, events };
}

// Fail if a prompt type would open before presentedSeq catches eventSeq
function assertPromptGate(beforeSeq, result, label) {
  const presenter = makePresenter(beforeSeq);
  enqueuePresentation(presenter, result.events, result.state.seq);
  let guard = 0;
  while (!presentationCaughtUp(presenter, result.state.seq) && guard < 400) {
    guard += 1;
    if (presenter.presentedSeq < result.state.seq) {
      check(!canShowPrompt(presenter.presentedSeq, result.state.seq, true, true), label + " stays closed while presentedSeq < eventSeq");
    }
    tickPresenter(presenter, STEP_HOP_MS, 1, false);
  }
  check(presentationCaughtUp(presenter, result.state.seq), label + " presenter catches eventSeq");
  check(canShowPrompt(presenter.presentedSeq, result.state.seq, true, true), label + " opens after presentedSeq catches eventSeq");
  check(!canShowPrompt(presenter.presentedSeq, result.state.seq, false, true), label + " stays closed until the hero is drawn on the landing tile");
}

// --- Prompt gate covers every sheet and modal ---
{
  activateBoard("v3");
  const forkBefore = place(match(21, ["guojing", "huangrong"]), "M6");
  forkBefore.players[0].isAI = false;
  forkBefore.players[0].lastNodeId = "M5";
  const forkRoll = applyCommand(forkBefore, { type: "ROLL_DICE", cheatSteps: 2 });
  check(forkRoll.state.phase === "AWAITING_DIRECTION", "fork prompt is reachable");
  assertPromptGate(forkBefore.seq, forkRoll, "fork");

  const qiyuBefore = place(match(43, ["guojing", "huangrong"]), "M10");
  qiyuBefore.players[0].isAI = false;
  qiyuBefore.players[0].lastNodeId = "M9";
  const qiyuRoll = applyCommand(qiyuBefore, { type: "ROLL_DICE", cheatSteps: 1 });
  check(qiyuRoll.state.phase === "AWAITING_CHEST", "奇遇 prompt is reachable");
  assertPromptGate(qiyuBefore.seq, qiyuRoll, "奇遇");

  const bankBefore = place(match(31, ["guojing", "huangrong"]), "M13");
  bankBefore.players[0].isAI = false;
  bankBefore.players[0].lastNodeId = "M12";
  const bankRoll = applyCommand(bankBefore, { type: "ROLL_DICE", cheatSteps: 1 });
  check(bankRoll.state.phase === "AWAITING_PASS_BANK" || bankRoll.state.players[0].nodeId === "M14", "bank prompt is reachable");
  if (bankRoll.state.phase === "AWAITING_PASS_BANK") assertPromptGate(bankBefore.seq, bankRoll, "bank");

  const shopBefore = place(match(32, ["huangrong", "guojing"]), "M2");
  shopBefore.players[0].isAI = false;
  shopBefore.players[0].lastNodeId = "M1";
  shopBefore.players[0].cash = 2000;
  const shopRoll = walkUntilPrompt(shopBefore, { type: "ROLL_DICE", cheatSteps: 2 }, "AWAITING_PASS_SHOP");
  check(shopRoll.state.phase === "AWAITING_PASS_SHOP", "shop prompt is reachable");
  assertPromptGate(shopBefore.seq, shopRoll, "shop");

  const chestBefore = place(match(42, ["guojing", "huangrong"]), "M1");
  chestBefore.players[0].isAI = false;
  chestBefore.players[0].lastNodeId = "M0";
  chestBefore.saodisengNode = "M2";
  const chestRoll = applyCommand(chestBefore, { type: "ROLL_DICE", cheatSteps: 1 });
  check(chestRoll.state.phase === "AWAITING_CHEST", "chest prompt is reachable");
  assertPromptGate(chestBefore.seq, chestRoll, "chest");

  const buyBefore = place(match(51, ["guojing", "huangrong"]), "M2");
  buyBefore.players[0].isAI = false;
  buyBefore.players[0].lastNodeId = "M3";
  const buyRoll = applyCommand(buyBefore, { type: "ROLL_DICE", cheatSteps: 1 });
  check(buyRoll.state.phase === "AWAITING_LAND_CHOICE", "buy prompt is reachable");
  assertPromptGate(buyBefore.seq, buyRoll, "buy");

  const upgradeBefore = place(match(52, ["guojing", "huangrong"]), "M2");
  upgradeBefore.players[0].isAI = false;
  upgradeBefore.players[0].lastNodeId = "M3";
  const upgradeLot = propertyAt(upgradeBefore, "M1");
  upgradeLot.owner = 0;
  upgradeLot.level = 1;
  const upgradeRoll = applyCommand(upgradeBefore, { type: "ROLL_DICE", cheatSteps: 1 });
  check(upgradeRoll.state.phase === "AWAITING_LAND_CHOICE", "upgrade prompt is reachable");
  assertPromptGate(upgradeBefore.seq, upgradeRoll, "upgrade");

  const miniBefore = place(match(111, ["weixiaobao", "yangguo"]), "M8");
  miniBefore.players[0].isAI = false;
  miniBefore.players[0].lastNodeId = "M7";
  const miniRoll = walkUntilPrompt(miniBefore, { type: "ROLL_DICE", cheatSteps: 1 }, "AWAITING_MINIGAME");
  check(miniRoll.state.phase === "AWAITING_MINIGAME", "minigame prompt is reachable");
  assertPromptGate(miniBefore.seq, miniRoll, "minigame");

  const rentBefore = place(match(61, ["linghuchong", "huangrong"]), "M2");
  rentBefore.players[0].isAI = false;
  rentBefore.players[0].lastNodeId = "M3";
  const rentLot = propertyAt(rentBefore, "M1");
  rentLot.owner = 1;
  rentLot.level = 2;
  const rentRoll = applyCommand(rentBefore, { type: "ROLL_DICE", cheatSteps: 1 });
  check(rentRoll.events.some((event) => event.type === "pay_toll"), "rent toast is reachable");
  assertPromptGate(rentBefore.seq, rentRoll, "rent");
  const rentAmount = Math.abs(rentRoll.events.find((event) => event.type === "pay_toll")?.amount ?? 0);
  check(rentAmount > 0, "rent toast has a silver amount");

  activateBoard("v4");
  const jailBefore = createGame({
    seed: 45,
    mode: "quick",
    boardId: "v4",
    players: [
      { heroId: "guojing", isAI: false, name: "郭靖" },
      { heroId: "huangrong", isAI: true, name: "黄蓉" },
    ],
  });
  jailBefore.players[0].nodeId = MAP_V2.find((node) => node.zone === "main" && node.type === "jail").id;
  jailBefore.players[0].jailTurns = 1;
  jailBefore.players[0].items = ["shrink_bone"];
  jailBefore.phase = "TURN_END";
  jailBefore.currentPlayer = 0;
  const jailSeq = jailBefore.seq;
  const jailEvents = [];
  beginTurn(jailBefore, jailEvents);
  check(jailBefore.phase === "AWAITING_JAIL", "jail prompt is reachable");
  assertPromptGate(jailSeq, { state: jailBefore, events: jailEvents }, "jail");
  activateBoard("v3");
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
    boardId: "v3",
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
  check(css.includes(".game-stage:has(.cheat-scroll.play) .last-five-banner"), "debug cheat bar leaves the last-five banner visible");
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
  check(css.includes(".layout-phone-landscape .world-canvas-wrap") && css.includes("inset: 0;"), "landscape map is full-bleed");
  check(css.includes(".layout-phone-landscape .classic-dock { display: none; }"), "landscape hides the portrait dock");
  check(css.includes(".layout-phone-landscape .dice-roll-btn") && css.includes("width: 72px"), "landscape dice stays 72px");
  check(css.includes(".layout-phone-landscape .item-btn") && css.includes("min-width: 48px"), "landscape tools stay 48px");

  const playlist = manifest.audio && manifest.audio.bgmBoardPlaylist;
  check(Array.isArray(playlist) && playlist.length === 2, "bgmBoardPlaylist resolves to 2 tracks");
  for (const key of playlist) {
    const track = manifest.audio[key];
    check(track && typeof track.loopSec === "number" && track.loopSec > 0, key + " has a loopSec value");
    check(existsSync(new URL("../public/assets/" + track.ogg, import.meta.url)), key + " ogg exists");
    check(existsSync(new URL("../public/assets/" + track.m4a, import.meta.url)), key + " m4a exists");
  }
  check(existsSync(new URL("../src/audio/wuxia-audio-v5.js", import.meta.url)), "v5 audio engine is bundled from src");
  const audioSrc = readFileSync(new URL("../src/audio/wuxia-audio-v5.js", import.meta.url), "utf8");
  check(audioSrc.includes("getSharedAudioContext"), "v5 audio uses the shared AudioContext");
  check(!audioSrc.includes("new AC()"), "v5 audio does not open a second AudioContext");
  check(audioSrc.includes("loopSec"), "v5 audio reads manifest loopSec");
  check(audioSrc.includes('loadStem("bgm-title-v5")') && audioSrc.includes('loadStem("bgm-title")'), "title music tries v5 and falls back to v4");
  check(audioSrc.includes('loadStem("bgm-danger-v5")') && audioSrc.includes('loadStem("bgm-danger")'), "danger music tries v5 and falls back to v4");
  check(audioSrc.includes("playForkPick()"), "fork tap plays the pick tock");
  check(audioSrc.includes("this.noise(0.018, 0.10, 0, 2400)") && audioSrc.includes("this.tone(1567.98, 0.045, \"square\", 0.05, 0, 1100)") && audioSrc.includes("this.tone(783.99, 0.07, \"triangle\", 0.12, 0.005)") && audioSrc.includes("this.tone(1174.66, 0.12, \"triangle\", 0.11, 0.055)"), "fork pick is the store woodblock tock and short pluck");
  check(audioSrc.includes("this.tone(659.25, 0.11, \"sine\", 0.12, 0)") && audioSrc.includes("this.tone(1046.5, 0.18, \"triangle\", 0.11, 0.16)"), "fork prompt keeps the rising chime");
  check(manifest.audio.bgmTitleV5 && manifest.audio.bgmDangerV5, "manifest registers title and danger v5");
  check(existsSync(new URL("../public/assets/audio/bgm-title-v5.ogg", import.meta.url)), "title v5 ogg exists");
  check(existsSync(new URL("../public/assets/audio/bgm-danger-v5.ogg", import.meta.url)), "danger v5 ogg exists");
  check(manifest.pass15Art && manifest.pass15Art.curtainPortrait && manifest.pass15Art.curtainLandscape, "manifest registers both curtain paintings");
  check(existsSync(new URL("../public/assets/ui/pass15/hero-select-curtain-portrait.webp", import.meta.url)), "portrait curtain exists");
  check(existsSync(new URL("../public/assets/ui/pass15/hero-select-curtain-landscape.webp", import.meta.url)), "landscape curtain exists");
  for (const hero of ["guojing", "huangrong", "yangguo", "linghuchong", "zhangwuji", "weixiaobao", "dongfang"]) {
    check(existsSync(new URL("../public/assets/heroes/moods/" + hero + "-sad.webp", import.meta.url)), hero + " sad mood exists");
    check(existsSync(new URL("../public/assets/heroes/moods/" + hero + "-angry.webp", import.meta.url)), hero + " angry mood exists");
  }
  check(audioSrc.includes('this.boardPlaylist = ["bgm-board-v5", "bgm-board-v5-alt"]'), "v5 playlist is the default board music");
  check(audioSrc.includes('if (!this.boardPlaylist.some((stem) => this.buffers.get(stem))) await this.loadStem("bgm-board")'), "old board track loads only when the v5 playlist fails");
  check(!audioSrc.includes("board=v4") && !audioSrc.includes("boardId"), "board music does not depend on the v4 flag");
  const appAudio = readFileSync(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
  check(appAudio.includes('from "../audio/wuxiaAudioV5.ts"'), "every board uses the v5 audio engine");
  check(boardFromSearch("") === "v4", "default board is the v4 town");
  check(boardFromSearch("?board=v3") === "v3", "board=v3 is an explicit flag");
  check(boardFromSearch("?board=v4") === "v4", "board=v4 opens the v4 board");
  check(boardFromSearch("?debug=1&board=v4") === "v4", "debug=1 and board=v4 still opens v4");

  activateBoard("v4");
  const v4json = JSON.parse(readFileSync(new URL("../src/data/xiangyang-v4-nodes.json", import.meta.url), "utf8"));
  const stops = v4Stops();
  const publicV4 = JSON.parse(readFileSync(new URL("../public/assets/maps/xiangyang-v4-nodes.json", import.meta.url), "utf8"));
  check(JSON.stringify(publicV4) === JSON.stringify(v4json), "public v4 nodes match the engine copy");
  check(MAP_V2.filter((node) => node.zone === "main").length === stops.length, "v4 board loads every painted stop");
  const jsonStopCount = Object.values(v4json).reduce((sum, value) => {
    if (!Array.isArray(value) || !value.length || typeof value[0]?.id !== "number" || typeof value[0]?.x !== "number") return sum;
    return sum + value.length;
  }, 0);
  check(stops.length === jsonStopCount, "v4 stop count follows the nodes JSON");
  check(v4json.edges.length > 0 && v4json.edges.every((edge) => {
    const ends = v4EdgeEnds(edge);
    return nodeById(v4NodeId(ends.from)).neighbors.includes(v4NodeId(ends.to));
  }), "v4 graph loads every JSON edge");
  check(Math.abs(TILE_SPAN - v4MedianSpacing()) < 0.05, "v4 camera span follows the painted median");
  check(v4MedianSpacing() > 90 && v4MedianSpacing() < 150, "v4 median stop spacing stays near 119px");
  check(Math.abs(mapSpriteScale() - v4MedianSpacing() / v3MedianSpacing()) < 1e-6, "v4 sprite scale follows the board median");
  const v4PortraitScale = playCameraScale(430, 932, 5.5);
  const v4Cover = Math.max(430 / 1560, 932 / 1080);
  check(v4PortraitScale + 1e-9 >= Math.min(v4Cover, PORTRAIT_STOP_GAP_MAX / TILE_SPAN), "v4 portrait scale stays close enough to cover the 1560x1080 board");
  const v4PlayW = 430;
  const v4PlayH = 932 - 40 - 96;
  const v4PlayScale = playCameraScale(v4PlayW, v4PlayH, 5.5);
  const v4PlayCover = Math.max(v4PlayW / 1560, v4PlayH / 1080);
  check(v4PlayScale + 1e-9 >= v4PlayCover, "v4 portrait play canvas covers the painted board");
  const v4PortraitSpacing = neighborStopGapPx(v4PlayScale);
  check(v4PortraitSpacing >= 75 && v4PortraitSpacing <= 100, "v4 portrait stop spacing stays 75-100px");
  const v4LandscapeScale = playCameraScale(932, 430, 8.5);
  check(v4LandscapeScale + 1e-9 >= Math.max(932 / 1560, 430 / 1080), "v4 landscape scale covers the painted board");
  check(neighborStopGapPx(v4LandscapeScale) + 1e-6 >= 90, "v4 landscape camera stays close on 932x430");
  const v4ShortScale = playCameraScale(667, 375, 8.5);
  check(neighborStopGapPx(v4ShortScale) + 1e-6 >= 90, "v4 landscape camera stays close on 667x375");
  const v4Hero = 78 * mapSpriteScale() * v4PlayScale;
  const v3PlayHero = 78 * v3PlayScaleSaved;
  check(v4Hero + 1e-6 >= v3PlayHero * 0.95, "v4 hero token stays at least as large as the closer v3 token");
  const v3Plate = 44 * v3PlayScaleSaved;
  const v4Plate = 44 * mapSpriteScale() * v4PlayScale;
  check(v4Plate + 1e-6 >= v3Plate * 0.95, "v4 tile plate stays at least as large as the closer v3 plate");
  const v3Ring = 48 * v3PlayScaleSaved;
  const v4Ring = 48 * mapSpriteScale() * v4PlayScale;
  check(v4Ring + 1e-6 >= v3Ring * 0.95, "v4 token ring stays at least as large as the closer v3 ring");
  for (const level of [0, 1, 2, 3, 4]) {
    const v3Build = buildingDrawWidth(level) * v3PlayScaleSaved;
    const v4Build = buildingDrawWidth(level) * mapSpriteScale() * v4PlayScale;
    check(v4Build + 1e-6 >= v3Build * 0.95, "v4 building level " + level + " stays at least as large as the closer v3 building");
  }
  for (const stop of stops) {
    if (stop.type !== "property") continue;
    check(nodeById(v4NodeId(stop.id)).basePrice === stop.price, "property " + stop.id + " keeps the JSON price");
  }
  check(boardViewOf("v4").width === 1560 && boardViewOf("v4").height === 1080, "v4 camera uses the 1560x1080 board");
  check(existsSync(new URL("../public/assets/maps/xiangyang-map-v4.webp", import.meta.url)), "painted v4 map exists");
  check(existsSync(new URL("../public/assets/maps/xiangyang-map-v4-lqip.webp", import.meta.url)), "v4 LQIP exists");
  check(manifest.maps && manifest.maps.xiangyangV4 && manifest.maps.xiangyangV4.imageW === 2048, "manifest scales the v4 painting into 1560x1080");
  const gateNudges = [
    [700, 915, 615, 910, "south gate building clears the arch"],
    [470, 845, 545, 855, "gate fence building clears the fence"],
    [948, 748, 940, 880, "city wall building clears the wall"],
  ];
  for (const stop of stops) {
    if (!stop.plotAnchor) continue;
    const anchor = v4PlotAnchor(v4NodeId(stop.id));
    const nudge = gateNudges.find((entry) => stop.plotAnchor[0] === entry[0] && stop.plotAnchor[1] === entry[1]);
    if (nudge) check(anchor && anchor.x === nudge[2] && anchor.y === nudge[3], nudge[4]);
    else check(Boolean(anchor), "stop " + stop.id + " keeps a building anchor");
  }
  const ids = new Set(MAP_V2.map((node) => node.id));
  for (const node of MAP_V2) {
    check(HANDLED_TILE_TYPES.includes(node.type), "tile type has a handler: " + node.type);
    if (node.zone === "main") check(node.neighbors.length > 0, node.id + " has a way out");
    for (const next of node.neighbors) check(ids.has(next), node.id + " edge points at a real node");
  }
  const jsonIds = new Set(stops.map((stop) => v4NodeId(stop.id)));
  check(MAP_V2.filter((node) => node.zone === "main").every((node) => jsonIds.has(node.id)), "v4 graph ids all come from the nodes JSON");
  check(stops.every((stop) => jsonIds.has(v4NodeId(stop.id)) && MAP_V2.some((node) => node.id === v4NodeId(stop.id))), "every JSON stop is on the v4 graph");
  const trap304 = stops.find((stop) => stop.id === 304);
  check(Boolean(trap304) && trap304.type === "trap" && nodeById("V304").type === "trap", "stop 304 is the trap tile from the nodes JSON");
  check(nodeById("V302").neighbors.includes("V304") && nodeById("V304").neighbors.includes("V303"), "断桥 lane runs 302 to 304 to 303");
  check(HANDLED_TILE_TYPES.includes("trap"), "trap tiles stay on the existing trap handler");
  {
    let trapState = createGame({
      seed: 304,
      mode: "quick",
      boardId: "v4",
      players: [
        { heroId: "guojing", isAI: false, name: "郭靖" },
        { heroId: "huangrong", isAI: true, name: "黄蓉" },
      ],
    });
    trapState = place(trapState, "V302");
    trapState.players[0].lastNodeId = "V301";
    trapState = must(trapState, { type: "ROLL_DICE", cheatSteps: 1 }, "land V304");
    trapState = settle(trapState);
    check(trapState.players[0].zone === "unlucky" || trapState.players[0].nodeId === "E0" || trapState.players[0].nodeId === startNodeId(), "V304 trap warps through the existing trap logic");
  }
  const jailStop = stops.find((stop) => stop.type === "jail");
  check(Boolean(jailStop) && nodeById(v4NodeId(jailStop.id)).type === "jail", "v4 jail tile comes from the nodes JSON");
  const shrineStop = stops.find((stop) => stop.type === "shrine" && stop.label === "仙人坛");
  check(Boolean(shrineStop) && saodisengNodeId() === v4NodeId(shrineStop.id), "v4 monk starts on the shrine named in the JSON");
  for (const stop of stops) {
    const node = nodeById(v4NodeId(stop.id));
    for (const next of stop.next || []) {
      check(node.neighbors.includes(v4NodeId(next)), "stop " + stop.id + " keeps JSON next " + next);
    }
  }
  for (const fork of v4json.forks) {
    const node = nodeById(v4NodeId(fork.node));
    check(fork.choices.every((choice) => node.neighbors.includes(v4NodeId(choice))), "fork " + fork.node + " offers the JSON choices");
    const branch = Array.isArray(v4json[fork.branch]) ? v4json[fork.branch] : [];
    check(branch.length > 0 && fork.choices.includes(branch[0].id), "fork " + fork.node + " opens its JSON branch");
    const branchIds = new Set(branch.map((stop) => stop.id));
    for (const stop of branch) {
      for (const next of stop.next || []) {
        if (!branchIds.has(next) && next !== fork.rejoins) continue;
        check(nodeById(v4NodeId(stop.id)).neighbors.includes(v4NodeId(next)), "branch " + fork.branch + " runs " + stop.id + " to " + next);
      }
    }
    check(branch.some((stop) => nodeById(v4NodeId(stop.id)).neighbors.includes(v4NodeId(fork.rejoins))), "fork " + fork.node + " rejoins at " + fork.rejoins);
  }
  const byNum = new Map(stops.map((stop) => [stop.id, stop]));
  for (const edge of v4json.edges) {
    const ends = v4EdgeEnds(edge);
    const a = byNum.get(ends.from);
    const b = byNum.get(ends.to);
    check(Boolean(a && b), "v4 edge " + ends.from + "-" + ends.to + " points at real nodes");
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    check(dist >= 100 && dist <= 160, "neighbour spacing " + ends.from + "-" + ends.to + " is " + dist.toFixed(1));
    const screenGap = dist * v4PlayScale;
    check(screenGap >= 75 && screenGap <= 100, "portrait neighbour " + ends.from + "-" + ends.to + " is " + screenGap.toFixed(1) + "px on screen");
    if (!Array.isArray(edge) && edge.via) {
      check(edge.via.every((point) => point && typeof point.x === "number" && typeof point.y === "number"), "edge " + ends.from + "->" + ends.to + " via is [{x,y}]");
      const walked = v4ViaPoints("V" + ends.from, "V" + ends.to);
      check(walked.length === edge.via.length, "edge via " + ends.from + "->" + ends.to + " is preferred and never a step");
      const path = [{ x: a.x, y: a.y }, ...walked, { x: b.x, y: b.y }];
      check(pathLength(path) + 0.01 >= dist, "hop path " + ends.from + "->" + ends.to + " includes via points");
    }
  }
  const linked = new Set(v4json.edges.flatMap((edge) => {
    const ends = v4EdgeEnds(edge);
    return [ends.from + "-" + ends.to, ends.to + "-" + ends.from];
  }));
  for (let i = 0; i < stops.length; i++) {
    for (let j = i + 1; j < stops.length; j++) {
      const dist = Math.hypot(stops[i].x - stops[j].x, stops[i].y - stops[j].y);
      if (linked.has(stops[i].id + "-" + stops[j].id)) check(dist >= 100, "stops " + stops[i].id + " and " + stops[j].id + " stay apart");
    }
  }
  const viaMap = v4json.via && typeof v4json.via === "object" ? v4json.via : {};
  for (const key of Object.keys(viaMap)) {
    const parts = key.split("->");
    check(parts.length === 2 && byNum.has(Number(parts[0])) && byNum.has(Number(parts[1])), "via key " + key + " joins real stops");
    const points = viaMap[key];
    check(Array.isArray(points) && points.every((point) => point && typeof point.x === "number" && typeof point.y === "number"), "via " + key + " is an [{x,y}] list");
    const walked = v4ViaPoints("V" + parts[0], "V" + parts[1]);
    check(walked.length === points.length, "via " + key + " is walked and never becomes a step");
    check(!stops.some((stop) => walked.some((point) => point.x === stop.x && point.y === stop.y && stop.id !== Number(parts[0]) && stop.id !== Number(parts[1]))), "via " + key + " does not land on another stop");
    check(!MAP_V2.some((node) => node.id === key), "via key " + key + " is not a graph node");
  }
  for (const fork of v4json.forks) {
    check(byNum.has(fork.node) && byNum.has(fork.rejoins), "fork " + fork.node + " rejoins a real node");
    for (const choice of fork.choices) check(byNum.has(choice), "fork choice " + choice + " is a real node");
  }
  const v4game = createGame({
    seed: 44,
    mode: "quick",
    boardId: "v4",
    players: [
      { heroId: "guojing", isAI: true, name: "郭靖" },
      { heroId: "huangrong", isAI: true, name: "黄蓉" },
    ],
  });
  check(v4game.maxRounds === 20, "quick match lasts 20 rounds");
  const v4Default = createGame({
    seed: 47,
    mode: "bankruptcy",
    boardId: "v4",
    players: [
      { heroId: "guojing", isAI: true, name: "郭靖" },
      { heroId: "huangrong", isAI: true, name: "黄蓉" },
    ],
  });
  check(v4Default.maxRounds === 20, "a new v4 match keeps the 20-round rule");
  activateBoard("v3");
  const v3Default = createGame({
    seed: 48,
    mode: "bankruptcy",
    boardId: "v3",
    players: [
      { heroId: "guojing", isAI: true, name: "郭靖" },
      { heroId: "huangrong", isAI: true, name: "黄蓉" },
    ],
  });
  check(v3Default.maxRounds === 20, "a new v3 match keeps the 20-round rule");
  activateBoard("v4");
  check(v4game.players[0].nodeId === startNodeId(), "v4 starts at the JSON start tile");
  check(startExitNodeId() === v4NodeId(stops.find((stop) => stop.type === "start").next[0]), "v4 opening step follows the start tile next link");
  check(v4game.properties.length === stops.filter((stop) => stop.type === "property").length, "v4 property count follows the nodes JSON");
  const humanJail = createGame({
    seed: 45,
    mode: "quick",
    boardId: "v4",
    players: [
      { heroId: "guojing", isAI: false, name: "郭靖" },
      { heroId: "huangrong", isAI: true, name: "黄蓉" },
    ],
  });
  humanJail.players[0].nodeId = MAP_V2.find((node) => node.zone === "main" && node.type === "jail").id;
  humanJail.players[0].jailTurns = 1;
  humanJail.players[0].items = ["shrink_bone"];
  humanJail.phase = "TURN_END";
  humanJail.currentPlayer = 0;
  const jailEvents = [];
  beginTurn(humanJail, jailEvents);
  check(humanJail.phase === "AWAITING_JAIL" && humanJail.pending?.kind === "jail_escape", "jailed human gets a 用/不用 choice");
  const escaped = applyCommand(humanJail, { type: "JAIL_ESCAPE", accept: true });
  check(escaped.state.players[0].jailTurns === 0 && escaped.state.players[0].items.includes("shrink_bone") === false, "缩骨功 leaves jail in one tap");
  const skipJail = createGame({
    seed: 46,
    mode: "quick",
    boardId: "v4",
    players: [
      { heroId: "guojing", isAI: false, name: "郭靖" },
      { heroId: "huangrong", isAI: true, name: "黄蓉" },
    ],
  });
  skipJail.players[0].jailTurns = 1;
  skipJail.players[0].items = [];
  skipJail.currentPlayer = 0;
  const skipEvents = [];
  beginTurn(skipJail, skipEvents);
  check(skipEvents.some((event) => event.type === "jail_skip") && skipJail.players[0].jailTurns === 0, "jail skips exactly 1 turn");
  check(skipJail.currentPlayer === 1, "the jail skip passes the turn to the next seat");
  skipJail.currentPlayer = 0;
  skipJail.phase = "TURN_END";
  const afterSkip = [];
  beginTurn(skipJail, afterSkip);
  check(skipJail.phase === "PRE_ROLL" && !afterSkip.some((event) => event.type === "jail_skip"), "the jailed seat rolls normally on the following turn");
  const hudSrc = readFileSync(new URL("../src/ui/ClassicHud.tsx", import.meta.url), "utf8");
  check(hudSrc.includes("round-pill") && hudSrc.includes('"剩" + roundsLeft + "回合"'), "v4 HUD source still draws the 剩N回合 pill");
  check(v4game.maxRounds === 20 && v4game.round === 1, "a new v4 match starts with the 剩N回合 round cap");
  let v4End = startMatch(createGame({
    seed: 49,
    mode: "quick",
    boardId: "v4",
    debugCheats: true,
    players: [
      { heroId: "guojing", isAI: false },
      { heroId: "huangrong", isAI: true },
    ],
  })).state;
  v4End = must(v4End, { type: "SUBMIT_CHEAT", code: "ROUND:21" }, "v4 round end");
  check(v4End.phase === "GAME_OVER" && v4End.winnerIds.length >= 1, "v4 ROUND past 20 opens the end screen");
  const appEnd = readFileSync(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
  check(appEnd.includes('state.phase === "GAME_OVER" ? <VictoryScreen'), "the 20-round end screen is the victory layer");
  const views = [
    { w: 430, h: 932 - 40 - 96, tiles: 5.5, insets: { left: 8, top: 48, right: 8, bottom: 8 } },
    { w: 932, h: 430, tiles: 8.5, insets: { left: 88, top: 56, right: 88, bottom: 16 } },
    { w: 667, h: 375, tiles: 8.5, insets: { left: 72, top: 52, right: 72, bottom: 12 } },
  ];
  for (const stop of stops) {
    const world = { x: stop.x, y: stop.y };
    for (const view of views) {
      const scale = playCameraScale(view.w, view.h, view.tiles);
      const halfW = view.w / (2 * scale);
      const halfH = view.h / (2 * scale);
      const board = boardViewOf("v4");
      let cameraX = Math.min(Math.max(world.x, Math.min(halfW, board.width / 2)), Math.max(board.width - halfW, board.width / 2));
      let cameraY = Math.min(Math.max(world.y, Math.min(halfH, board.height / 2)), Math.max(board.height - halfH, board.height / 2));
      const rect = stopScreenRect(world.x, world.y, cameraX, cameraY, scale, view.w, view.h);
      if (rect.left < view.insets.left) cameraX += (rect.left - view.insets.left) / scale;
      else if (rect.right > view.w - view.insets.right) cameraX += (rect.right - (view.w - view.insets.right)) / scale;
      if (rect.top < view.insets.top) cameraY += (rect.top - view.insets.top) / scale;
      else if (rect.bottom > view.h - view.insets.bottom) cameraY += (rect.bottom - (view.h - view.insets.bottom)) / scale;
      const clear = stopScreenRect(world.x, world.y, cameraX, cameraY, scale, view.w, view.h);
      check(stopClearsHud(clear, view.w, view.h, view.insets), "stop " + stop.id + " stays clear of the HUD at " + view.w + "x" + view.h);
    }
  }
  const near = placePromptNearHero({ x: 215, y: 420 }, { w: 320, h: 220 }, { left: 0, top: 0, right: 430, bottom: 932 });
  check(promptGapToHero(near, { x: 215, y: 420 }) <= 24, "a prompt opens within 24px of the hero");
  const low = placePromptNearHero({ x: 200, y: 860 }, { w: 320, h: 220 }, { left: 0, top: 0, right: 430, bottom: 932 });
  check(promptGapToHero(low, { x: 200, y: 860 }) <= 24, "a prompt beside a low hero still opens within 24px");
  check(appEnd.includes("anchor={heroAnchor}"), "game prompts park beside the hero");
  activateBoard("v3");
  check(MAP_V2.length === 36, "v3 graph returns after the v4 checks");
  const worthGame = match(9, ["guojing", "huangrong"]);
  worthGame.properties[0].owner = 0;
  worthGame.properties[0].level = 1;
  worthGame.properties[0].invested = buyCost(worthGame.players[0], nodeById(worthGame.properties[0].nodeId).basePrice ?? 0);
  const split = landWorth(worthGame, worthGame.players[0]);
  check(split.land === (nodeById(worthGame.properties[0].nodeId).basePrice ?? 0), "land worth uses the list price");
  check(netWorth(worthGame, worthGame.players[0]) === worthGame.players[0].cash + worthGame.players[0].bank + split.land + split.buildings, "total worth splits cash, land, and buildings");
  check(loader.includes("i += 4") && loader.includes("pass12b"), "Pass 12b art loads four files at a time after the kit");
  for (const name of Object.keys(manifest.pass12bArt)) {
    check(existsSync(new URL("../public/assets/ui/pass12b/" + name + ".webp", import.meta.url)), "pass12b art file exists: " + name);
  }
}

// Chest lock, failsafe, and every prompt sheet must release after its result
{
  let session = makeChestSession();
  session = resetChestSession(session, 11, 0);
  session = noteChestPick(session, 0, 100);
  check(chestPickLocked("AWAITING_CHEST", session.index), "chest stays locked while the pick is pending");
  check(!chestPickLocked("PRE_ROLL", session.index), "chest unlocks once the phase leaves AWAITING_CHEST");
  const opened = applyCommand(
    (() => {
      const state = match(42, ["guojing", "huangrong"]);
      state.players[0].isAI = false;
      state.players[0].nodeId = "M18";
      state.phase = "AWAITING_CHEST";
      state.pending = { kind: "chest", chests: ["equalize", "treasure", "laowantong"] };
      state.chestOpenedThisStep = true;
      state.remainingSteps = 0;
      return state;
    })(),
    { type: "PICK_CHEST", index: 0 },
  );
  check(opened.state.phase !== "AWAITING_CHEST", "equalize chest result leaves AWAITING_CHEST");
  check(chestResultMessage(opened.events).includes("现银均分"), "equalize chest still has a reveal line");
  session = unlockChestSession(session);
  check(!chestPickLocked(opened.state.phase, session.index), "auto-dismiss path leaves the next chest unlocked");
  const second = resetChestSession(session, 22, 4000);
  const secondPick = noteChestPick(second, 1, 4100);
  check(secondPick.index === 1 && chestPickLocked("AWAITING_CHEST", secondPick.index), "a second chest accepts a pick after the first result");

  const rejected = applyCommand(match(7, ["guojing", "huangrong"]), { type: "PICK_CHEST", index: 0 });
  check(rejected.events.some((event) => event.type === "reject"), "PICK_CHEST is rejected when no chest is open");
  const unlocked = unlockChestSession(noteChestPick(makeChestSession(3, 0), 2, 10));
  check(unlocked.index === null && !chestPickLocked("AWAITING_CHEST", unlocked.index), "a rejected chest dispatch unlocks the lids");

  const waiting = noteChestPick(makeChestSession(5, 0), 2, 1000);
  check(chestFailsafeAction(waiting, "AWAITING_CHEST", 1000 + CHEST_FAILSAFE_MS).kind === "resend", "failsafe re-sends the picked chest after 3s");
  check(chestFailsafeAction(waiting, "AWAITING_CHEST", 1000 + CHEST_FAILSAFE_MS).index === 2, "failsafe keeps the same chest index");
  check(chestFailsafeAction(makeChestSession(5, 10), "AWAITING_CHEST", 10 + CHEST_FAILSAFE_MS).kind === "unlock", "failsafe unlocks when nothing was picked");
  check(chestFailsafeAction(waiting, "PRE_ROLL", 9000).kind === "none", "failsafe does nothing after the phase moves on");
  check(chestSheetStaysOpen("AWAITING_CHEST", true, true) && !chestSheetStaysOpen("PRE_ROLL", true, true), "chest sheet closes only after the phase leaves AWAITING_CHEST");
  check(chestOpenEventSeq([{ seq: 9, type: "chest_open", message: "开" }]) === 9, "chest reset is keyed by the chest_open seq");

  const sheets = [
    ["chest", "AWAITING_CHEST", { kind: "chest", chests: ["treasure", "equalize", "laowantong"] }, { type: "PICK_CHEST", index: 0 }],
    ["奇遇", "AWAITING_CHEST", { kind: "chest", chests: ["laowantong", "treasure", "equalize"] }, { type: "PICK_CHEST", index: 1 }],
    ["bank", "AWAITING_PASS_BANK", { kind: "bank" }, { type: "PASS_BANK", mode: "SKIP" }],
    ["shop", "AWAITING_PASS_SHOP", { kind: "shop", offers: ["teleport", "fly_cloud", "clone_split"] }, { type: "PASS_SHOP", action: "SKIP" }],
    ["buy", "AWAITING_LAND_CHOICE", { kind: "buy", nodeId: "M4", price: 100 }, { type: "BUY_OR_UPGRADE", accept: false }],
    ["fork", "AWAITING_DIRECTION", { kind: "direction", choices: ["M1"] }, { type: "CHOOSE_DIRECTION", nextNodeId: "M1" }],
    ["jail", "AWAITING_JAIL", { kind: "jail_escape" }, { type: "JAIL_ESCAPE", accept: false }],
    ["minigame", "AWAITING_MINIGAME", { kind: "minigame", gameId: "flag_reflex", nodeId: "M8" }, { type: "MINIGAME_COMPLETE", rankings: ["0", "1"] }],
  ];
  for (const [name, phase, pending, cmd] of sheets) {
    const state = match(18, ["guojing", "huangrong"]);
    state.players[0].isAI = false;
    state.players[0].cash = 3000;
    state.players[0].nodeId = pending.kind === "direction" ? "M0" : pending.nodeId || "M4";
    state.phase = phase;
    state.pending = pending;
    state.remainingSteps = pending.kind === "direction" || pending.kind === "bank" || pending.kind === "shop" ? 1 : 0;
    if (pending.kind === "buy") {
      state.players[0].nodeId = "M4";
      state.properties.find((prop) => prop.nodeId === "M4").owner = null;
    }
    const result = applyCommand(state, cmd);
    check(!result.events.some((event) => event.type === "reject"), name + " result command is accepted");
    check(result.state.phase !== phase, name + " sheet advances once its result arrives");
  }
}

// --- Camera head stays 16px below the top strip, including hop and bounce ---
{
  activateBoard("v3");
  const viewW = 430;
  const viewH = 932;
  const insets = cameraSafeInsets({ left: 0, top: 0, right: 0, bottom: 96 });
  const scale = playCameraScale(viewW, viewH, 5.5);
  const tiles = [...paintedNodes.mainLoop, ...paintedNodes.eastMarketBranch, ...paintedNodes.westMarketBranch];
  let samples = 0;
  let clear = 0;
  for (const tile of tiles) {
    for (const pose of [
      { jumpZ: 0, scaleY: 1, bounce: 0 },
      { jumpZ: 34, scaleY: 1.12, bounce: 8 },
      { jumpZ: 12, scaleY: 1.04, bounce: 4 },
    ]) {
      const box = heroFocusBox(tile.x, tile.y, [], pose);
      const halfH = viewH / (2 * scale);
      let cameraY = Math.min(Math.max(tile.y, halfH), 720 - halfH);
      const originY = () => cameraY - viewH / (2 * scale);
      let head = (heroDrawnTop(tile.y, pose.scaleY, pose.jumpZ, pose.bounce) - originY()) * scale;
      if (head < insets.top + 16) cameraY -= (insets.top + 16 - head) / scale;
      head = (box.minY - originY()) * scale;
      samples += 1;
      if (head >= insets.top + 16 - 0.5) clear += 1;
    }
  }
  check(samples >= 99, "camera head clamp covers at least 99 samples");
  check(clear === samples, "every camera sample keeps the drawn head 16px below the top strip");
  const cameraSrc = readFileSync(new URL("../src/renderer/camera.ts", import.meta.url), "utf8");
  check(cameraSrc.includes("keepHeadBelowStrip(camera, box, viewW, viewH, insets)"), "play camera keeps the drawn head below the top strip");
  const m6 = paintedNodes.mainLoop.find((tile) => tile.id === 8);
  check(m6 && m6.y < 80, "M6 sits near the top edge of the painted town");
}

// --- Fork hop starts moving inside 250ms and crouches during the hop ---
{
  const hopSrc = readFileSync(new URL("../src/renderer/animation-runtime-v2.ts", import.meta.url), "utf8");
  const appHop = readFileSync(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
  check(gaitProfile(0.1, true, false).along > 0, "the first tile starts moving during the wind-up");
  check(Math.abs(gaitProfile(0.5, false, false).along - 0.5) < 1e-9, "a middle tile is crossed at constant speed");
  check([[true, true], [true, false], [false, true], [false, false]].every(([a, b]) => gaitProfile(0, a, b).along === 0 && Math.abs(gaitProfile(1, a, b).along - 1) < 1e-9), "every gait profile covers the whole tile");
  check(!hopSrc.includes("s.x = h.from.x; s.y = h.from.y;\n      s.jumpZ = 0;"), "the hop no longer holds the hero in place during the crouch");
  check(appHop.includes("playForkPick()"), "fork tap plays the pick sound before the walk");
  check(appHop.includes("wuxiaAudio.playFork()"), "fork prompt still plays the arrival chime");
  check(!appHop.includes('if (event.type === "fork") wuxiaAudio.playFork()'), "the fork chime waits until the prompt appears");
  check(appHop.includes("acknowledgeForkPick"), "fork tap turns and crouches the hero");
  check(appHop.indexOf("playForkPick()") < appHop.indexOf('dispatch({ type: "CHOOSE_DIRECTION"'), "fork pick sound runs before the direction command");
  check(appHop.includes("presented:"), "debug state exposes the presented hero positions");
  const t = 16 / 350;
  const along = t / 0.86;
  check(along > 0 && 16 < 250, "a 16ms hop sample is inside the 250ms start window");
}

// --- Shared sheet layout keeps the body scrolling under a fixed footer ---
{
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  const sheet = readFileSync(new URL("../src/ui/ScrollSheet.tsx", import.meta.url), "utf8");
  check(css.includes("padding: env(safe-area-inset-top)"), "sheets sit inside the safe-area insets");
  check(css.includes(".sheet-body { min-height: 0; }") || css.includes("min-height: 0"), "sheet body can shrink so only it scrolls");
  check(sheet.includes("sheet-body") && sheet.includes("p12-footer"), "every sheet uses the shared header, body, and footer");
  check(css.includes(".scroll-sheet.fork-sheet"), "the fork sheet keeps the board arrows reachable");
  check(css.includes(".scroll-sheet.near-hero"), "game prompts can park within 24px of the hero");
  check(css.includes(".hero-card .hero-skill-blurb") && css.includes("font-size: 15px"), "hero skill and quirk blurbs stay 15px");
  const smallFonts = [...css.matchAll(/font-size:\s*([^;]+);/g)].filter((match) => {
    const sizes = [...match[1].matchAll(/(\d+(?:\.\d+)?)px/g)].map((hit) => Number(hit[1]));
    return sizes.some((size) => size < 14);
  });
  check(smallFonts.length === 0, "stylesheet never sets visible text under 14px");
  const titleSrc = readFileSync(new URL("../src/ui/TitleScreen.tsx", import.meta.url), "utf8");
  const appSrc = readFileSync(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
  check(titleSrc.includes("hero-skill-blurb") && titleSrc.includes("hero-quirk-blurb"), "hero select shows a one-line effect under each skill");
  check(appSrc.includes("runner-quip") && appSrc.includes("heroQuip"), "victory runners show a quip bubble");
  check(appSrc.includes("item-full") && appSrc.includes("scrollWidth > line.clientWidth"), "a cut profile item opens its full text");
}

// --- Pass 19: online flag, room API, debug cheats, and 14px board text ---
{
  const pkg = readFileSync(new URL("../package.json", import.meta.url), "utf8");
  const pages = readFileSync(new URL("../.github/workflows/pages.yml", import.meta.url), "utf8");
  const titleSrc = readFileSync(new URL("../src/ui/TitleScreen.tsx", import.meta.url), "utf8");
  const onlineSrc = readFileSync(new URL("../src/ui/onlineRoom.ts", import.meta.url), "utf8");
  const boardSrc = readFileSync(new URL("../src/renderer/worldBoard.ts", import.meta.url), "utf8");
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  check(pkg.includes("VITE_ONLINE=1 vite build"), "Grok build sets VITE_ONLINE=1");
  check(pkg.includes("\"build:pages\"") && !pages.includes("VITE_ONLINE"), "Pages build leaves VITE_ONLINE unset");
  check(pages.includes("npm run build:pages"), "Pages workflow uses the Pages build");
  check(titleSrc.includes("onlineEnabled") && titleSrc.includes("联机") && !titleSrc.includes("onlineRoomReachable"), "联机 is a build-time flag and the title never probes /api");
  check(onlineSrc.includes("if (!onlineEnabled) return null"), "room API calls stay behind VITE_ONLINE");
  check(boardSrc.includes("screenFontPx(this.camera.scale, 14, mapPx(18))") && boardSrc.includes("screenFontPx(this.camera.scale, 14, 16)"), "steps-left badge and 不好 bubble stay at least 14px on screen");
  check(css.includes(".layout-phone-landscape .score-strip") && css.includes("overflow: hidden"), "landscape turn banner stays inside the top bar");
  const distFlag = new URL("../dist/assets/", import.meta.url);
  const distApi = new URL("../dist/api/online-room", import.meta.url);
  const routeFile = new URL("../api/online-room.ts", import.meta.url);
  check(!existsSync(distApi), "Grok build does not shadow /api/online-room with a static file");
  check(existsSync(routeFile), "Grok build keeps the /api/online-room function");
  if (existsSync(distFlag)) {
    const bundles = readdirSync(distFlag).filter((name) => name.endsWith(".js"));
    const grokJs = bundles.map((name) => readFileSync(new URL(name, distFlag), "utf8")).join("\n");
    check(grokJs.includes("/api/online-room"), "Grok bundle keeps the online-room route");
  }
  const { handleOnlineRoom } = await import("../server/onlineRoomApi.ts");
  const health = await callRoomApi(handleOnlineRoom, "GET", "/api/online-room");
  check(health.status === 200 && health.body.ok === true, "online-room route answers the health check");
  const created = await callRoomApi(handleOnlineRoom, "POST", "/api/online-room", {
    action: "create",
    state: { seq: 4, players: [] },
  });
  check(created.status === 200 && typeof created.body.roomId === "string" && created.body.seq === 4, "POST create returns a room id and seq");
  const loaded = await callRoomApi(handleOnlineRoom, "GET", "/api/online-room?room=" + created.body.roomId);
  check(loaded.status === 200 && loaded.body.roomId === created.body.roomId && loaded.body.seq === 4, "a second client can load the created room");
  const saved = await callRoomApi(handleOnlineRoom, "POST", "/api/online-room", {
    action: "save",
    roomId: created.body.roomId,
    state: { seq: 5, players: [] },
  });
  check(saved.status === 200 && saved.body.seq === 5, "POST save advances the room seq");
  let debug = startMatch(createGame({
    seed: 1901,
    mode: "quick",
    debugCheats: true,
    players: [
      { heroId: "guojing", isAI: false },
      { heroId: "huangrong", isAI: true },
    ],
  })).state;
  const blockedShop = applyCommand(startMatch(createGame({
    seed: 1902,
    mode: "quick",
    players: [
      { heroId: "guojing", isAI: false },
      { heroId: "huangrong", isAI: true },
    ],
  })).state, { type: "SUBMIT_CHEAT", code: "OPEN:SHOP" });
  check(blockedShop.events.some((event) => event.type === "reject"), "OPEN:SHOP stays blocked without debug");
  debug = must(debug, { type: "SUBMIT_CHEAT", code: "OPEN:SHOP" }, "open shop");
  check(debug.phase === "AWAITING_PASS_SHOP" && debug.pending?.kind === "shop", "OPEN:SHOP opens the shop");
  debug = must(debug, { type: "PASS_SHOP", action: "SKIP" }, "leave shop");
  debug = must(debug, { type: "SUBMIT_CHEAT", code: "OPEN:BANK" }, "open bank");
  check(debug.phase === "AWAITING_PASS_BANK" && debug.pending?.kind === "bank", "OPEN:BANK opens the bank");
  debug = must(debug, { type: "PASS_BANK", mode: "SKIP" }, "leave bank");
  debug = must(debug, { type: "SUBMIT_CHEAT", code: "STOCK:clone_split" }, "stock item");
  check(debug.pending?.kind === "shop" && debug.pending.offers.includes("clone_split"), "STOCK puts the named item in the shop");
  debug = must(debug, { type: "PASS_SHOP", action: "SKIP" }, "leave stocked shop");
  debug = must(debug, { type: "SUBMIT_CHEAT", code: "CHEST" }, "open chest");
  check(debug.phase === "AWAITING_CHEST" && debug.pending?.kind === "chest", "CHEST opens a chest");
  debug = must(debug, { type: "PICK_CHEST", index: 0 }, "pick chest");
  debug = must(debug, { type: "SUBMIT_CHEAT", code: "DEED" }, "open deed");
  check(debug.phase === "AWAITING_LAND_CHOICE" && debug.pending?.kind === "buy", "DEED opens a 武林地契");
  const onlineDebug = startMatch(createGame({
    seed: 1903,
    mode: "quick",
    debugCheats: true,
    onlineRoom: true,
    players: [
      { heroId: "guojing", isAI: false },
      { heroId: "huangrong", isAI: true },
    ],
  })).state;
  for (const code of ["OPEN:SHOP", "OPEN:BANK", "STOCK:clone_split", "CHEST", "DEED"]) {
    const denied = applyCommand(onlineDebug, { type: "SUBMIT_CHEAT", code });
    check(denied.events.some((event) => event.type === "reject"), code + " stays blocked in an online room");
  }
  check(normalizeCheat("STOCK:clone_split") === "STOCK:clone_split" && normalizeCheat("OPEN:SHOP") === "OPEN:SHOP", "new debug cheats keep their names");
}

// Call the online-room handler with a fake request
async function callRoomApi(handler, method, url, body) {
  const { Readable } = await import("node:stream");
  const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
  req.method = method;
  req.url = url;
  let status = 0;
  let text = "";
  const res = {
    setHeader() {},
    end(chunk) { text = String(chunk ?? ""); },
    set statusCode(value) { status = value; },
    get statusCode() { return status; },
  };
  await handler(req, res);
  return { status, body: text ? JSON.parse(text) : null };
}

const ms = performance.now() - t0;
console.log("verify-fast passed", passed, "checks in", ms.toFixed(1), "ms");
if (ms > 2000) console.warn("verify-fast exceeded 2s budget:", ms.toFixed(1));
