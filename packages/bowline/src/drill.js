// A failure drill: thousands of agreements against sites that drop replies, go dark, lie
// about their holds and lose the coordinator half way, on a virtual clock. After each run
// it compares what the coordinator says with what the sites' own records say.

import { Participant, memoryStore } from "./participant.js";
import { Coordinator, memoryJournal } from "./coordinator.js";

const SITES = ["hall", "food", "band", "bus"];

/** Seeded random numbers, so any run can be repeated from its seed. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A clock that jumps to the next timer once nothing else is left to run. */
class VirtualClock {
  constructor() { this.time = 0; this.timers = []; this.seq = 0; }
  now() { return this.time; }
  sleep(ms) { return new Promise((wake) => this.timers.push({ at: this.time + Math.max(0, ms), seq: this.seq++, wake })); }
  async run(promise) {
    let result; let failed; let finished = false;
    promise.then((v) => { result = v; finished = true; }, (e) => { failed = e; finished = true; });
    for (;;) {
      for (let i = 0; i < 60; i++) await null; // let every ready step finish
      if (finished) { if (failed) throw failed; return result; }
      if (!this.timers.length) throw new Error("The drill is stuck.");
      let next = 0;
      for (let i = 1; i < this.timers.length; i++) {
        const a = this.timers[i]; const b = this.timers[next];
        if (a.at < b.at || (a.at === b.at && a.seq < b.seq)) next = i;
      }
      const [timer] = this.timers.splice(next, 1);
      this.time = Math.max(this.time, timer.at);
      timer.wake();
    }
  }
}

function makeWorld(seed) {
  const random = mulberry32(seed);
  const clock = new VirtualClock();
  const rate = random() * 0.35; // calm days and terrible ones
  const sites = {}; const peers = {}; const faults = [];
  const forever = new Promise(() => {});
  for (const name of SITES) {
    let refs = 0;
    const site = new Participant({
      name, clock, store: memoryStore(), holdMs: 600_000, undoMs: 900_000, newRef: () => `${name}-${++refs}`,
      quote: () => (random() < 0.05 ? { ok: false, reason: "Taken." } : { ok: true, price: 100, summary: "" }),
    });
    // One dark spell per site: usually short, sometimes longer than every window.
    const dark = random() < rate ? { from: random() * 8_000, for: random() < 0.8 ? random() * 60_000 : 400_000 + random() * 2_000_000 } : null;
    if (dark) faults.push(`${name} dark for ${Math.round(dark.for / 1000)}s`);
    const reachable = () => !dark || clock.now() < dark.from || clock.now() > dark.from + dark.for;
    sites[name] = site;
    peers[name] = {
      async call(op, payload) {
        await clock.sleep(5 + random() * 400);
        if (!reachable() || random() < rate * 0.5) { faults.push(`${op} to ${name} lost`); return forever; }
        if (op === "commit" && random() < rate * 0.3) { // the site breaks its promise
          faults.push(`${name} dropped its hold`);
          await site.handle("undo", payload, { caller: "drill" });
        }
        const reply = await site.handle(op, payload, { caller: "drill" });
        await clock.sleep(5 + random() * 400);
        if (!reachable() || random() < rate * 0.5) { faults.push(`${op} reply from ${name} lost`); return forever; }
        return reply;
      },
    };
  }
  return { random, clock, rate, sites, peers, faults, forever };
}

const TXN = "drill-agreement";
async function truth(world) {
  const states = {};
  for (const name of SITES) states[name] = (await world.sites[name].handle("status", { txn: TXN }, { caller: "drill" })).state;
  return states;
}

