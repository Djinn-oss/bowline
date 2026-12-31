// The page: draws the desk and turns clicks into the same Desk calls the agents make.
import { Desk, FAULTS } from "./desk.js";
import { Stage } from "./stage.js";
import { PARTNERS } from "./partners.js";
import { openPeer } from "./lib/connect.js";
import { checkParticipant } from "./lib/check.js";
import { runDrill } from "./lib/drill.js";

export const desk = new Desk();
const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const node = Object.assign(document.createElement(tag), props); node.append(...kids.filter((k) => k != null)); return node; };
const money = (n) => `$${Number(n).toLocaleString("en-US")}`;
const shortDay = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const longDay = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const nice = (date, form = longDay) => form.format(new Date(date));
const nameOf = (id) => PARTNERS.find((p) => p.id === id).name;
let asking = false;
let resumed = false;
let nextTry = 0;

// ---- dialogs -------------------------------------------------------------------------

/** One question at a time, on this page's own dialog. Focus starts on the title, so a stray Enter approves nothing. */
let questions = Promise.resolve();
export function askVisitor({ title, text, body = [], yes, no }) {
  const show = () => new Promise((resolve) => {
    const dialog = $("#ask");
    $("#ask-title").textContent = title; $("#ask-text").textContent = text;
    $("#ask-body").replaceChildren(...body); $("#ask-yes").textContent = yes; $("#ask-no").textContent = no;
    dialog.returnValue = "no";
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "yes"), { once: true });
    dialog.showModal();
  });
  const answer = questions.then(show);
  questions = answer.catch(() => {});
  return answer;
}
const row = (term, value, what) => el("div", {}, el("dt", { textContent: term }), el("dd", { textContent: value }), what ? el("dd", { className: "what", textContent: what }) : null);
const lines = (rows, total) => el("dl", { className: "lines" }, ...rows, total == null ? null : Object.assign(row("Total", money(total)), { className: "sum" }));

desk.ask.contact = ({ guests }) => askVisitor({
  title: "Ask these four sites?",
  text: `Each one gets twelve dates and the number of guests (${guests}). Nothing else leaves this page. The answer covers this visit.`,
  body: [lines(PARTNERS.map((p) => row(p.name, "", new URL(p.origin).host)))], yes: "Ask them", no: "Don’t ask",
});
desk.ask.hold = ({ date, guests, lines: offers, total }) => askVisitor({
  title: `Hold ${nice(date)}?`,
  text: `An agent wants to place a free hold for ${guests} guests at each site. Holds lapse after ten minutes.`,
  body: [lines(offers.map((o) => row(o.partner.name, money(o.price), new URL(o.partner.origin).host)), total)], yes: "Hold all four", no: "Don’t hold",
});
/** The one yes. The visitor types the booking name here, so it never reaches an agent. */
export async function confirmBooking() {
  const txn = desk.agreement;
  const name = el("input", { type: "text", value: desk.contactName, maxLength: 80, autocomplete: "name" });
  const answer = await askVisitor({
    title: "Book all four?",
    text: `${nice(txn.parties[0].request.date)}, ${txn.parties[0].request.guests} guests. Every site books, or none does. You can take it back for free for fifteen minutes.`,
    body: [lines(txn.parties.map((p) => row(nameOf(p.peer), money(p.price), `Gets the date, the guest count and your name, at ${new URL(PARTNERS.find((v) => v.id === p.peer).origin).host}`)), desk.total()),
      el("label", { className: "name" }, "Name on the booking", name, el("small", { textContent: "Goes to the four sites. No agent sees it." }))],
    yes: `Book all four for ${money(desk.total())}`, no: "Not yet",
  });
  if (answer) desk.contactName = name.value.trim() || "Guest";
  return answer;
}

// ---- the stage -----------------------------------------------------------------------

const cards = PARTNERS.map((p) => {
  const card = el("article", { className: "card" }, el("p", { className: "role", textContent: p.role }), el("h3", {}, el("a", { href: `${p.origin}/`, target: "_blank", rel: "noopener", textContent: p.name })), el("p", { className: "state" }));
  card.style.setProperty("--accent", p.accent);
  return card;
});
$("#cards").append(...cards);
const stage = new Stage($("#ropes"), cards, $(".hub"));

