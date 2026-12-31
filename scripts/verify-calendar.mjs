// Calendar matches: dates, weekend events, copper coins, match length, and endings.
import {
  AIM_ODDS, OPENING_ITEMS, PARRY_SHARE, diceSpan, landingFor, prospectOf, throwAimed, MATCH_LENGTHS, applyCommand, chooseAiCommand, computeToll, createGame, dateLabel, dayKind, hashState, nextWeekendEvent,
  nodeById, rentGrowth, shopQuote, startMatch, stateIsFinite, upgradeCost, weekdayLabel,
} from "../src/engine/index.ts";

let passed = 0;
function check(ok, label) {
  if (!ok) throw new Error("calendar check failed: " + label);
  passed += 1;
}

const HEROES = ["guojing", "huangrong", "yangguo", "linghuchong"];
function newMatch(seed, days, human = false) {
  const players = HEROES.map((heroId, index) => ({ heroId, isAI: !(human && index === 0) }));
  return startMatch(createGame({ seed, mode: "calendar", days, players })).state;
}
function step(state) {
  return applyCommand(state, chooseAiCommand(state));
}
// Let every seat play itself until the test says stop
function playUntil(state, stop) {
  let current = state;
  for (let i = 0; i < 40000 && current.phase !== "GAME_OVER" && !stop(current); i++) {
    const result = step(current);
    check(!result.events.some((event) => event.type === "reject"), "auto-play makes a legal move");
    current = result.state;
  }
  return current;
}

// Dates
check(dateLabel(1) === "正月初一" && weekdayLabel(1) === "周一", "day 1 is Monday 正月初一");
check(dateLabel(14) === "正月十四" && dateLabel(20) === "正月二十" && dateLabel(28) === "正月廿八", "day names inside a month");
check(dateLabel(29) === "二月初一" && dateLabel(28 * 11 + 1) === "十二月初一" && dateLabel(28 * 12 + 1) === "正月初一", "months roll over");
check(dayKind(1) === "plain" && dayKind(8) === "payday" && dayKind(3) === "scrolls" && dayKind(6) === "contest" && dayKind(7) === "sage", "each weekday has its event");
check(nextWeekendEvent(1).inDays === 5 && nextWeekendEvent(6).inDays === 0 && nextWeekendEvent(7).title === "扫地僧赠宝", "the date card counts down to the weekend");

// Match length
for (const { days } of MATCH_LENGTHS) check(newMatch(1, days).maxRounds === days, "match length " + days);
for (const days of [14, 28]) {
  for (let seed = 1; seed <= 6; seed++) {
    const end = playUntil(newMatch(seed * 97, days), () => false);
    check(end.phase === "GAME_OVER" && stateIsFinite(end), days + "-day match ends");
    check(end.endReason === "time" ? end.round === days + 1 : end.endReason === "last", "a match only ends on time or with one hero left");
  }
}
const endless = playUntil(newMatch(11, null), () => false);
check(endless.endReason === "last" && endless.players.filter((seat) => seat.alive).length === 1, "an endless match plays to the last hero");

// Weekend events give the day back, and every living hero still gets exactly one turn
for (let seed = 1; seed <= 12; seed++) {
  let state = newMatch(seed * 31, 28);
  let day = state.round;
  let before = state.players.map((seat) => seat.turnsTaken);
  let alive = state.players.map((seat) => seat.alive);
  before[state.currentPlayer] -= 1;
  let events = 0;
  while (state.phase !== "GAME_OVER") {
    if (state.dayEvent) {
      events += 1;
      check(state.players[state.currentPlayer].alive, "the event seat is alive");
      check(state.dayEvent.kind === "contest" ? dayKind(state.round) === "contest" : dayKind(state.round) === "sage", "events fall on their own day");
      check(state.phase === (state.dayEvent.kind === "contest" ? "AWAITING_MINIGAME" : "AWAITING_CHEST"), "the event asks its question");
    }
    const next = step(state).state;
    if (next.round !== day && next.phase !== "GAME_OVER" && !next.dayEvent) {
      const opened = next.currentPlayer;
      next.players.forEach((seat, id) => {
        if (!alive[id] || !seat.alive) return;
        const extra = id === opened ? 1 : 0;
        // Skipped turns (sleep, jail) can chain past the opener, so allow those seats their new turn too
        const turns = seat.turnsTaken - before[id] - extra;
        check(turns === 1 || (turns === 2 && id < opened), "one turn each on day " + day + " for seat " + id + " got " + turns);
      });
      day = next.round;
      alive = next.players.map((seat) => seat.alive);
      before = next.players.map((seat, id) => seat.turnsTaken - (id <= opened ? 1 : 0));
      next.players.forEach((seat, id) => { if (id < opened && !seat.alive) before[id] = seat.turnsTaken; });
    }
    state = next;
  }
  check(events >= 6, "a 28-day match holds its weekend events");
}

