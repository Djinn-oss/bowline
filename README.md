# Bowline

**Four sites. One yes. Or nothing happened.**

[![test](https://github.com/Djinn-oss/bowline/actions/workflows/test.yml/badge.svg)](https://github.com/Djinn-oss/bowline/actions/workflows/test.yml)
[![license](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)
![dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)
[![protocol](https://img.shields.io/badge/protocol-bowline%2F1-f4c64e)](docs/PROTOCOL.md)

Agents can already ask many websites for information. Acting on several of them at once is harder: the hall books, the caterer's reply gets lost, and you own half a wedding.

Bowline is a small library and protocol for agreements across independent agentic websites. Every site books, or none does. If the network makes that impossible, Bowline names the site that kept a booking.

**Live demo:** https://bowline-desk.vercel.app/ (no key needed)

![The Bowline desk with four sites tied into one agreement](docs/screenshots/tied.png)

## Try it in one minute

1. Press **Find a date that works for all four** and pick a date.
2. Under **Make it go wrong**, make one site lose its reply, break its hold or go dark. You can also have the tab reload half way.
3. Press **Book all four** and watch the ropes and the step list.
4. Press **Run the agents without a key** to see the published agent network do the same job, including a question to another site's own agent.

## How it works

```mermaid
flowchart LR
  V[Visitor] -- one yes --> D
  subgraph Desk[bowline-desk]
    A[bowline_guide, terms_reader, recovery_officer] --> D[Coordinator and journal]
  end
  A -. asks .-> P[Partner sites' own agents]
  D -- hold, commit, status, undo --> H[Fernhill Barn]
  D --> F[The Copper Ladle]
  D --> B[The Night Owls]
  D --> S[Loop Shuttles]
```

1. **Hold.** Each site holds the date for free, for ten minutes.
2. **Decide.** The visitor says yes once. The decision goes into a journal before any site hears it.
3. **Commit.** Each site books. If a reply is lost, Bowline asks the site what happened. It never sends a booking again until the site says it did not happen.
4. **Or go back.** If one site is out, every booking is undone within its free cancellation window.

A reload or a crash changes nothing: the page reads its journal and goes on. The full rules are in [docs/PROTOCOL.md](docs/PROTOCOL.md).

### Does it hold up?

`npm run drill` runs 20,000 agreements with random failures on a virtual clock, then compares the desk's report with each site's own records.

| 20,000 agreements, seed 1 | One site after another | Bowline |
| --- | ---: | ---: |
| All four booked | 4,381 | 6,525 |
| Nothing booked | 6,350 | 13,315 |
| Part booked | 9,269 | 160, each one named |
| Wrong report | not measured | 0 |

The failure rate is far above real life, on purpose. The comparison is a plain agent loop with no recovery of its own.

## The library

[`packages/bowline`](packages/bowline) is the reusable part: plain ES modules, no dependencies, Apache-2.0. A site that wants to be bookable writes one rule and one manifest entry:

```js
serveParticipant(new Participant({
  name: "Your shop",
  quote: ({ date, guests }, { taken }) =>
    isFree(date, taken) ? { ok: true, price: priceFor(guests) } : { ok: false, reason: "Booked up." },
}), { callers: ["https://a-desk-you-trust.example"] });
```

```json
"bowline": { "version": 1, "participant": "./bowline/participant.html" }
```

The [library guide](packages/bowline/README.md) covers both sides. The live desk has a **Check a site** tool that tests any participant and never books.

## On the Agentic Web

All five sites are agentic sites in their own right.

| What the spec asks for | Here |
| --- | --- |
| Public manifest and network JSON with CORS | `agent-manifest.json` and `*.network.json` on each origin |
| Network runs in the visitor's browser | The reference runtime, unmodified, in [`vendor/agentic-web`](vendor/agentic-web) |
| Grounded tools | Nine site actions on the desk, one on each partner |
| Calls other agentic sites | The guide consults the partners' published networks, after the visitor agrees |
| Callable by other sites | Every site shares read actions through the standard action bridge |
| Visitor's own model key | Otari, OpenAI, Anthropic, OpenRouter and others, kept in the visitor's browser |
| Consent before irreversible steps | The booking has its own confirmation. The booking name never reaches an agent |

Bowline itself is an extension. The spec leaves cross-site writes open.

## Run it locally

You need Node 22 or newer. There is nothing to install.

```sh
npm run dev     # five sites on ports 4100 to 4104; open http://localhost:4100
npm test        # library tests
npm run drill   # the failure drill
npm run build   # production build in dist/
npm run deploy  # publish, see DEPLOY.md
```

```
packages/bowline   the library and its tests
sites/desk         the desk: page, agents, site actions
sites/vendor       one template and four price lists
scripts            build, local server, drill, deploy
vendor             the reference runtime
```

## What is real and what is not

- The four businesses are invented, and nothing is paid.
- The keyless run uses a scripted planner in place of a model. The network, the tools and the calls between sites are the real ones. With a key, a real model makes the choices.
- The sites keep records in browser storage, because static hosting has no server. A real business passes the library its own store.
- A demo booking stops blocking its date after fifteen minutes, so the four calendars never fill up.
- `Part booked` cannot be reduced to zero by any protocol. [Here is why](docs/PROTOCOL.md#what-it-cannot-do).

## License

Apache-2.0. The runtime in `vendor/agentic-web` comes from [cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web) under Apache-2.0. The fonts are under the SIL Open Font License, with the licenses in `fonts/`.
