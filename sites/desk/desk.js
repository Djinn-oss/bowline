// The desk: everything a visitor or an agent can do here, with no page code. The buttons
// and the agents' tools call these same methods.
import { Coordinator, webJournal, memoryJournal } from "./lib/coordinator.js";
import { framePeer } from "./lib/connect.js";
import { weekendDates } from "./calendar.js";
import { PARTNERS } from "./partners.js";

export const FAULTS = {
  none: "Behaves",
  lost_reply: "Books, but its reply is lost",
  drops_hold: "Breaks its promise",
  dark: "Goes dark for 9 seconds",
};
const never = () => new Promise(() => {});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const usable = (storage) => { try { storage().setItem("bowline.probe", "1"); storage().removeItem("bowline.probe"); return true; } catch { return false; } };

export class Desk extends EventTarget {
  /** @param {{ask?: {contact: Function, hold: Function}, connect?: Function}} options */
  constructor({ connect = (partner) => framePeer({ url: partner.participant }), journal = null, pace = true } = {}) {
    super();
    this.partners = PARTNERS;
    this.guests = 90;
    this.contactName = "Robin and Ash";
    this.options = [];
    this.agreement = null;
    this.busy = null;
    this.faults = Object.fromEntries(PARTNERS.map((p) => [p.id, "none"]));
    this.reloadHalfway = false;
    this.darkUntil = {};
    this.ask = { contact: async () => false, hold: async () => false };
    this.session = usable(() => sessionStorage) ? sessionStorage : null;
    this.agreed = this.session?.getItem("bowline.contact") === "yes";
    this.wires = Object.fromEntries(PARTNERS.map((p) => [p.id, connect(p)]));
    this.coordinator = new Coordinator({
      peers: Object.fromEntries(PARTNERS.map((p) => [p.id, { call: (op, payload) => this.#wire(p.id, op, payload) }])),
      journal: journal ?? (usable(() => localStorage) ? webJournal("bowline.journal") : memoryJournal()),
      callMs: 3_000, statusTries: 2, statusDelayMs: 700, marginMs: 20_000,
      lock: globalThis.navigator?.locks ? (id, run) => navigator.locks.request(`bowline:${id}`, run) : null,
      // Only so that a person can follow it. The protocol does not need the pause.
      pace: pace ? (index, step) => wait(index * (step === "commit" ? 750 : 280)) : null,
      onEvent: (event) => this.#heard(event),
    });
  }

  /** Load the partners' pages first. Only then does the clock on their answers start. */
  #reach() { return Promise.all(Object.values(this.wires).map((wire) => wire.open?.().catch(() => {}))); }

  // The faults a visitor switches on happen here, on the wire, to the real partner frames.
  async #wire(id, op, payload) {
    if ((this.darkUntil[id] ?? 0) > Date.now()) return never();
    const fault = this.faults[id];
    if (op === "commit" && fault !== "none") {
      this.setFault(id, "none");
      if (fault === "dark") { this.darkUntil[id] = Date.now() + 9_000; return never(); }
      if (fault === "drops_hold") await this.wires[id].call("undo", payload);
      if (fault === "lost_reply") { await this.wires[id].call("commit", payload); return never(); }
    }
    return this.wires[id].call(op, payload);
  }

  #heard(event) {
    this.agreement = event.txn;
    this.#tell("step", event);
    if (event.type === "booked" && this.reloadHalfway && event.txn.parties.filter((p) => p.state === "committed").length === 2) {
      this.reloadHalfway = false;
      this.#tell("reload");
    }
  }
  #tell(type, detail = null) { this.dispatchEvent(new CustomEvent(type, { detail })); if (type !== "change") this.dispatchEvent(new CustomEvent("change")); }
  #as(work, run) {
    if (this.busy) return Promise.resolve({ ok: false, reason: `The desk is still ${this.busy}.` });
    this.busy = work;
    this.#tell("change");
    return run().finally(() => { this.busy = null; this.#tell("change"); });
  }

  setFault(id, fault) { this.faults[id] = fault; this.#tell("change"); }
  get open() { return !!this.agreement && !["committed", "released", "frayed"].includes(this.agreement.phase); }
  /** True while every site still takes the booking back for free. */
  get cancellable() { return this.agreement?.phase === "committed" && Math.min(...this.agreement.parties.map((p) => p.until)) > Date.now(); }
  total() { return this.agreement?.parties.reduce((sum, p) => sum + (p.price ?? 0), 0) ?? 0; }

  /** No partner is contacted before the visitor has seen who they are and what they are told. */
  async #mayContact() {
    if (this.agreed) return true;
    this.agreed = await this.ask.contact({ guests: this.guests }) === true;
    if (this.agreed) this.session?.setItem("bowline.contact", "yes");
    return this.agreed;
  }

  findDates({ guests = this.guests } = {}) {
    if (!Number.isInteger(guests) || guests < 1 || guests > 400) return Promise.resolve({ ok: false, reason: "The guest count must be between 1 and 400." });
    if (this.open) return Promise.resolve({ ok: false, reason: "An agreement is still open. Book it or let it go first." });
    return this.#as("asking the four sites", async () => {
      this.guests = guests;
      if (!await this.#mayContact()) return { ok: false, reason: "The visitor did not agree to contact the four sites, so none was contacted." };
      this.options = weekendDates().map((date) => ({ date, answers: {} }));
      if (this.agreement) this.agreement = null;
      this.#tell("asking");
      await this.#reach();
      await Promise.all(this.options.map(async (option, i) => {
        await wait(i * 70);
        for (const { peer, answer } of await this.coordinator.quote(PARTNERS.map((p) => ({ peer: p.id, request: { date: option.date, guests } })))) option.answers[peer] = answer;
        option.works = PARTNERS.every((p) => option.answers[p.id].ok);
        option.total = option.works ? PARTNERS.reduce((sum, p) => sum + option.answers[p.id].price, 0) : null;
        this.#tell("change");
      }));
      this.#tell("asked");
      const silent = this.silent().map((p) => p.name);
      return { ok: true, guests, ...(silent.length ? { did_not_answer: silent } : {}), dates: this.options.map((o) => ({ date: o.date, works: o.works, ...(o.works ? { total: o.total } : { refused_by: PARTNERS.filter((p) => !o.answers[p.id].ok).map((p) => `${p.name}: ${o.answers[p.id].reason}`) }) })) };
    });
  }

  /** The sites that left a question unanswered. Silence is not a "no". */
  silent() { return PARTNERS.filter((p) => this.options.some((o) => o.answers[p.id]?.unknown)); }

  /** Free holds at all four sites. `approved` means the visitor pressed the button that lists them. */
  holdDate({ date }, { approved = false } = {}) {
    const option = this.options.find((o) => o.date === date);
    if (this.open) return Promise.resolve({ ok: false, reason: "An agreement is already open. Book it or let it go first." });
    if (!option) return Promise.resolve({ ok: false, reason: "Find dates first, then hold one of them." });
    if (!option.works) return Promise.resolve({ ok: false, reason: "That date does not work for all four sites." });
    return this.#as("placing holds", async () => {
      const lines = PARTNERS.map((p) => ({ partner: p, ...option.answers[p.id] }));
      if (!approved && await this.ask.hold({ date, guests: this.guests, lines, total: option.total }) !== true) return { ok: false, reason: "The visitor did not want the holds. Nothing was held." };
      await this.#reach();
      const txn = await this.coordinator.hold(PARTNERS.map((p) => ({ peer: p.id, request: { date, guests: this.guests }, maxPrice: option.answers[p.id].price })));
      return this.report(txn);
    });
  }