const WORDS = {
  asked: ["Placing a hold", ""], held: ["Held", "free, nothing booked"], sending: ["Booking", ""], unsure: ["No answer", "asking what happened"],
  committed: ["Booked", ""], broken: ["Broke its hold", ""], refused: ["Said no", ""], clear: ["Let go", "nothing booked"], lapsing: ["Let go", "its hold lapses by itself"], stuck: ["Kept the booking", ""],
};
function partyLook(p, txn) {
  if (p.state === "held" && txn.phase === "committing" && p.sent) return "sending";
  return p.state;
}
function drawStage() {
  const txn = desk.agreement;
  PARTNERS.forEach((p, i) => {
    const card = cards[i]; const out = card.querySelector(".state");
    if (!txn) {
      const seen = desk.options.filter((o) => o.answers[p.id]); const free = seen.filter((o) => o.answers[p.id].ok).length; const silent = seen.some((o) => o.answers[p.id].unknown);
      stage.set(i, asking ? "asking" : seen.length ? "asked" : "idle");
      card.dataset.state = "";
      out.replaceChildren(...(asking ? ["Checking its calendar"] : silent ? ["Did not answer"] : seen.length ? [el("b", { textContent: `${free} of ${seen.length}` }), " dates free"] : [p.short]));
      return;
    }
    const party = txn.parties.find((x) => x.peer === p.id); const look = partyLook(party, txn);
    stage.set(i, look === "asked" ? "asking" : look);
    card.dataset.state = look;
    const [word, sub] = WORDS[look];
    const detail = party.ref && look === "committed" ? `ref ${party.ref}` : party.reason && ["broken", "refused", "stuck"].includes(look) ? party.reason : sub;
    out.replaceChildren(el("b", { textContent: word }), detail ? (look === "broken" || look === "refused" || look === "stuck" ? `. ${detail}` : `, ${detail}`) : "");
  });
  stage.tie(txn?.phase === "committed");
  const [word, sub] = hubWords(txn);
  if ($("#hub-word").textContent !== word) $("#hub-word").textContent = word;
  $("#hub-sub").textContent = sub;
}
function hubWords(txn) {
  if (!txn) return asking ? ["Asking", "48 questions, four sites"] : desk.silent().length ? ["No answer", "from every site yet"] : desk.options.length ? [`${desk.options.filter((o) => o.works).length} dates work`, "for all four"] : ["Nothing tied", "yet"];
  const done = txn.parties.filter((p) => p.state === "committed").length;
  return {
    holding: ["Holding", "all or none"], held: ["All held", "nothing booked"], committing: txn.parties.some((p) => p.state === "unsure") ? ["Waiting", `${done} booked, asking the rest`] : ["Booking", `${done} of 4`],
    unwinding: ["Going back", "at every site"], committed: ["Tied", "all four booked"], released: ["Untied", "nothing is booked"], frayed: ["Frayed", "see the list"],
  }[txn.phase];
}

// ---- the panel -----------------------------------------------------------------------