/** One agreement with Bowline. Returns what it claimed and what is true. */
async function bowlineRun(seed) {
  const world = makeWorld(seed);
  const { random, clock, rate, peers, faults, forever } = world;
  const journal = memoryJournal();
  let life = 0;
  let steps = 0;
  const crashes = random() < rate * 2 ? [1 + Math.floor(random() * 26)] : [];
  if (crashes.length && random() < 0.3) crashes.push(crashes[0] + 1 + Math.floor(random() * 12));
  let died = null;

  // Each life of the coordinator gets its own wires. When it dies, they go silent for good.
  const start = () => {
    const mine = ++life;
    const alive = () => mine === life;
    let crash; const crashed = new Promise((resolve) => { crash = resolve; });
    died = crashed;
    const step = () => {
      steps++;
      if (alive() && crashes.length && steps >= crashes[0]) { crashes.shift(); faults.push(`page closed at step ${steps}`); life++; crash("crashed"); }
    };
    const guard = (fn) => async (...args) => { if (!alive()) return forever; const out = await fn(...args); return alive() ? out : forever; };
    return new Coordinator({
      clock, callMs: 2_000, statusTries: 3, statusDelayMs: 500, newId: () => TXN,
      peers: Object.fromEntries(SITES.map((n) => [n, { call: guard(peers[n].call) }])),
      journal: { save: guard(async (t) => { journal.save(t); step(); }), load: guard(async (id) => journal.load(id)), list: guard(async () => journal.list()), remove: journal.remove },
    });
  };

  let coordinator = start();
  const attempt = (work) => clock.run(Promise.race([work, died]));
  let out = await attempt((async () => {
    const txn = await coordinator.hold(SITES.map((peer) => ({ peer, request: { day: 1 }, maxPrice: 100 })));
    return txn.phase === "held" ? coordinator.commit(txn.id) : txn;
  })());
  for (let i = 0; i < 40; i++) {
    if (out === "crashed") {
      await clock.run(clock.sleep(random() < 0.9 ? 3_000 : 1_000_000)); // back soon, or much later
      coordinator = start();
      out = await attempt(coordinator.recover().then((all) => all[0] ?? journal.load(TXN)));
      continue;
    }
    if (out.phase === "held") { out = await attempt(coordinator.commit(TXN)); continue; } // the visitor still says yes
    if (["committed", "released", "frayed"].includes(out.phase)) break;
    await clock.run(clock.sleep(20_000 * (i + 1)));
    out = await attempt(coordinator.settle(TXN));
  }
  return { claim: out.phase, parties: out.parties, states: await truth(world), faults };
}

/** The same bad day with an agent that books one site after another and stops at the first problem. */
async function naiveRun(seed) {
  const world = makeWorld(seed);
  const { clock, peers } = world;
  await clock.run((async () => {
    for (const name of SITES) {
      const call = (op) => Promise.race([peers[name].call(op, { txn: TXN, request: { day: 1 } }), clock.sleep(2_000).then(() => ({ ok: false }))]);
      if (!(await call("hold")).ok) return;
      if (!(await call("commit")).ok) return;
    }
  })());
  return truth(world);
}

const booked = (states) => SITES.filter((n) => states[n] === "committed");

/** Does the claim match the sites' own records? */
export function judge({ claim, parties, states }) {
  const kept = booked(states);
  if (claim === "committed") return kept.length === SITES.length ? "all" : "lie";
  if (claim === "released") return kept.length === 0 ? "none" : "lie";
  if (claim === "frayed") {
    const named = parties.filter((p) => p.state === "stuck").map((p) => p.peer).sort();
    return named.join() === kept.sort().join() ? "reported" : "lie";
  }
  return "open"; // still says it does not know
}

/**
 * @param {{runs?: number, seed?: number, onProgress?: (summary: object) => void}} options
 * @returns {Promise<object>} Counts: all, none, reported, open, lie, and the naive agent's half-bookings.
 */
export async function runDrill({ runs = 1_000, seed = 1, onProgress = null, every = 100 } = {}) {
  const total = { runs: 0, seed, faults: 0, all: 0, none: 0, reported: 0, open: 0, lie: 0, naiveHalf: 0, naiveAll: 0, naiveNone: 0, badSeeds: [] };
  for (let i = 0; i < runs; i++) {
    const result = await bowlineRun(seed + i);
    const verdict = judge(result);
    total[verdict]++;
    total.faults += result.faults.length;
    if (verdict === "lie") total.badSeeds.push(seed + i);
    const n = booked(await naiveRun(seed + i)).length;
    total[n === 0 ? "naiveNone" : n === SITES.length ? "naiveAll" : "naiveHalf"]++;
    total.runs++;
    if (onProgress && total.runs % every === 0) { onProgress({ ...total }); await new Promise((r) => setTimeout(r)); }
  }
  return total;
}

export { bowlineRun };
