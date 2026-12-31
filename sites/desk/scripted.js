// Runs the published agent network with no AI key. The runtime, the agents, their tools and
// the partner sites are the real ones. Only the model is replaced: this planner picks the
// next tool from what the earlier tools returned.

const nice = (date) => new Date(`${date}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

class ScriptedPlanner {
  constructor(trace) { this.trace = trace; this.mock = true; this.baseUrl = "browser://scripted"; this.calls = 0; }

  async chat({ messages, tools, origin, parentSpan, onContentDelta }) {
    const span = this.trace.start("model_call", { parent: parentSpan, origin, model: "scripted planner, no AI", mock: true });
    const step = this.next(messages, (tools ?? []).map((t) => t.function.name));
    this.trace.end(span, { finishReason: step.tool ? "tool_calls" : "stop", mock: true, toolCalls: step.tool ? [step.tool] : [] });
    if (step.say) { onContentDelta?.(step.say); return { content: step.say, toolCalls: [], finishReason: "stop", usage: null, model: "scripted" }; }
    return { content: "", toolCalls: [{ id: `scripted-${++this.calls}`, type: "function", function: { name: step.tool, arguments: JSON.stringify(step.args ?? {}) } }], finishReason: "tool_calls", usage: null, model: "scripted" };
  }

  /** Each agent is known by the tools it was offered. */
  next(messages, offered) {
    const results = {};
    for (const m of messages) if (m.role === "tool") { try { const v = JSON.parse(m.content); results[m.name] = v?.result ?? v; } catch { results[m.name] = m.content; } }
    if (offered.includes("website_book_all")) return this.guide(results, offered.find((n) => n.includes("copper_ladle")));
    if (offered.includes("website_get_terms")) return this.terms(results);
    if (offered.includes("website_get_offer")) return this.partner(results, messages);
    return { say: "Nothing to recover." };
  }

  guide(r, kitchen) {
    const state = r.website_get_desk_state;
    if (!state) return { tool: "website_get_desk_state" };
    if (state.agreement && ["holding", "committing", "unwinding"].includes(state.agreement.phase)) return { say: "An agreement is still being finished. Let it end, then run me again." };
    if (state.agreement?.phase === "held" && !r.website_let_go) return { tool: "website_let_go" };
    if (state.agreement?.phase === "committed" && !r.website_let_go) return { say: "All four sites are already booked. Take it back first, then run me again." };
    const found = r.website_find_dates;
    if (!found) return { tool: "website_find_dates", args: { guests: state.guests } };
    if (!found.ok) return { say: found.reason ?? "The four sites were not asked." };
    const best = found.dates.filter((d) => d.works).sort((a, b) => a.total - b.total)[0];
    if (!best && found.did_not_answer) return { say: `${found.did_not_answer.join(", ")} did not answer, so I held nothing. Run me again to ask once more.` };
    if (!best) return { say: "No date works for all four sites, so I held nothing." };
    if (!r.terms_reader) return { tool: "terms_reader", args: { request: "How long does a hold last, and what does taking a booking back cost?" } };
    if (kitchen && !r[kitchen]) return { tool: kitchen, args: { request: `What is included for ${state.guests} guests on ${best.date}, and what does it cost?` } };
    const held = r.website_hold_date;
    if (!held) return { tool: "website_hold_date", args: { date: best.date } };
    if (held.phase !== "held") return { say: held.reason ?? "The date could not be held, so nothing is booked." };
    const booked = r.website_book_all;
    if (!booked) return { tool: "website_book_all", args: { agreementId: held.agreement_id, total: held.total } };
    if (booked.phase === "committed") return { say: `Booked for ${nice(booked.date)}: ${booked.sites.map((s) => `${s.site} (${s.reference})`).join(", ")}. The total is $${booked.total.toLocaleString("en-US")}. You can take it back for free for fifteen minutes.` };
    if (booked.phase) return { say: `${booked.meaning} ${booked.reason ?? ""}`.trim() };
    return { say: `You did not confirm, so nothing is booked. The hold on ${held.date} lapses by itself.` };
  }

  terms(r) {
    const t = r.website_get_terms;
    return t ? { say: `Holds: ${t.hold} Taking it back: ${t.taking_it_back}` } : { tool: "website_get_terms" };
  }

  /** The Copper Ladle's own agent: its published network and its own action, run in this tab. */
  partner(r, messages) {
    const asked = messages.map((m) => String(m.content ?? "")).join("\n");
    const offer = r.website_get_offer;
    if (!offer) return { tool: "website_get_offer", args: { guests: Number(/for (\d+) guests on/.exec(asked)?.[1] ?? 90) } };
    const day = offer.dates?.find((d) => asked.includes(`guests on ${d.date}`));
    if (!day?.free) return { say: day?.reason ?? "That date is not on the calendar." };
    return { say: `${offer.name} is free on ${nice(day.date)} for $${day.price.toLocaleString("en-US")}. ${Object.entries(offer.facts).map(([k, v]) => `${k}: ${v}.`).join(" ")}` };
  }
}

const NAMES = { bowline_guide: "Guide", terms_reader: "Terms reader", recovery_officer: "Recovery officer", kitchen_lead: "Copper Ladle’s agent" };
const TOOLS = {
  website_get_desk_state: "reads the desk", website_find_dates: "asks all four sites for prices", website_hold_date: "holds the cheapest date that works", website_book_all: "asks you to confirm the booking",
  website_let_go: "lets go of the old hold", website_get_terms: "reads the terms", terms_reader: "asks the terms reader about holds and refunds", website_get_offer: "reads its own site’s price list and calendar",
};

export async function runScripted({ engine, trace, button, log, askPartner }) {
  button.disabled = true;
  log.hidden = false;
  log.replaceChildren();
  const add = (who, what, className = "") => { const li = document.createElement("li"); li.className = className; const b = document.createElement("b"); b.textContent = who; const s = document.createElement("span"); s.textContent = what; li.append(b, s); log.append(li); };
  const agents = new Map();
  const watch = ({ detail: e }) => {
    const name = e.tool ?? e.name ?? "";
    if (e.phase === "end" && e.kind === "remote_call" && e.responsePreview) add("Copper Ladle’s agent", e.responsePreview);
    if (e.phase === "error" || e.status === "error") add("Trouble", e.error ?? name);
    if (e.phase !== "start") return;
    if (e.kind === "agent") agents.set(e.id, e.agent ?? e.name);
    else if (e.kind === "remote_call") add("Guide", `asks ${e.brand}’s own agent what is included`);
    else if (e.kind === "tool" && !name.includes("copper_ladle")) add(NAMES[agents.get(e.parent)] ?? "Agent", TOOLS[name] ?? name);
  };

  // Everything the planner replaces is put back afterwards, so a chat with a real model
  // never meets a scripted answer.
  const badge = document.querySelector("#agent-app .ns-llmbadge");
  const look = badge && { className: badge.className, textContent: badge.textContent, title: badge.title };
  const { history, registry, agentRunner, mockLLM, onConsent, _compile } = engine;
  const { llm } = engine.top;
  const planner = new ScriptedPlanner(trace);
  Object.assign(engine, {
    history: [], registry: new registry.constructor({ maxDepth: registry.maxDepth, trace }), agentRunner: null, mockLLM: true, onConsent: askPartner,
    _compile: async (...args) => ({ ...await _compile.apply(engine, args), llm: planner }),
  });
  engine.top.llm = planner;
  trace.addEventListener("event", watch);
  try {
    const result = await engine.runTurn("Find the cheapest date that works for all four sites, and book it.");
    add("Guide", result.text, "said");
  } catch (error) { add("Stopped", error.message); }
  finally {
    trace.removeEventListener("event", watch);
    engine.top.llm = llm;
    Object.assign(engine, { history, registry, agentRunner, mockLLM, onConsent, _compile });
    if (badge) Object.assign(badge, look);
    button.disabled = false; button.textContent = "Run them again";
  }
}
