// Checks for the 3D street map: layout, walking graph and camera maths. Run: node scripts/verify-town.mjs
import { V5_UNIT, v5Links, v5LotFacing, v5PlotAnchor, v5Stops, v5WorldPoint } from "../src/data/boardV5.ts";
import { boardFromSearch, boardIdFromSaved } from "../src/data/board.ts";
import { MAP_V2, applyCommand, chooseAiCommand, createGame, startMatch, weekdayLabel } from "../src/engine/index.ts";
import { forkOutcome } from "../src/engine/graph.ts";
import { cornerYaw, projectTown, screenDir, unprojectTown, yawForWalk } from "../src/renderer/town3d/projection.ts";
import { FIG_HEROES, figurineAllAssetUrls, figurineAssetUrls, figurineDir, figurineReactUrls, figurineWalkScale, pickFigurine } from "../src/renderer/figurineLook.ts";
import { existsSync } from "node:fs";

let checks = 0;
function check(ok, label) {
  checks += 1;
  if (!ok) {
    console.error("FAILED: " + label);
    process.exit(1);
  }
}

// The street map is the default, and older saves keep their own board
check(boardFromSearch("") === "v5", "a new match opens the street map");
check(boardFromSearch("?board=v4") === "v4" && boardFromSearch("?board=v3") === "v3", "older boards stay reachable");
check(boardIdFromSaved({ boardId: "v4" }) === "v4" && boardIdFromSaved({}) === "v3", "older saves keep their board");
check(figurineDir(0) === "s" && figurineDir(Math.PI / 2) === "e" && figurineDir(Math.PI) === "n" && figurineDir(-Math.PI / 2) === "w", "figurine stills follow camera-relative facing");
check(figurineDir(Math.PI / 4) === "se" && figurineDir(-Math.PI / 4) === "sw", "figurine diagonals sit between the cardinals");
check(pickFigurine("guojing", 0.2, true, 0.05, "s").walk && pickFigurine("guojing", 0.2, true, 0.05, "s").url.includes("guojing-walk-s-"), "a walk toward the viewer plays the south walk cycle");
check(pickFigurine("guojing", -Math.PI / 2, true, 0.05, "w").url.includes("guojing-walk-w-") && !pickFigurine("guojing", -Math.PI / 2, true, 0.05, "w").flip, "a leftward walk uses the west frames with no mirror");
check(pickFigurine("guojing", Math.PI, true, 0.05, "n").walk && pickFigurine("guojing", Math.PI, true, 0.05, "n").url.includes("guojing-walk-n-") && pickFigurine("guojing", Math.PI, true, 0.05, "n").bob === 0, "a walk away from the camera plays the north walk cycle");
check(pickFigurine("guojing", Math.PI / 4, true, 0.15, "se").url.includes("guojing-walk-se-1"), "walk frames advance at 10 fps");
check(!pickFigurine("guojing", 0, false, 1, "s").walk && pickFigurine("guojing", 0, false, 1, "s").url.includes("guojing-fig-s") && pickFigurine("guojing", 0, false, 1, "s").bob === 0, "standing still holds a still with no bob");
check(pickFigurine("huangrong", 0.2, true, 0.05, "s").url.includes("huangrong-walk-s-"), "every seated hero uses their own walk frames");
check(Math.abs(figurineWalkScale("s") * 418.5 - 429) < 0.01, "the south walk is scaled to the standing still");
check(Math.abs(figurineWalkScale("e", "weixiaobao") * 409.5 - 422) < 0.01, "each hero walk is scaled to that hero's standing still");
check(figurineAssetUrls("guojing").length === 168, "eight stills, sixty-four walk frames, and ninety-six reaction frames");
check(figurineReactUrls(["guojing"]).length === 96 && figurineReactUrls(["guojing"])[0].includes("guojing-react-buy-00.webp"), "six reactions with sixteen frames each");
check(FIG_HEROES.length === 7 && figurineAllAssetUrls().length === 168 * 7, "every playable hero has a full figurine set");
check(figurineReactUrls(["huangrong", "yangguo"]).every((url) => url.includes("huangrong-") || url.includes("yangguo-")), "reaction preload stays with the heroes in the match");
for (const url of figurineAllAssetUrls()) check(existsSync(new URL("../public" + url, import.meta.url)), "figurine file exists: " + url);

const stops = v5Stops();
const links = v5Links();
check(stops.length === 70, "seventy stops");
check(new Set(stops.map((stop) => stop.name)).size === 70, "every stop has its own name");
check(stops.filter((stop) => stop.type === "property").length === 39, "thirty-nine plots");
check(stops.every((stop) => stop.type !== "property" || (stop.price > 0 && stop.district && v5PlotAnchor(stop.id) && v5LotFacing(stop.id))), "every plot has a price, a street and its own lot");

// Roads run both ways and reach the whole town
const near = new Map(stops.map((stop) => [stop.id, new Set()]));
for (const [a, b] of links) {
  near.get(a).add(b);
  near.get(b).add(a);
  const p = v5WorldPoint(a);
  const q = v5WorldPoint(b);
  check(Math.abs(Math.hypot(p.x - q.x, p.y - q.y) - V5_UNIT) < 1, "neighbours stand one tile apart: " + a + " " + b);
}
const seen = new Set([stops[0].id]);
const queue = [stops[0].id];
while (queue.length) for (const id of near.get(queue.pop())) if (!seen.has(id)) {
  seen.add(id);
  queue.push(id);
}
check(seen.size === 70, "every stop can be reached");
for (const stop of stops) check(near.get(stop.id).size >= 2, "no dead end at " + stop.name);
for (const node of MAP_V2) check(node.neighbors.every((id) => MAP_V2.some((other) => other.id === id)), "links of " + node.id + " exist");

