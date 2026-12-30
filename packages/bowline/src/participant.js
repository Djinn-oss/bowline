// The site's side of a Bowline agreement: quote, hold, commit, undo, status.
//
// A hold is a promise: until it lapses, this site will accept the commit. Every write is
// keyed by the caller's transaction id and safe to receive twice, and `status` only reads,
// so a caller that lost a reply can always find out what happened without guessing.

const systemClock = { now: () => Date.now() };

/** Keeps records in memory. For tests, and for browsers that refuse storage. */
export function memoryStore() {
  const map = new Map();
  return {
    get: (key) => (map.has(key) ? structuredClone(map.get(key)) : null),
    put: (key, record) => void map.set(key, structuredClone(record)),
    all: () => [...map.values()].map((r) => structuredClone(r)),
  };
}

/** Keeps records in this origin's localStorage. A real site passes a store backed by its server. */
export function webStore(name, storage = globalThis.localStorage) {
  const read = () => JSON.parse(storage.getItem(name) || "{}");
  return {
    get: (key) => { const all = read(); return Object.hasOwn(all, key) ? all[key] : null; },
    put: (key, record) => { const all = read(); all[key] = record; storage.setItem(name, JSON.stringify(all)); },
    all: () => Object.values(read()),
  };
}

export class Participant {
  /**
   * @param {object} options
   * @param {string} options.name           Name shown to visitors.
   * @param {(request: object, context: {taken: object[]}) => object} options.quote
   *   The site's own rule. Returns {ok: true, price, summary} or {ok: false, reason}.
   *   `taken` lists the live holds and bookings, so the rule can refuse a clash.
   * @param {number} [options.holdMs]       How long a hold lasts.
   * @param {number} [options.undoMs]       How long a commit can still be undone for free.
   * @param {object} [options.store]        get(key), put(key, record), all(). May be async.
   * @param {object} [options.sampleRequest] A request the compatibility check may use.
   */
  constructor({ name, quote, holdMs = 600_000, undoMs = 900_000, store = memoryStore(), clock = systemClock, currency = "USD", sampleRequest = null, newRef = randomRef }) {
    if (!name || typeof quote !== "function") throw new Error("A participant needs a name and a quote function.");
    Object.assign(this, { name, quoteRule: quote, holdMs, undoMs, store, clock, currency, sampleRequest, newRef });
    this.tail = Promise.resolve();
  }

  /** Handle one operation. Operations run one at a time, so two holds cannot race. */
  handle(op, payload = {}, { caller = "local" } = {}) {
    const run = () => this.#dispatch(op, payload, caller);
    const result = this.tail.then(run, run);
    this.tail = result.catch(() => {});
    return result;
  }

  async #dispatch(op, payload, caller) {
    if (op === "describe") {
      return { ok: true, protocol: "bowline/1", name: this.name, holdMs: this.holdMs, undoMs: this.undoMs, currency: this.currency, sampleRequest: this.sampleRequest };
    }
    if (op === "quote") return this.#quote(payload.request, null);
    if (typeof payload.txn !== "string" || !/^[\w-]{8,80}$/.test(payload.txn)) return refuse("bad_txn", "The transaction id is missing or malformed.");
    const key = `${caller}|${payload.txn}`;
    const record = this.#aged(await this.store.get(key));
    if (op === "status") return this.#view(record);
    if (op === "hold") return this.#hold(key, record, payload);
    if (op === "commit") return this.#commit(key, record, payload);
    if (op === "undo") return this.#undo(key, record, payload);
    return refuse("bad_op", `Unknown operation: ${String(op).slice(0, 40)}`);
  }

  // A hold past its time is expired, whether or not anything has run since.
  #aged(record) {
    if (record?.state === "held" && this.clock.now() >= record.until) return { ...record, state: "expired" };
    return record;
  }

  async #quote(request, ownKey) {
    const taken = [];
    for (const raw of await this.store.all()) {
      const record = this.#aged(raw);
      if (record.key !== ownKey && (record.state === "held" || record.state === "committed")) taken.push(record.request);
    }
    const answer = await this.quoteRule(request ?? {}, { taken });
    if (!answer?.ok) return refuse("unavailable", answer?.reason || "Not available.");
    return { ok: true, price: answer.price, currency: this.currency, summary: answer.summary || "" };
  }

  async #hold(key, record, { txn, request, maxPrice }) {
    if (record) {
      // The same hold again gets the same answer. A hold that arrives after its undo is refused.
      if (record.state === "held" && same(record.request, request)) return this.#view(record);
      return { ...refuse("not_holdable", `This agreement is already ${record.state} here.`), state: record.state };
    }
    const quote = await this.#quote(request, key);
    if (!quote.ok) return quote;
    if (Number.isFinite(maxPrice) && quote.price > maxPrice) return refuse("price_changed", `The price is now ${quote.price}, more than the ${maxPrice} you saw.`);
    const held = { key, txn, request, price: quote.price, summary: quote.summary, state: "held", until: this.clock.now() + this.holdMs };
    await this.store.put(key, held);
    return this.#view(held);
  }

  async #commit(key, record, { contact }) {
    if (record?.state === "committed") return this.#view(record);
    if (record?.state !== "held") return { ...refuse("not_held", record ? `The hold here is ${record.state}.` : "There is no hold here."), state: record?.state ?? "none" };
    const booked = { ...record, state: "committed", ref: this.newRef(), contact: contact ?? null, until: this.clock.now() + this.undoMs };
    await this.store.put(key, booked);
    return this.#view(booked);
  }

  async #undo(key, record, { txn }) {
    if (record?.state === "committed") {
      if (this.clock.now() >= record.until) return { ...refuse("undo_closed", "The free cancellation window has closed."), ...bare(this.#view(record)) };
      const undone = { ...record, state: "undone", contact: null };
      await this.store.put(key, undone);
      return this.#view(undone);
    }
    if (record && record.state !== "held") return this.#view(record);
    // With no record, leave a marker, so a hold still in flight is refused when it lands.
    const released = { ...(record ?? { key, txn, request: null, price: 0, summary: "" }), state: "released" };
    await this.store.put(key, released);
    return this.#view(released);
  }

  #view(record) {
    if (!record) return { ok: true, state: "none" };
    const live = record.state === "held" || record.state === "committed";
    return {
      ok: true, state: record.state, price: record.price, summary: record.summary,
      ...(record.ref ? { ref: record.ref } : {}),
      ...(live ? { leftMs: Math.max(0, record.until - this.clock.now()) } : {}),
    };
  }
}

const refuse = (code, reason) => ({ ok: false, code, reason });
const bare = ({ state, price, ref }) => ({ state, price, ref });
function same(a, b) {
  const flat = (v) => JSON.stringify(v, (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1))) : x));
  return flat(a) === flat(b);
}
function randomRef() {
  const letters = "ABCDEFGHJKMNPQRSTVWXYZ23456789";
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), (n) => letters[n % letters.length]).join("");
}