const button = (textContent, onclick, className = "") => el("button", { type: "button", textContent, onclick, className, disabled: !!desk.busy });
let panelKey = "";
function drawPanel() {
  const txn = desk.agreement; const body = $("#panel-body");
  const put = (title, text, kids = [], actions = []) => { $("#panel-title").textContent = title; $("#panel-text").textContent = text; body.replaceChildren(...kids); $("#panel-actions").replaceChildren(...actions); };
  const key = JSON.stringify([desk.busy, asking, resumed, desk.cancellable, txn && [txn.id, txn.phase, txn.why, txn.parties.map((p) => [p.state, p.price, p.ref])], desk.options.map((o) => [o.date, o.works, Object.keys(o.answers).length]), desk.guests]);
  if (key === panelKey) return;
  panelKey = key;

  if (!txn && !desk.options.length) {
    const guests = el("input", { type: "number", min: 1, max: 400, value: desk.guests, id: "guest-count" });
    return put("Find a new date", "Bowline asks each site’s own page. They answer from their own calendars.", [el("label", { className: "guests" }, "How many guests?", guests),
      el("ol", { className: "how" }, ...[["Ask", "Each site names its price for twelve dates."], ["Hold", "You pick a date. All four hold it for free, for ten minutes."], ["Book", "You say yes once. All four book, or none does, even if a site fails half way."]].map(([b, t]) => el("li", {}, el("span", {}, el("b", { textContent: b }), t))))],
      [button("Find a date that works for all four", () => desk.findDates({ guests: guests.valueAsNumber }).then(complain))]);
  }
  if (!txn) {
    const working = desk.options.filter((o) => o.works);
    const quiet = asking ? [] : desk.silent();
    if (quiet.length && !working.length) {
      return put(quiet.length === 1 ? `${quiet[0].name} did not answer` : `${quiet.length} sites did not answer`, "The connection may be slow. That is not a no, and nothing was held.",
        [lines(quiet.map((p) => row(p.name, "", new URL(p.origin).host)))], [button("Ask again", () => desk.findDates({ guests: desk.guests }).then(complain)), button("Change the guest count", startOver, "quiet")]);
    }
    const head = el("tr", {}, el("th", { textContent: "Date" }), ...PARTNERS.map((p) => el("th", { textContent: p.role.replace("The ", "").replace("ride home", "ride") })), el("th", { textContent: "All four" }));
    const rows = desk.options.map((o, i) => {
      const dots = PARTNERS.map((p) => { const a = o.answers[p.id]; const i = el("i", { className: a ? (a.ok ? "yes" : "no") : "wait", title: a ? (a.ok ? money(a.price) : a.reason) : "Asking" }); i.style.setProperty("--accent", p.accent); i.setAttribute("role", "img"); i.setAttribute("aria-label", `${p.name}: ${i.title}`); return el("td", { className: "dot" }, i); });
      return el("tr", { className: `${o.works ? "works" : ""} ${i && i % 3 === 0 ? "gap" : ""}` }, el("td", { textContent: nice(o.date, shortDay) }), ...dots, el("td", {}, o.works ? button(`Hold, ${money(o.total)}`, () => desk.holdDate({ date: o.date }, { approved: true }).then(complain)) : el("span", { className: "none", textContent: o.works === false ? "no" : "" })));
    });
    return put(asking ? "Asking all four" : working.length ? "Pick a date to hold" : "No date works for all four", asking ? "Each site answers for itself." : working.length ? `A hold for ${desk.guests} guests is free at each site and lapses after ten minutes.` : "Try a different number of guests.",
      [el("table", { className: "dates" }, el("thead", {}, head), el("tbody", {}, ...rows))], asking ? [] : [button("Change the guest count", startOver, "quiet")]);
  }
  const list = lines(txn.parties.map((p) => row(nameOf(p.peer), p.price ? money(p.price) : "", p.summary)), desk.total() || null);
  const day = nice(txn.parties[0].request.date);
  const why = desk.report().reason ?? "";
  const views = {
    holding: ["Placing four free holds", `${day}. If one site says no, the others let go.`, [list], []],
    held: [`${day} is held`, "", [el("p", { className: "timer", id: "timer" }), list], [button("Book all four", async () => { const total = desk.total(); if (await confirmBooking()) complain(await desk.bookAll({ agreementId: txn.id, total })); }), button("Let go", () => desk.letGo().then(complain), "quiet")]],
    committing: [desk.busy ? "Booking all four" : "One site hasn’t answered", desk.busy && !resumed ? "Your yes is written down in this browser before any site hears it." : resumed ? "This tab closed half way. Your yes was already written down, so the desk is asking each site what it did." : "The desk won’t guess, and won’t book twice. It keeps asking until the site says what happened.", [list], desk.busy ? [] : [button("Ask again now", () => desk.settle())]],
    unwinding: ["Taking it all back", why, [list], desk.busy ? [] : [button("Try again now", () => desk.settle())]],
    committed: [`${day}. It’s on.`, `${resumed ? "The tab closed half way, and all four sites still ended up booked." : "All four sites are booked."} ${desk.cancellable ? "Free to cancel for fifteen minutes." : "The free cancellation window has closed."}`, [list],
      [...(desk.cancellable ? [button("Take it all back", () => desk.letGo().then(complain), "quiet")] : []), button("Plan another event", startOver, "quiet")]],
    released: ["Nothing is booked", `${why} No site has a booking, and you owe nothing.`.trim(), [], [button("Find another date", startOver)]],
    frayed: ["One site kept its booking", `${why} Contact the site below to cancel it.`, [lines(txn.parties.filter((p) => p.state === "stuck").map((p) => row(nameOf(p.peer), `ref ${p.ref}`, p.reason)))], [button("Start over", startOver)]],
  };
  return put(...views[txn.phase]);
}
function complain(result) { if (result && result.ok === false && result.reason && !desk.agreement) $("#panel-text").textContent = result.reason; }
function startOver() {
  desk.agreement = null; desk.options = []; resumed = false; draw();
}