// Lots never touch each other or a road stone
const lots = stops.map((stop) => [stop.id, v5PlotAnchor(stop.id)]).filter(([, lot]) => lot);
for (let i = 0; i < lots.length; i++) {
  for (let j = i + 1; j < lots.length; j++) {
    const [a, p] = lots[i];
    const [b, q] = lots[j];
    check(Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y)) > V5_UNIT * 0.84, "lots stay apart: " + a + " " + b);
  }
  for (const stop of stops) {
    const p = v5WorldPoint(stop.id);
    check(Math.max(Math.abs(p.x - lots[i][1].x), Math.abs(p.y - lots[i][1].y)) > V5_UNIT * 0.7, "lot " + lots[i][0] + " leaves " + stop.id + " clear");
  }
}

// A point on the ground survives the trip to the screen and back from every side
for (let k = 0; k < 4; k++) {
  const view = { x: 1180, y: 880, scale: 0.9, yaw: cornerYaw(k), pitch: 0.76, width: 390, height: 700, shiftX: 12, shiftY: -30 };
  for (const [x, y] of [[1180, 880], [1000, 700], [1350, 1010]]) {
    const p = projectTown(view, x, y);
    const back = unprojectTown(view, p.x, p.y);
    check(Math.hypot(back.x - x, back.y - y) < 0.01, "ground point returns from the screen");
    check(projectTown(view, x, y, 60).y < p.y, "higher things are drawn higher");
  }
  const mid = projectTown(view, 1180, 880);
  check(Math.abs(mid.x - (195 + 12)) < 0.01 && Math.abs(mid.y - (350 - 30)) < 0.01, "the look-at point sits in the middle plus the panel shift");
}

// Turning brings a walk toward the viewer round to face away from them
for (let k = 0; k < 4; k++) {
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const yaw = yawForWalk(cornerYaw(k), dx, dy);
    check(screenDir(yaw, dx, dy).y <= 0.01, "a walk never heads toward the viewer");
    check(Math.abs(yaw - cornerYaw(k)) <= Math.PI / 2 + 0.01, "the camera turns one corner at most");
  }
}

// Whole matches on the street map end without a rejected move
for (let seed = 1; seed <= 12; seed++) {
  let state = startMatch(createGame({ seed: seed * 97, mode: "calendar", days: 28, players: ["guojing", "huangrong", "yangguo", "linghuchong"].map((heroId) => ({ heroId, isAI: true })) })).state;
  check(state.boardId === "v5" && MAP_V2.length >= 70, "the match is on the street map");
  let moves = 0;
  while (state.phase !== "GAME_OVER" && moves++ < 6000) {
    const step = applyCommand(state, chooseAiCommand(state));
    check(!step.events.some((event) => event.type === "reject"), "computer move accepted in seed " + seed);
    state = step.state;
  }
  check(state.phase === "GAME_OVER", "seed " + seed + " finishes");
}

// A fork label promises exactly where the walk will end
{
  let tried = 0;
  for (let seed = 1; seed <= 60; seed++) {
    let state = startMatch(createGame({ seed, mode: "calendar", days: 28, players: ["guojing", "huangrong"].map((heroId) => ({ heroId, isAI: false })) })).state;
    state = applyCommand(state, { type: "ROLL_DICE", playerId: 0 }).state;
    if (state.phase !== "AWAITING_DIRECTION") continue;
    for (const choice of state.pending.choices) {
      const end = forkOutcome(state.players[0].nodeId, choice, state.remainingSteps);
      let next = applyCommand(state, { type: "CHOOSE_DIRECTION", playerId: 0, nextNodeId: choice }).state;
      while (next.phase === "AWAITING_PASS_SHOP" && next.players[0].nodeId !== end.nodeId) next = applyCommand(next, { type: "PASS_SHOP", playerId: 0, action: "SKIP" }).state;
      if (next.phase === "AWAITING_CHEST" || next.phase === "AWAITING_PASS_BANK") continue;
      tried += 1;
      check(next.players[0].nodeId === end.nodeId, "fork label matches the walk in seed " + seed);
      check(end.again === (next.phase === "AWAITING_DIRECTION"), "a second fork is announced in seed " + seed);
    }
  }
  check(tried > 60, "enough forks were tried");
}

// Thursday raises one plot per owner by one level, free of charge
{
  const state = startMatch(createGame({ seed: 5, mode: "calendar", days: 28, players: ["guojing", "huangrong"].map((heroId) => ({ heroId, isAI: true })) })).state;
  let now = state;
  let raised = 0;
  while (now.phase !== "GAME_OVER") {
    const step = applyCommand(now, chooseAiCommand(now));
    for (const event of step.events) if (event.type === "build_day") {
      raised += 1;
      check(weekdayLabel(step.state.round) === "周四", "building day falls on Thursday");
      check(step.state.properties.find((prop) => prop.nodeId === event.nodeId).owner === event.playerId, "only the owner's plot grows");
    }
    now = step.state;
  }
  check(raised > 0 && now.properties.every((prop) => prop.level <= 4), "plots grow and stop at level four");
}

console.log("verify-town passed " + checks + " checks");
