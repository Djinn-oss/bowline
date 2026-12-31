// The caller's side of the wire: reach a participant through a hidden frame on its origin.

const PROTOCOL = "bowline/1";

/**
 * Open a participant page. The frame loads on the first `open` or `call`, never before.
 * Await `open` before a call that has a deadline, so that a slow first load is not taken
 * for a site that does not answer.
 */
export function framePeer({ url, connectMs = 20_000 }) {
  const origin = new URL(url).origin;
  let link = null;
  const connect = () => new Promise((resolve, reject) => {
    const frame = document.createElement("iframe");
    frame.hidden = true;
    frame.title = `Agreement desk at ${origin}`;
    frame.sandbox = "allow-scripts allow-same-origin";
    frame.src = url;
    const stop = () => { clearTimeout(timer); window.removeEventListener("message", greet); };
    const timer = setTimeout(() => { stop(); frame.remove(); reject(new Error(`${origin} did not open its agreement desk.`)); }, connectMs);
    const greet = (event) => {
      if (event.source !== frame.contentWindow || event.origin !== origin || event.data?.protocol !== PROTOCOL || event.data.type !== "ready") return;
      stop();
      const { port1, port2 } = new MessageChannel();
      const waiting = new Map();
      port1.onmessage = ({ data }) => { waiting.get(data?.id)?.(data.reply); waiting.delete(data?.id); };
      frame.contentWindow.postMessage({ protocol: PROTOCOL, type: "connect" }, origin, [port2]);
      resolve({ frame, port: port1, waiting, next: 0 });
    };
    window.addEventListener("message", greet);
    document.body.append(frame);
  });
  const reach = async () => {
    link ??= connect();
    const mine = link;
    try { return await mine; } catch (error) { if (link === mine) link = null; throw error; }
  };
  return {
    url, origin,
    async open() { await reach(); },
    async call(op, payload = {}) {
      const live = await reach();
      const id = ++live.next;
      return new Promise((resolve) => { live.waiting.set(id, resolve); live.port.postMessage({ id, op, payload }); });
    },
    async close() { const live = await link?.catch(() => null); link = null; live?.port.close(); live?.frame.remove(); },
  };
}

/** Find a site's participant page from its public agent-manifest.json, then open it. */
export async function openPeer(siteBase) {
  const base = siteBase.endsWith("/") ? siteBase : `${siteBase}/`;
  const response = await fetch(new URL("agent-manifest.json", base), { credentials: "omit" });
  if (!response.ok) throw new Error(`agent-manifest.json answered ${response.status}.`);
  const manifest = await response.json();
  if (manifest.bowline?.version !== 1 || typeof manifest.bowline.participant !== "string") throw new Error('The manifest has no "bowline" entry, so this site cannot join an agreement yet.');
  const url = new URL(manifest.bowline.participant, base);
  if (url.origin !== new URL(base).origin) throw new Error("The participant page must be on the site's own origin.");
  return framePeer({ url: url.href });
}