// ---- the ledger ----------------------------------------------------------------------

const STEPS = {
  hold_sent: ["", (n) => `Asked ${n} for a free hold`], held: ["ok", (n) => `${n} holds the date`], hold_refused: ["bad", (n, e) => `${n} said no: ${e.reason}`], hold_unknown: ["odd", (n) => `${n} did not answer the hold`],
  all_held: ["ok", () => "All four hold. Waiting for your yes"], decided: ["good", () => "You said yes. Written down before any site hears it"], commit_sent: ["", (n) => `Told ${n} to book`],
  booked: ["good", (n, e) => `${n} booked, ref ${e.ref}`], commit_unknown: ["odd", (n) => `No reply from ${n}. It may or may not have booked`], asking: ["odd", (n) => `Asked ${n} what happened. Sent nothing new`], not_yet: ["", (n) => `${n} says it has not booked yet, so it is safe to send`],
  commit_refused: ["bad", (n, e) => `${n} broke its hold: ${e.reason}`], turning_back: ["bad", () => "One site is out, so all are out. Going back"], in_doubt: ["odd", () => "Still unknown at one site. Will ask again"],
  let_go: ["", (n) => `${n} let go`], undo_unknown: ["odd", (n) => `${n} did not confirm letting go`], stuck: ["bad", (n, e) => `${n} kept its booking, ref ${e.ref}`],
  committed: ["good", () => "Tied. All four are booked"], released: ["ok", () => "Untied. Nothing is booked anywhere"], frayed: ["bad", () => "Frayed. One site kept a booking"], unwinding: ["odd", () => "Not every site has confirmed. Will ask again"],
};
let drawn = "";
function drawLedger() {
  const txn = desk.agreement; const list = $("#ledger");
  const key = txn ? `${txn.id}:${txn.log.length}` : "";
  if (key === drawn && list.children.length) return;
  drawn = key;
  if (!txn) { list.replaceChildren(el("li", { className: "empty", textContent: "Every message to every site shows up here once you hold a date." })); return; }
  list.replaceChildren(...txn.log.map((e) => { const [tone, say] = STEPS[e.type] ?? ["", () => e.type]; return el("li", { className: tone }, el("time", { textContent: `${((e.at - txn.startedAt) / 1000).toFixed(1)} s` }), el("span", { textContent: say(e.peer ? nameOf(e.peer) : "", e) })); }));
  list.scrollTop = list.scrollHeight;
}

// ---- faults --------------------------------------------------------------------------

const selects = PARTNERS.map((p) => { const select = el("select", { onchange: () => desk.setFault(p.id, select.value) }, ...Object.entries(FAULTS).map(([value, textContent]) => el("option", { value, textContent }))); $("#faults").append(el("label", {}, p.name, select)); return select; });
$("#reload").addEventListener("change", (e) => { desk.reloadHalfway = e.target.checked; });