// The contest is always hosted by a human who is still in
const saturday = playUntil(newMatch(5, 28, true), (state) => state.dayEvent?.kind === "contest");
check(saturday.currentPlayer === 0 && saturday.round === 6, "the human seat plays the Saturday contest");
const afterContest = applyCommand(saturday, { type: "MINIGAME_COMPLETE", rankings: ["0", "1", "2", "3"] });
check(afterContest.state.players[0].cash >= saturday.players[0].cash + 600 && afterContest.state.dayEvent === null, "first place is paid once and the day resumes");
const sunday = playUntil(afterContest.state, (state) => state.dayEvent?.kind === "sage");
const good = ["treasure", "upgrade_all", "three_items", "warp_heaven"];
check(sunday.pending.chests.filter((kind) => good.includes(kind)).length === 2, "the Sunday gift hides two good chests and one curse");

// 左右互搏 offers two levels at once; the AI must price the dearer second level
const twoLevels = newMatch(9, 28);
const lot = twoLevels.properties[0];
Object.assign(lot, { owner: 0, level: 2, invested: 500 });
twoLevels.players[0].nodeId = lot.nodeId;
for (let cash = 200; cash <= 2000; cash += 20) {
  twoLevels.players[0].cash = cash;
  Object.assign(twoLevels, { phase: "AWAITING_LAND_CHOICE", pending: { kind: "upgrade", nodeId: lot.nodeId, cost: upgradeCost(twoLevels.players[0], nodeById(lot.nodeId).basePrice, 3), nextLevel: 3, maxLevels: 2 } });
  check(!step(twoLevels).events.some((event) => event.type === "reject"), "the AI can afford the upgrade it asks for with " + cash);
}

// Coins
const opening = newMatch(8, 28);
check(opening.coins.length === 18 && new Set(opening.coins).size === 18, "coins start on separate tiles");
const buyer = { ...opening.players[0], coins: 7 };
check(shopQuote(buyer, 250).silver === 180 && shopQuote(buyer, 250).coins === 7, "seven coins take 70 off");
check(shopQuote({ ...buyer, coins: 99 }, 250).silver === 0 && shopQuote({ ...buyer, coins: 99 }, 250).coins === 25, "coins never overpay");
let picked = opening;
for (let i = 0; i < 400 && picked.players.every((seat) => seat.coins === 0); i++) picked = step(picked).state;
check(picked.players.some((seat) => seat.coins > 0), "walking over a coin picks it up");
const shop = structuredClone(opening);
Object.assign(shop, { phase: "AWAITING_PASS_SHOP", pending: { kind: "shop", offers: ["fly_cloud"], bought: false, sold: false }, remainingSteps: 0 });
shop.players[0].coins = 30;
const paid = applyCommand(shop, { type: "PASS_SHOP", action: "BUY", itemId: "fly_cloud" }).state.players[0];
check(paid.coins === 5 && paid.items.includes("fly_cloud"), "a purchase spends the coins it used");

