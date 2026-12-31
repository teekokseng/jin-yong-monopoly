// Checks the dice machine settings in src/data/diceMachines.ts, then prints how hard they are
import { DICE_MACHINES, REEL_STRIPS, WHEEL_SLOTS } from "../src/data/diceMachines.ts";
import { applyCommand, chooseAiCommand, createGame, diceSpan, isPowered, jackpotOf, machineFor, settleSpin, spinIsLegal, startMatch, stateIsFinite } from "../src/engine/index.ts";
import { newBall, stepBall, wheelSpeed, P } from "../src/machines/wheelPhysics.js";

let passed = 0;
function check(ok, what) {
  if (!ok) throw new Error("verify-machines: " + what);
  passed += 1;
}
const { wheel, pachislot, bar, prizes, jackpot, power, computer } = DICE_MACHINES;
const newMatch = (seed) => startMatch(createGame({ seed, mode: "calendar", days: 28, players: ["guojing", "huangrong", "linghuchong", "weixiaobao"].map((heroId, i) => ({ heroId, isAI: i > 0 })) })).state;

// Settings that would break the machines
for (const [name, value] of Object.entries({ "wheel.speed": wheel.speed, "pachislot.speed": pachislot.speed, "bar.secondsPerNumber": bar.secondsPerNumber, "power.full": power.full, "power.reelSpeed": power.reelSpeed })) check(value > 0, name + " must be above 0");
check(wheel.chance + pachislot.chance + bar.chance > 0, "at least one way to throw must have a chance");
check(Math.min(wheel.chance, pachislot.chance, bar.chance) >= 0, "a chance cannot be negative");
check(Number.isInteger(power.balls) && power.balls >= 1 && power.balls <= 5, "power.balls must be 1 to 5");
check(computer.hitRate + computer.jackpotRate <= 1, "computer rates add up to more than 1");
for (const value of [...Object.values(prizes), ...Object.values(jackpot)]) check(Number.isFinite(value) && value >= 0, "prizes and jackpot numbers cannot be negative");
for (let n = 1; n <= 12; n++) check(WHEEL_SLOTS.includes(String(n)), "the wheel needs the number " + n);
check(REEL_STRIPS.length === 3 && REEL_STRIPS.every((strip) => strip.length === REEL_STRIPS[0].length), "three reels of one length");
for (const strip of REEL_STRIPS) for (const n of "1234") check(strip.includes(n), "every reel needs 1 to 4");

// Pay-outs
const spin = (machine, goal, symbols, rest = {}) => ({ machine, goal, symbols, ...rest });
check(settleSpin(spin("wheel", 9, ["9"]), 300).silver === prizes.goal, "a wheel goal pays");
check(settleSpin(spin("wheel", 9, ["9"], { gold: true, double: true }), 300).silver === prizes.goal * 4, "gold and ×2 multiply");
check(settleSpin(spin("wheel", 9, ["宝"], { gold: true }), 300).silver === 300, "the pot is never multiplied");
check(settleSpin(spin("wheel", 9, ["滑"]), 300).silver === -prizes.wheelSlip, "a slip costs silver");
check(settleSpin(spin("pachislot", 9, ["4", "3", "2"]), 300).hit, "4 + 3 + 2 is 9");
check(settleSpin(spin("pachislot", 5, ["七", "七", "七"]), 321).silver === 321, "three sevens win the pot");
check(settleSpin(spin("pachislot", 5, ["七", "宝", "七"]), 300).steps === 1, "a throw is never shorter than one step");
for (const bad of [spin("wheel", 9, ["再"]), spin("wheel", 13, ["9"]), spin("wheel", 9, ["9"], { gongs: 99 }), spin("pachislot", 9, ["9", "9", "9"]), spin("pachislot", 9, ["4", "4"])]) check(!spinIsLegal(bad), "an impossible spin is refused");