function draw() {
  drawStage(); drawPanel(); drawLedger();
  selects.forEach((s, i) => { s.value = desk.faults[PARTNERS[i].id]; });
}
desk.addEventListener("asking", () => { asking = true; resumed = false; });
desk.addEventListener("asked", () => { asking = false; });
desk.addEventListener("resumed", () => { resumed = true; });
desk.addEventListener("reload", () => location.reload());
desk.addEventListener("change", draw);
setInterval(() => {
  const txn = desk.agreement; const timer = $("#timer");
  if (timer && txn?.phase === "held") {
    const left = Math.max(0, Math.min(...txn.parties.map((p) => p.until)) - Date.now());
    timer.textContent = `The holds lapse in ${Math.floor(left / 60_000)}:${String(Math.floor(left / 1000) % 60).padStart(2, "0")}`;
    if (left < 20_000 && !desk.busy) desk.letGo();
  }
  if (txn?.phase === "committed") drawPanel(); // the button to take it back goes when the window closes
  // An agreement in doubt keeps asking by itself, less and less often.
  if (!desk.busy && desk.open && ["committing", "unwinding"].includes(txn.phase) && Date.now() > nextTry) {
    const age = Date.now() - txn.log.at(-1).at;
    nextTry = Date.now() + Math.min(60_000, 3_000 + age);
    desk.settle();
  }
}, 500);

// ---- the drill -----------------------------------------------------------------------

function bar(title, parts, total) {
  const track = el("div", { className: "track" }, ...parts.filter(([, n]) => n).map(([, n, color]) => { const s = el("span"); s.style.cssText = `flex:${n};background:${color}`; return s; }));
  track.setAttribute("aria-hidden", "true");
  return el("div", { className: "bar" }, el("h3", { textContent: title }), track, el("ul", {}, ...parts.map(([label, n, color]) => { const li = el("li", {}, el("b", { textContent: `${n.toLocaleString("en-US")} ` }), label, ` (${Math.round((n / total) * 100)}%)`); li.style.setProperty("--c", color); return li; })));
}
function drawDrill(r, done) {
  const gold = "#f4c64e"; const calm = "#4f7a78"; const bad = "#f0695c";
  $("#drill-out").replaceChildren(
    bar("Booking one site after another", [["all four booked", r.naiveAll, gold], ["nothing booked", r.naiveNone, calm], ["left half-booked", r.naiveHalf, bad]], r.runs),
    bar("Bowline", [["all four booked", r.all, gold], ["nothing booked", r.none, calm], ["partly booked, and says so", r.reported, bad]], r.runs),
    ...(done ? [el("p", { className: "drill-line", textContent: `${r.faults.toLocaleString("en-US")} failures. Bowline’s report was wrong ${r.lie} times.` }),
      el("p", { className: "drill-note", textContent: `A simulation with random failures, seed ${r.seed}. After each run it compares the desk’s report with the sites’ own records. “Partly booked” happens when a site stays dark for longer than the free cancellation window. No protocol can prevent that, so the desk names the site instead.` })] : []));
}
$("#drill-run").addEventListener("click", async (event) => {
  const run = event.currentTarget; run.disabled = true;
  const seed = 1 + Math.floor(Math.random() * 1_000_000);
  try { drawDrill(await runDrill({ runs: 2_000, seed, every: 50, onProgress: (r) => drawDrill(r, false) }), true); } finally { run.disabled = false; run.textContent = "Run 2,000 more"; }
});

// ---- check a site --------------------------------------------------------------------

$("#check-url").value = `${PARTNERS[0].origin}/`;
$("#check").addEventListener("submit", async (event) => {
  event.preventDefault();
  const out = $("#check-out"); out.replaceChildren();
  const show = ({ name, ok, detail }) => out.append(el("li", {}, el("span", { className: ok ? "pass" : "fail", textContent: ok ? "Pass" : "Fail" }), el("span", {}, name, detail ? el("small", { textContent: String(detail) }) : null)));
  const go = event.submitter; if (go) go.disabled = true;
  let peer;
  try { peer = await openPeer($("#check-url").value); show({ name: "Lists its agreement desk in agent-manifest.json", ok: true, detail: peer.url }); await checkParticipant(peer, { onResult: show }); }
  catch (error) { show({ name: "Lists its agreement desk in agent-manifest.json", ok: false, detail: error.message }); }
  finally { peer?.close(); if (go) go.disabled = false; }
});

draw();
await document.fonts?.ready;
stage.measure();
desk.resume();