// Late rents
check(rentGrowth({ mode: "calendar", round: 28 }) === 1 && rentGrowth({ mode: "calendar", round: 29 }) > 1 && rentGrowth({ mode: "quick", round: 90 }) === 1, "rents only climb after the first month of a calendar match");
const rented = structuredClone(opening);
Object.assign(rented.properties[0], { owner: 1, level: 1 });
const early = computeToll(rented, rented.players[0], rented.properties[0]);
rented.round = 56;
check(computeToll(rented, rented.players[0], rented.properties[0]) > early * 2, "a second-month rent costs more");

// Older saves have no calendar fields; the same seed always replays the same match
const old = createGame({ seed: 3, mode: "quick", players: HEROES.map((heroId) => ({ heroId, isAI: true })) });
for (const key of ["coins", "dayEvent", "endReason"]) delete old[key];
for (const seat of old.players) delete seat.coins;
const resumed = playUntil(startMatch(old).state, () => false);
check(resumed.phase === "GAME_OVER" && stateIsFinite(resumed), "a save from before the calendar still plays to the end");
check(hashState(playUntil(newMatch(77, 14), () => false)) === hashState(playUntil(newMatch(77, 14), () => false)), "matches replay identically");

// Aimed throws: a clean stop lands far more often, and nothing leaves the dice's range
{
  const rates = {};
  for (const grip of ["sharp", "close", "loose"]) {
    const rng = { rngState: 4242 };
    let hits = 0;
    for (let i = 0; i < 4000; i++) {
      const got = throwAimed(rng, 4, grip, { min: 1, max: 6 });
      check(got >= 1 && got <= 6, "an aimed throw stays on the dice");
      if (got === 4) hits += 1;
    }
    rates[grip] = hits / 4000;
    check(rates[grip] >= AIM_ODDS[grip] - 0.03, grip + " lands as often as promised");
  }
  check(rates.sharp > rates.close + 0.2 && rates.close > rates.loose + 0.1, "a cleaner stop is a better throw");
}

// Opening bags, the labels on the aiming bar, and the crowd's tip
for (let seed = 1; seed <= 20; seed++) {
  const state = newMatch(seed, 28);
  for (const player of state.players) {
    check(player.items.length >= 2, "everyone starts with two tricks");
    const span = diceSpan(player);
    for (let n = span.min; n <= span.max; n++) {
      const seen = prospectOf(state, player, n);
      check(seen.text.length > 0 && nodeById(seen.nodeId), "every number says what it leads to");
      if (!seen.fork) check(seen.nodeId === landingFor(player, n).nodeId, "the label matches the tile");
    }
  }
  check(OPENING_ITEMS.length >= 2, "opening items exist");
  const thrown = applyCommand(state, { type: "ROLL_DICE", aim: 3, grip: "sharp" });
  check(!thrown.events.some((event) => event.type === "reject") && thrown.events.some((event) => event.type === "sharp_throw"), "a dead-on stop is tipped");
}

// Dodging a toll: each grade pays its own share, once
{
  const base = newMatch(5, 28);
  const plot = base.properties[0];
  for (const grade of ["perfect", "good", "none", "miss"]) {
    const state = structuredClone(base);
    state.properties[0].owner = 1;
    state.players[0].cash = 1000;
    state.players[0].nodeId = plot.nodeId;
    state.phase = "AWAITING_PARRY";
    state.pending = { kind: "parry", nodeId: plot.nodeId, ownerId: 1, toll: 200 };
    const owner = state.players[1].cash;
    const done = applyCommand(state, { type: "PARRY", grade });
    const due = Math.round(200 * PARRY_SHARE[grade]);
    const paid = done.events.find((event) => event.type === "pay_toll");
    check(paid && Math.abs(paid.amount) === due, grade + " dodge pays its share");
    check(done.state.players[1].cash >= owner + due - 1, "the owner receives it");
    check(applyCommand(done.state, { type: "PARRY", grade }).events.some((event) => event.type === "reject"), "a toll is dodged only once");
  }
}

console.log("verify-calendar passed " + passed + " checks");
