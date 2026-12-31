// Checks a site against the protocol from outside. It places one hold and lets it go. It
// never sends a commit, so it cannot book anything.

export async function checkParticipant(peer, { onResult = () => {}, newId = () => crypto.randomUUID() } = {}) {
  const results = [];
  const say = (name, ok, detail = "") => { const r = { name, ok, detail }; results.push(r); onResult(r); return ok; };
  const call = async (op, payload) => {
    const reply = await Promise.race([peer.call(op, payload), new Promise((r) => setTimeout(r, 6_000, { ok: false, reason: "No reply in 6 seconds." }))]);
    return reply && typeof reply === "object" ? reply : { ok: false, reason: "Empty reply." };
  };
  let about;
  try { await peer.open?.(); about = await call("describe"); } catch (error) { say("Opens its agreement desk", false, String(error.message || error)); return results; }
  if (!say("Opens its agreement desk", about.ok && about.protocol === "bowline/1", about.ok ? about.name : about.reason)) return results;
  const timed = Number.isFinite(about.holdMs) && about.holdMs >= 30_000 && Number.isFinite(about.undoMs);
  say("Says how long a hold and a free cancellation last", timed, timed ? `${Math.round(about.holdMs / 60_000)} min and ${Math.round(about.undoMs / 60_000)} min` : "holdMs must be at least 30000, and undoMs a number.");
  const request = about.sampleRequest;
  if (!request) { say("Offers a sample request", false, "Add sampleRequest, so tools can try a hold."); return results; }
  const quote = await call("quote", { request });
  if (!say("Quotes without changing anything", quote.ok && Number.isFinite(quote.price), quote.ok ? `${quote.price} ${quote.currency ?? ""}` : quote.reason)) return results;
  const txn = newId();
  const none = await call("status", { txn });
  if (none.code === "caller_refused") { say("Takes holds from this page", false, "This site only takes agreements from the callers it lists. Everything up to here works."); return results; }
  say("Admits it does not know an unknown agreement", none.state === "none", none.state ?? none.reason);
  const hold = await call("hold", { txn, request, maxPrice: quote.price });
  if (!say("Holds for free, with a deadline", hold.state === "held" && hold.leftMs > 0, hold.reason ?? `${Math.round(hold.leftMs / 1000)} s left`)) return results;
  const again = await call("hold", { txn, request, maxPrice: quote.price });
  say("Treats a repeated hold as the same hold", again.state === "held" && again.leftMs <= hold.leftMs, again.reason ?? "");
  const status = await call("status", { txn });
  say("Reports the hold when asked", status.state === "held", status.state);
  const undo = await call("undo", { txn });
  say("Lets go when asked", ["released", "undone"].includes(undo.state), undo.state ?? undo.reason);
  const late = newId();
  await call("undo", { txn: late });
  const zombie = await call("hold", { txn: late, request });
  say("Refuses a hold that arrives after its release", zombie.ok === false, zombie.ok ? "It placed the late hold." : "");
  if (zombie.ok) await call("undo", { txn: late });
  return results;
}
