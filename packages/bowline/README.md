# bowline-web

All-or-nothing agreements across independent agentic websites. About 37 KB of plain ES modules, unminified, with no dependencies.

The library is not on npm. Copy `src/` into your site, or load it from a published desk, which serves it with open CORS at `/lib/`.

## Let other sites book you

Add one page to your site, for example `bowline/participant.html`, that runs:

```js
import { Participant, webStore } from "./lib/participant.js";
import { serveParticipant } from "./lib/serve.js";

const shop = new Participant({
  name: "Your shop",
  store: webStore("bowline"),        // or your own {get, put, all} backed by a server
  sampleRequest: { date: "2027-06-05", guests: 40 },
  quote: ({ date, guests }, { taken }) =>
    isFree(date, taken)
      ? { ok: true, price: guests * 20, summary: "Lunch for everyone" }
      : { ok: false, reason: "Booked up that day." },
});

serveParticipant(shop, { callers: ["https://a-desk-you-trust.example"] });
```

Then add one entry to `agent-manifest.json`:

```json
"bowline": { "version": 1, "participant": "./bowline/participant.html" }
```

The library handles holds, expiry, repeats, late messages and cancellations. `quote` is the only rule you write.

## Book several sites as one

```js
import { Coordinator, openPeer, webJournal } from "./lib/index.js";

const desk = new Coordinator({
  peers: {
    hall: await openPeer("https://hall.example"),
    food: await openPeer("https://food.example"),
  },
  journal: webJournal("agreements"),
  onEvent: (event) => console.log(event.type, event.peer),
});

await desk.recover();                 // finish what a crash or reload interrupted
const request = { date: "2027-06-05", guests: 40 };
const held = await desk.hold([{ peer: "hall", request }, { peer: "food", request }]);
if (held.phase === "held" && await visitorSaysYes(held)) {
  const done = await desk.commit(held.id);
  // done.phase is "committed", "released" or "frayed"; otherwise call desk.settle(done.id)
}
```

`peer.open()` loads a partner's page ahead of time. Await it before you hold, so a slow first load does not count against the reply deadline.

If several tabs can share one journal, pass a `lock` built on `navigator.locks`. The demo's `desk.js` shows how.

## Test it

```sh
node --test "test/*.test.mjs"
```

`runDrill({ runs, seed })` runs thousands of agreements with random failures on a virtual clock. It compares the coordinator's report with each site's own records. `checkParticipant(peer)` checks a live site and never books.

The wire format and the promises each side makes are in [`docs/PROTOCOL.md`](../../docs/PROTOCOL.md). Apache-2.0.
