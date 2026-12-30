import test from "node:test";
import assert from "node:assert/strict";
import { Participant, Coordinator, memoryJournal, checkParticipant, runDrill } from "../src/index.js";
import { bowlineRun, judge } from "../src/drill.js";

const fast = { callMs: 40, statusDelayMs: 1, statusTries: 2, marginMs: 1_000 };
function site(name, extra = {}) {
  return new Participant({ name, quote: ({ day }, { taken }) => (taken.some((t) => t.day === day) ? { ok: false, reason: "Taken" } : { ok: true, price: 100 }), sampleRequest: { day: 1 }, ...extra });
}
const wire = (s) => ({ call: (op, payload) => s.handle(op, payload, { caller: "test" }) });
function world(names = ["a", "b", "c"]) {
  const sites = Object.fromEntries(names.map((n) => [n, site(n)]));
  const peers = Object.fromEntries(names.map((n) => [n, wire(sites[n])]));
  return { sites, peers, plan: names.map((peer) => ({ peer, request: { day: 1 }, maxPrice: 100 })) };
}
const states = (sites, txn) => Promise.all(Object.values(sites).map(async (s) => (await s.handle("status", { txn }, { caller: "test" })).state));

test("books every site, and can take it all back", async () => {
  const { sites, peers, plan } = world();
  const c = new Coordinator({ peers, ...fast });
  const held = await c.hold(plan);
  assert.equal(held.phase, "held");
  const done = await c.commit(held.id);
  assert.equal(done.phase, "committed");
  assert.ok(done.parties.every((p) => p.ref));
  assert.equal((await c.release(held.id)).phase, "released");
  assert.deepEqual(await states(sites, held.id), ["undone", "undone", "undone"]);
});

test("one refusal at hold time leaves nothing held", async () => {
  const { sites, peers, plan } = world();
  await sites.b.handle("hold", { txn: "someone-else", request: { day: 1 } }, { caller: "other" });
  const out = await new Coordinator({ peers, ...fast }).hold(plan);
  assert.equal(out.phase, "released");
  assert.deepEqual((await states(sites, out.id)).filter((s) => s === "held" || s === "committed"), []);
});

test("a lost commit reply is asked about, never sent again", async () => {
  const { sites, peers, plan } = world();
  let commits = 0;
  peers.b = { call: async (op, payload) => {
    const reply = await sites.b.handle(op, payload, { caller: "test" });
    if (op === "commit") { commits++; return new Promise(() => {}); }
    return reply;
  } };
  const c = new Coordinator({ peers, ...fast });
  const done = await c.commit((await c.hold(plan)).id);
  assert.equal(done.phase, "committed");
  assert.equal(commits, 1);
});

test("a site that breaks its hold sends every other site back", async () => {
  const { sites, peers, plan } = world();
  peers.c = { call: async (op, payload) => { if (op === "commit") await sites.c.handle("undo", payload, { caller: "test" }); return sites.c.handle(op, payload, { caller: "test" }); } };
  const c = new Coordinator({ peers, ...fast });
  const out = await c.commit((await c.hold(plan)).id);
  assert.equal(out.phase, "released");
  assert.ok(!(await states(sites, out.id)).includes("committed"));
});

test("a silent site stays in doubt, and settles when it is back", async () => {
  const { sites, peers, plan } = world();
  let up = true;
  peers.a = { call: (op, payload) => (up ? sites.a.handle(op, payload, { caller: "test" }) : new Promise(() => {})) };
  const c = new Coordinator({ peers, ...fast });
  const held = await c.hold(plan);
  up = false;
  const doubt = await c.commit(held.id);
  assert.equal(doubt.phase, "committing");
  up = true;
  assert.equal((await c.settle(held.id)).phase, "committed");
});

test("a new coordinator finishes what the journal says was decided", async () => {
  const { sites, peers, plan } = world();
  const journal = memoryJournal();
  const first = new Coordinator({ peers, journal, ...fast });
  const held = await first.hold(plan);
  const txn = journal.load(held.id);
  txn.phase = "committing"; // the page closed right after the decision
  journal.save(txn);
  const [done] = await new Coordinator({ peers, journal, ...fast }).recover();
  assert.equal(done.phase, "committed");
  assert.deepEqual(await states(sites, held.id), ["committed", "committed", "committed"]);
});

test("a page that closed before the decision books nothing", async () => {
  const { peers, plan } = world();
  const journal = memoryJournal();
  const held = await new Coordinator({ peers, journal, ...fast }).hold(plan);
  const txn = journal.load(held.id);
  txn.phase = "holding";
  journal.save(txn);
  const [out] = await new Coordinator({ peers, journal, ...fast }).recover();
  assert.equal(out.phase, "released");
});

test("a price that moved is refused, and contact details leave the journal", async () => {
  const { peers, plan } = world();
  const journal = memoryJournal();
  const c = new Coordinator({ peers, journal, ...fast });
  assert.equal((await c.hold([{ ...plan[0], maxPrice: 90 }])).phase, "released");
  const held = await c.hold(plan);
  await c.commit(held.id, { contacts: { a: { name: "Robin" } } });
  assert.ok(!JSON.stringify(journal.list()).includes("Robin"));
});

test("a hold that arrives after its release is refused", async () => {
  const s = site("a");
  await s.handle("undo", { txn: "agreement-1" });
  assert.equal((await s.handle("hold", { txn: "agreement-1", request: { day: 1 } })).ok, false);
});

test("the compatibility check passes a good site and never commits", async () => {
  const s = site("a"); const ops = [];
  const results = await checkParticipant({ call: (op, payload) => { ops.push(op); return s.handle(op, payload); } });
  assert.deepEqual(results.filter((r) => !r.ok), []);
  assert.ok(!ops.includes("commit"));
});

test("the judge catches a false claim", async () => {
  const run = await bowlineRun(1);
  const kept = Object.values(run.states).filter((s) => s === "committed").length;
  assert.equal(judge({ ...run, claim: kept === 4 ? "released" : "committed" }), "lie");
});

test("2,000 bad days: no false claim, no agreement left open", async () => {
  const total = await runDrill({ runs: 2_000, seed: 50_000 });
  assert.equal(total.lie, 0, `seeds ${total.badSeeds}`);
  assert.equal(total.open, 0);
  assert.ok(total.naiveHalf > 0 && total.all > 0 && total.none > 0);
});