  /** Why booking cannot start now, or null. Reads only. */
  bookingProblem({ agreementId, total }) {
    if (this.agreement?.phase !== "held") return "There is no held date to book. Find dates and hold one first.";
    if (agreementId !== this.agreement.id) return "That is not the agreement being held. Read the desk state again.";
    if (total !== this.total()) return `The total is $${this.total()}, not $${total}. Read the desk state again.`;
    return null;
  }

  bookAll(args) {
    const problem = this.bookingProblem(args);
    if (problem) return Promise.resolve({ ok: false, reason: problem });
    return this.#as("booking", async () => {
      const contact = { name: this.contactName };
      return this.report(await this.coordinator.commit(args.agreementId, { contacts: Object.fromEntries(PARTNERS.map((p) => [p.id, contact])) }));
    });
  }

  letGo() {
    if (!this.agreement || !["held", "committed"].includes(this.agreement.phase)) return Promise.resolve({ ok: false, reason: "There is nothing to let go of." });
    return this.#as("letting go", async () => {
      try { return this.report(await this.coordinator.release(this.agreement.id)); } catch (error) { return { ok: false, reason: error.message }; }
    });
  }

  settle() {
    if (!this.open || this.agreement.phase === "held") return Promise.resolve({ ok: false, reason: "No agreement is unfinished." });
    return this.#as("asking what happened", async () => this.report(await this.coordinator.settle(this.agreement.id)));
  }

  /** After a reload: show the last agreement, and finish it if the journal says it is open. */
  async resume() {
    const last = (await this.coordinator.journal.list()).sort((a, b) => b.startedAt - a.startedAt)[0];
    if (!last) return null;
    this.agreement = last;
    this.guests = last.parties[0].request.guests;
    if (!this.open) return last;
    this.#tell("resumed", last);
    await this.#as("picking up where this tab stopped", async () => { await this.#reach(); return this.coordinator.recover(); });
    this.agreement = await this.coordinator.journal.load(last.id);
    this.#tell("change");
    return this.agreement;
  }

  /** What is true, in words an agent can repeat. */
  report(txn = this.agreement) {
    const name = (id) => PARTNERS.find((p) => p.id === id).name;
    const words = {
      holding: "Asking for holds.", held: "All four sites hold the date for free. Nothing is booked yet.", committing: "The outcome is not known at every site yet.",
      unwinding: "Going back at every site. At least one has not confirmed.", committed: "All four sites are booked.", released: "Nothing is booked anywhere.", frayed: "Some sites kept a booking. They are listed.",
    };
    return {
      ok: ["held", "committed"].includes(txn.phase) || (txn.phase === "released" && txn.why === "You let go."),
      agreement_id: txn.id, phase: txn.phase, meaning: words[txn.phase], ...(txn.why && !["held", "committed"].includes(txn.phase) ? { reason: txn.why.replace(/^(\w+)(?= (could|did))/, (id) => (PARTNERS.some((p) => p.id === id) ? name(id) : id)) } : {}),
      date: txn.parties[0].request.date, guests: txn.parties[0].request.guests, total: txn.parties.reduce((s, p) => s + (p.price ?? 0), 0),
      sites: txn.parties.map((p) => ({ site: name(p.peer), state: p.state, price: p.price, ...(p.ref ? { reference: p.ref } : {}), ...(p.reason ? { reason: p.reason } : {}) })),
    };
  }

  state() {
    return {
      guests: this.guests, partners: PARTNERS.map(({ name, role, line, origin }) => ({ name, role, line, page: `${origin}/` })),
      contact_allowed: this.agreed, busy: this.busy,
      dates_that_work: this.options.filter((o) => o.works).map((o) => ({ date: o.date, total: o.total })),
      agreement: this.agreement ? { ...this.report(), ...(this.agreement.phase === "committed" ? { free_to_cancel: this.cancellable } : {}) } : null,
    };
  }

  ledger() {
    return this.agreement ? { ...this.report(), steps: this.agreement.log.map((e) => ({ seconds: Math.round((e.at - this.agreement.startedAt) / 100) / 10, step: e.type, ...(e.peer ? { site: PARTNERS.find((p) => p.id === e.peer).name } : {}), ...(e.reason ? { reason: e.reason } : {}) })).slice(-60) } : { ok: false, reason: "This browser's ledger is empty." };
  }
}
