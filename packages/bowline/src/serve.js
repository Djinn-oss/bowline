// Puts a Participant behind a page that other sites load in a hidden frame.
//
// The page runs on the participant's own origin with its own code and storage. The browser,
// not the message, says who is calling: every request carries event.origin.

const PROTOCOL = "bowline/1";
const READS = new Set(["describe", "quote"]);

/**
 * @param {import("./participant.js").Participant} participant
 * @param {object} options
 * @param {string[]} options.callers  Exact origins that may hold and commit. Never "*".
 * @param {string[]} [options.readers] Origins that may only describe and quote. "*" is allowed.
 */
export function serveParticipant(participant, { callers, readers = ["*"], target = window }) {
  for (const origin of callers) {
    if (origin === "*" || new URL(origin).origin !== origin) throw new Error(`callers must be exact origins, not ${origin}`);
  }
  const host = target.parent !== target ? target.parent : target.opener;
  if (!host) return;
  let connected = false;
  const announce = () => host.postMessage({ protocol: PROTOCOL, type: "ready" }, "*"); // readiness only
  const timer = setInterval(announce, 200);
  announce();
  target.addEventListener("message", (event) => {
    if (connected || event.source !== host || event.data?.protocol !== PROTOCOL || event.data.type !== "connect" || event.ports.length !== 1) return;
    connected = true;
    clearInterval(timer);
    const caller = event.origin;
    const mayWrite = callers.includes(caller);
    const mayRead = mayWrite || readers.includes("*") || readers.includes(caller);
    const port = event.ports[0];
    port.onmessage = async ({ data }) => {
      if (!Number.isSafeInteger(data?.id)) return;
      let reply;
      try {
        if (JSON.stringify(data.payload ?? {}).length > 16_384) throw new Error("The request is too large.");
        if (READS.has(data.op) ? !mayRead : !mayWrite) reply = { ok: false, code: "caller_refused", reason: `${participant.name} does not take agreements from ${caller}.` };
        else reply = await participant.handle(data.op, data.payload, { caller });
      } catch (error) {
        reply = { ok: false, code: "error", unknown: true, reason: String(error?.message || error) };
      }
      port.postMessage({ id: data.id, reply });
    };
  });
}
