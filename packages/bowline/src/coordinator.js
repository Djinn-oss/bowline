// The caller's side of a Bowline agreement: hold everywhere, decide once, then finish.
//
// Rules the code keeps:
//   1. The decision is written to the journal before the first commit leaves.
//   2. A write whose outcome is unknown is never repeated blindly. The coordinator reads
//      `status` first, and sends again only when the site says it did not happen.
//   3. An agreement ends as "committed" (every site), "released" (no site), or "frayed",
//      which names the sites that kept a booking. It never claims more than it knows.

export const realClock = { now: () => Date.now(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };

export function memoryJournal() {
  const map = new Map();
  return {
    save: (txn) => void map.set(txn.id, structuredClone(txn)),
    load: (id) => (map.has(id) ? structuredClone(map.get(id)) : null),
    list: () => [...map.values()].map((t) => structuredClone(t)),
    remove: (id) => void map.delete(id),
  };
}

export function webJournal(name, storage = globalThis.localStorage) {
  const read = () => JSON.parse(storage.getItem(name) || "{}");
  const write = (all) => storage.setItem(name, JSON.stringify(all));
  return {
    save: (txn) => { const all = read(); all[txn.id] = txn; write(all); },
    load: (id) => read()[id] ?? null,
    list: () => Object.values(read()),
    remove: (id) => { const all = read(); delete all[id]; write(all); },
  };
}

const ENDED = new Set(["committed", "released", "frayed"]);

export class Coordinator {
  /**
   * @param {object} options
   * @param {Record<string, {call: (op: string, payload: object) => Promise<object>}>} options.peers
   * @param {object} [options.journal]   save(txn), load(id), list(). May be async.
   * @param {number} [options.callMs]    How long to wait for one reply.
   * @param {number} [options.marginMs]  Do not start committing with less hold time than this.
   * @param {(event: object) => void} [options.onEvent] Every step, for a ledger or a picture.
   * @param {(id: string, run: () => Promise<any>) => Promise<any>} [options.lock]
   *   Keeps two tabs off the same agreement. In a browser, pass navigator.locks.
   */
  constructor({ peers, journal = memoryJournal(), clock = realClock, callMs = 5_000, marginMs = 15_000, statusTries = 4, statusDelayMs = 1_000, onEvent = () => {}, pace = null, lock = null, newId = () => crypto.randomUUID() }) {
    Object.assign(this, { peers, journal, clock, callMs, marginMs, statusTries, statusDelayMs, onEvent, pace, newId });
    this.lock = lock ?? inProcessLock();
  }

  /** Ask every site at once. Changes nothing anywhere. */
  async quote(requests) {
    return Promise.all(requests.map(async ({ peer, request }) => ({ peer, request, answer: await this.#call(peer, "quote", { request }) })));
  }

  /**
   * Place a hold on every site, or on none.
   * @param {{peer: string, request: object, maxPrice?: number}[]} parties
   */
  async hold(parties) {
    if (!parties.length || new Set(parties.map((p) => p.peer)).size !== parties.length) throw new Error("An agreement needs one entry per site.");
    for (const { peer } of parties) if (!this.peers[peer]) throw new Error(`Unknown site: ${peer}`);
    const txn = { id: this.newId(), phase: "holding", startedAt: this.clock.now(), log: [], parties: parties.map((p) => ({ peer: p.peer, request: p.request, maxPrice: p.maxPrice, state: "asked" })) };
    return this.lock(txn.id, async () => {
      await this.#save(txn);
      await Promise.all(txn.parties.map((p, i) => this.#holdOne(txn, p, i)));
      if (txn.parties.every((p) => p.state === "held")) {
        txn.phase = "held";
        this.#note(txn, "all_held");
        await this.#save(txn);
        return txn;
      }
      txn.phase = "unwinding";
      txn.why ??= "Not every site could hold.";
      return this.#drive(txn);
    });
  }

  /** The visitor said yes. From here the agreement goes forward on every site, or back on every site. */
  async commit(id, { contacts = {} } = {}) {
    return this.lock(id, async () => {
      const txn = await this.#open(id);
      if (txn.phase !== "held") return txn;
      if (this.#leastLeft(txn) < this.marginMs) {
        txn.why = "A hold was about to lapse, so nothing was booked.";
        txn.phase = "unwinding";
        return this.#drive(txn);
      }
      for (const p of txn.parties) if (contacts[p.peer]) p.contact = contacts[p.peer];
      txn.phase = "committing";
      this.#note(txn, "decided");
      await this.#save(txn); // the decision, before any site hears it
      return this.#drive(txn);
    });
  }

  /** Let go of every hold, or take back every booking while it is still free to do so. */
  async release(id) {
    return this.lock(id, async () => {
      const txn = await this.#open(id);
      if (txn.phase === "committed" && this.#leastLeft(txn) <= 0) throw new Error("A free cancellation window has closed. Cancel with that site directly.");
      if (txn.phase !== "held" && txn.phase !== "committed") return txn;
      txn.why = "You let go.";
      txn.phase = "unwinding";
      return this.#drive(txn);
    });
  }

  /** Go on with one agreement that could not finish. Safe to call at any time, any number of times. */
  async settle(id) {
    return this.lock(id, async () => {
      const txn = await this.#open(id);
      if (ENDED.has(txn.phase)) return txn;
      if (txn.phase === "holding" || (txn.phase === "held" && this.#leastLeft(txn) < this.marginMs)) {
        // No decision was written, so no site was ever told to book.
        txn.why ??= txn.phase === "holding" ? "The page closed before every site had answered." : "The holds ran out.";
        txn.phase = "unwinding";
      }
      if (txn.phase === "held") return txn;
      return this.#drive(txn);
    });
  }

  /** After a crash or a reload: pick up every agreement the journal says is unfinished. */
  async recover() {
    const open = (await this.journal.list()).filter((t) => !ENDED.has(t.phase));
    return Promise.all(open.map((t) => { this.onEvent({ type: "recovering", txn: t }); return this.settle(t.id); }));
  }

  // ---- steps -------------------------------------------------------------------------

  async #holdOne(txn, p, index) {
    await this.pace?.(index, "hold");
    p.askedAt = this.clock.now();
    this.#note(txn, "hold_sent", p);
    const r = await this.#call(p.peer, "hold", { txn: txn.id, request: p.request, maxPrice: p.maxPrice });
    if (r.unknown) { p.state = "unsure"; txn.why ??= `${p.peer} did not answer.`; this.#note(txn, "hold_unknown", p); }
    else if (r.ok && r.state === "held") {
      // Count from when we asked, not from when the reply came, so our clock runs out first.
      Object.assign(p, { state: "held", price: r.price, summary: r.summary, until: p.askedAt + r.leftMs });
      this.#note(txn, "held", p);
    } else { p.state = "refused"; p.reason = r.reason; txn.why ??= r.reason; this.#note(txn, "hold_refused", p); }
    await this.#save(txn);
  }

  async #drive(txn) {
    if (txn.phase === "committing") {
      await Promise.all(txn.parties.map((p, i) => this.#commitOne(txn, p, i)));
      if (txn.parties.every((p) => p.state === "committed")) {
        txn.phase = "committed";
        for (const p of txn.parties) delete p.contact;
        this.#note(txn, "committed");
        await this.#save(txn);
        return txn;
      }
      const broken = txn.parties.find((p) => p.state === "broken");
      if (broken || this.#undoRunningOut(txn)) {
        txn.why = broken ? `${broken.peer} could not keep its hold.` : "One site stayed silent until the free cancellation window was closing.";
        txn.phase = "unwinding";
        this.#note(txn, "turning_back");
      } else {
        this.#note(txn, "in_doubt");
        await this.#save(txn);
        return txn; // still undecided at one site: call settle() again later
      }
    }
    await this.#save(txn);
    await Promise.all(txn.parties.map((p, i) => this.#undoOne(txn, p, i)));
    const states = txn.parties.map((p) => p.state);
    if (states.every((s) => s === "clear" || s === "lapsing")) txn.phase = "released";
    else if (states.every((s) => s === "stuck")) txn.phase = "committed";
    else if (states.every((s) => s === "clear" || s === "lapsing" || s === "stuck")) txn.phase = "frayed";
    if (ENDED.has(txn.phase)) for (const p of txn.parties) delete p.contact;
    this.#note(txn, txn.phase);
    await this.#save(txn);
    return txn;
  }

  async #commitOne(txn, p, index) {
    if (p.state === "committed") return;
    await this.pace?.(index, "commit");
    for (let i = 0; i <= this.statusTries; i++) {
      let r;
      if (!p.sent) {
        if (txn.parties.some((q) => q.state === "broken")) return; // already turning back
        p.sent = true;
        this.#note(txn, "commit_sent", p);
        await this.#save(txn); // remember that a write is about to leave
        r = await this.#call(p.peer, "commit", { txn: txn.id, contact: p.contact }, p);
      } else {
        this.#note(txn, "asking", p);
        r = await this.#ask(txn, p);
      }
      if (r.unknown) {
        p.state = "unsure";
        this.#note(txn, "commit_unknown", p);
        await this.#save(txn);
        await this.clock.sleep(this.statusDelayMs * (i + 1));
        continue;
      }
      if (r.state === "held") { p.sent = false; this.#note(txn, "not_yet", p); continue; } // the site says it did not happen
      if (r.state === "committed") {
        Object.assign(p, { state: "committed", ref: r.ref, until: p.lastAsked + r.leftMs });
        this.#note(txn, "booked", p);
      } else {
        p.state = "broken";
        p.reason = r.reason || `The hold is ${r.state}.`;
        this.#note(txn, "commit_refused", p);
      }
      await this.#save(txn);
      return;
    }
  }

  async #undoOne(txn, p, index) {
    if (p.state === "clear" || p.state === "stuck" || p.state === "lapsing") return;
    if (p.state === "refused") { p.state = "clear"; return; } // it said no, so there is nothing to take back
    await this.pace?.(index, "undo");
    const wasSent = p.sent;
    for (let i = 0; i <= this.statusTries; i++) {
      if (p.undoSent) {
        const s = await this.#ask(txn, p);
        if (!s.unknown && ["undone", "released", "expired"].includes(s.state)) { p.state = "clear"; this.#note(txn, "let_go", p); break; }
        if (s.unknown) { await this.clock.sleep(this.statusDelayMs * (i + 1)); continue; }
      }
      p.undoSent = true;
      await this.#save(txn);
      const r = await this.#call(p.peer, "undo", { txn: txn.id });
      if (r.unknown) {
        this.#note(txn, "undo_unknown", p);
        // Never told to book: whatever hold it has will lapse by itself. Nothing is owed.
        if (!wasSent) { p.state = "lapsing"; break; }
        await this.clock.sleep(this.statusDelayMs * (i + 1));
        continue;
      }
      if (r.state === "committed") { Object.assign(p, { state: "stuck", ref: r.ref, reason: r.reason }); this.#note(txn, "stuck", p); }
      else if (!r.state && wasSent) break; // a refusal that does not say what it holds: stay unresolved
      else { p.state = "clear"; this.#note(txn, "let_go", p); }
      break;
    }
    await this.#save(txn);
  }

  // ---- helpers -----------------------------------------------------------------------

  #ask(txn, p) { return this.#call(p.peer, "status", { txn: txn.id }, p); }

  async #call(peer, op, payload, party = null) {
    const started = this.clock.now();
    let done = false;
    const late = this.clock.sleep(this.callMs).then(() => (done ? null : { ok: false, unknown: true, reason: "No reply in time." }));
    const real = Promise.resolve().then(() => this.peers[peer].call(op, payload)).then(
      (r) => (r && typeof r === "object" ? r : { ok: false, unknown: true, reason: "The reply was empty." }),
      (error) => ({ ok: false, unknown: true, reason: String(error?.message || error) }),
    );
    const reply = await Promise.race([real, late]);
    done = true;
    if (party) party.lastAsked = started; // deadlines count from here, so ours run out first
    return reply;
  }

  #leastLeft(txn) { return Math.min(...txn.parties.map((p) => (p.until ?? 0) - this.clock.now())); }

  #undoRunningOut(txn) {
    const booked = txn.parties.filter((p) => p.state === "committed");
    return booked.some((p) => p.until - this.clock.now() < this.marginMs);
  }

  async #open(id) {
    const txn = await this.journal.load(id);
    if (!txn) throw new Error("No such agreement in this browser's journal.");
    return txn;
  }

  async #save(txn) { await this.journal.save(txn); }

  #note(txn, type, p = null) {
    const entry = { at: this.clock.now(), type, ...(p ? { peer: p.peer } : {}), ...(p?.reason ? { reason: p.reason } : {}), ...(p?.ref ? { ref: p.ref } : {}) };
    txn.log.push(entry);
    if (txn.log.length > 200) txn.log.shift();
    this.onEvent({ ...entry, txn });
  }
}

function inProcessLock() {
  const tails = new Map();
  return (id, run) => {
    const next = (tails.get(id) ?? Promise.resolve()).then(run, run);
    const quiet = next.catch(() => {});
    tails.set(id, quiet);
    quiet.then(() => { if (tails.get(id) === quiet) tails.delete(id); });
    return next;
  };
}
