// Everything this site needs to take part in an agreement: its own rule, and one call.
import { Participant, memoryStore, webStore } from "../lib/participant.js";
import { serveParticipant } from "../lib/serve.js";
import { VENDOR, offer } from "../vendor.js";
import { weekendDates } from "../calendar.js";

function store() {
  try { localStorage.setItem("bowline.probe", "1"); localStorage.removeItem("bowline.probe"); return webStore("bowline.records"); }
  catch { return memoryStore(); }
}
serveParticipant(new Participant({
  name: VENDOR.name,
  holdMs: 10 * 60_000,
  undoMs: 15 * 60_000,
  store: store(),
  quote: (request, context) => offer(VENDOR, request, context),
  sampleRequest: { date: weekendDates().find((date) => offer(VENDOR, { date, guests: 90 }).ok), guests: 90 },
}), { callers: ["{{desk}}"], readers: ["*"] });