// Whole matches: the right machine each turn, honest purses, a pot within its limits
const seen = { wheel: 0, pachislot: 0, bar: 0 };
for (let seed = 1; seed <= 24; seed++) {
  let state = newMatch(seed);
  for (let i = 0; i < 700 && state.phase !== "GAME_OVER"; i++) {
    const player = state.players[state.currentPlayer];
    const command = chooseAiCommand(state);
    const machine = machineFor(state, player, diceSpan(player));
    const powered = isPowered(player);
    if (command.type === "ROLL_DICE") {
      seen[machine] += 1;
      if (player.controlSteps === null) check((command.spin?.machine ?? "bar") === machine, "a computer uses the machine of the turn");
      if (command.spin) {
        check(spinIsLegal(command.spin), "a computer spin is possible");
        const other = command.spin.machine === "wheel" ? spin("pachislot", 9, ["4", "3", "2"]) : spin("wheel", 9, ["9"]);
        check(applyCommand(state, { type: "ROLL_DICE", spin: other }).events.some((event) => event.type === "reject"), "the other machine is refused");
      }
    }
    const next = applyCommand(state, command);
    check(!next.events.some((event) => event.type === "reject"), "a computer move is accepted");
    if (command.spin) {
      const paid = settleSpin(command.spin, jackpotOf(state));
      check(next.events.find((event) => event.type === "dice_roll").amount === paid.steps, "the walk matches the machine");
      check(!powered || next.state.players[player.id].charge === 0, "a power spin empties the lights");
      check(next.state.jackpot <= jackpot.max && next.state.jackpot >= 0, "the pot stays within its limit");
    }
    state = next.state;
    check(stateIsFinite(state), "purses stay sound");
  }
}
const online = { ...newMatch(3), onlineRoom: true };
check(machineFor(online, online.players[0], { max: 6 }) === "bar", "online rooms keep the plain bar");

console.log("verify-machines passed " + passed + " checks");

// How hard is it? A player who presses this many milliseconds off, on average
const noise = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
const PLAYERS = [["very good", 50], ["average", 90], ["beginner", 150]];
const pct = (hits, of) => Math.round((100 * hits) / of) + "%";

function reelHits(ms, speed) {
  const size = REEL_STRIPS[0].length;
  let hits = 0;
  for (let k = 0; k < 6000; k++) {
    const goal = 3 + Math.floor(Math.random() * 10);
    let sum = 0;
    REEL_STRIPS.forEach((strip, i) => {
      const want = String(Math.min(4, Math.max(1, Math.round((goal - sum) / (3 - i)))));
      const at = strip.indexOf(want) - 0.38 + (noise() * ms * speed) / 1000;
      let stop = Math.ceil(at - 0.12);
      const reach = i === 2 && goal - sum >= 1 && goal - sum <= 4 ? (pachislot.helpMs / 1000) * speed : -1;
      for (let ahead = 0; ahead <= reach; ahead++) {
        if (strip[(((stop + ahead) % size) + size) % size] !== want) continue;
        stop += ahead;
        break;
      }
      sum += Number(strip[((stop % size) + size) % size]) || 0;
    });
    if (sum === goal) hits += 1;
  }
  return pct(hits, 6000);
}

// Drop a ball with the wheel at this angle and see where it settles
function shoot(clock, angle) {
  const ball = newBall();
  const dt = 1 / 960;
  let t = clock;
  let th = angle;
  while (ball.slot < 0) {
    t += dt;
    const w = wheelSpeed(t, wheel.speed);
    th += w * dt;
    stepBall(ball, dt, th, w, false, () => undefined, () => undefined);
  }
  return ball.slot;
}

function wheelHits(ms) {
  let hits = 0;
  const shots = 160;
  // The best lead a practised player has learnt: try leads until a clean shot lands
  for (let k = 0; k < shots; k++) {
    const clock = Math.random() * 60;
    const slot = Math.floor(Math.random() * WHEEL_SLOTS.length);
    const speed = wheelSpeed(clock, wheel.speed);
    let lead = null;
    const good = [];
    for (let j = 0; j < 40; j++) {
      const angle = (j / 40) * 6 * P;
      if (shoot(clock, Math.PI / 2 - slot * P - angle) === slot) good.push(angle);
    }
    if (good.length) lead = good[good.length >> 1];
    if (lead !== null && shoot(clock, Math.PI / 2 - slot * P - lead + (noise() * ms * speed) / 1000) === slot) hits += 1;
  }
  return pct(hits, shots);
}

if (!process.argv.includes("--quick")) {
  const turns = seen.wheel + seen.pachislot + seen.bar;
  console.log(`turns: 江湖转盘 ${pct(seen.wheel, turns)}, パチスロ ${pct(seen.pachislot, turns)}, 瞄准条 ${pct(seen.bar, turns)}`);
  console.log("goal hit rate by timing:");
  for (const [name, ms] of PLAYERS) console.log(`  ${name.padEnd(10)} (${ms} ms off)  パチスロ ${reelHits(ms, pachislot.speed)}  power spin ${reelHits(ms, pachislot.speed * power.reelSpeed)}  江湖转盘 ${wheelHits(ms)}`);
}
