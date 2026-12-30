# The Bowline protocol, `bowline/1`

Bowline lets one page make a single agreement with several independent sites. Either every site books, or none does. When neither can be reached, the page says which sites kept a booking.

It is an extension to the [Agentic Web spec](https://github.com/cognizant-ai-labs/agentic-web). The spec covers how agents find and consult each other. It leaves cross-site writes to extensions, and this is one.

## Discovery

A site that takes agreements adds one entry to its public `agent-manifest.json`:

```json
"bowline": { "version": 1, "participant": "./bowline/participant.html" }
```

`participant` is a page on the site's own origin. A caller loads it in a hidden, sandboxed frame.

## Transport

1. The participant page posts `{protocol: "bowline/1", type: "ready"}` to its parent.
2. The caller answers with `{protocol: "bowline/1", type: "connect"}` and transfers one `MessagePort`.
3. Every request on that port is `{id, op, payload}`. Every reply is `{id, reply}`.

The participant takes the caller's identity from the browser (`event.origin`), never from the message. Holds and commits are accepted only from origins it lists exactly. A wildcard is allowed only for `describe` and `quote`.

## Operations

| Operation | Payload | Changes something? | Reply |
| --- | --- | --- | --- |
| `describe` | none | no | `name`, `holdMs`, `undoMs`, `currency`, `sampleRequest` |
| `quote` | `request` | no | `price`, `summary`, or `ok: false` with a `reason` |
| `hold` | `txn`, `request`, `maxPrice` | yes | `state: "held"`, `price`, `leftMs` |
| `commit` | `txn`, `contact` | yes | `state: "committed"`, `ref`, `leftMs` |
| `undo` | `txn` | yes | `state: "released"` or `"undone"` |
| `status` | `txn` | no | the current `state` |

`request` belongs to the site. Bowline passes it along and does not read it.

## What a site promises

1. **A hold is a promise.** Until `leftMs` runs out, the site will accept the commit at the held price.
2. **Every write can arrive twice.** Each is keyed by the caller's origin and `txn`. The same hold or commit gives the same answer again.
3. **`status` tells the truth and changes nothing.** For an unknown `txn` it answers `none`.
4. **An undo leaves a mark.** If the undo overtakes its own hold on the network, the late hold is refused.
5. **An undo is free for `undoMs` after a commit.** After that the site answers `undo_closed`.

## What the caller does

1. Hold at every site. If any refuses or stays silent, let go everywhere.
2. Get one yes from the visitor.
3. Write the decision to a journal, and only then send the first commit.
4. Before each commit, note in the journal that it is about to leave.
5. When a reply is lost, read `status`. Send the commit again only if the site says `held`.
6. If a site breaks its hold, or stays silent until a free cancellation is about to close, undo everywhere.
7. After a crash or a reload, read the journal and go on from there.

Deadlines are counted from when the caller asked, not from when the reply came. The caller's clock therefore runs out before the site's.

## How an agreement ends

| End | Meaning |
| --- | --- |
| `committed` | Every site booked. |
| `released` | No site has a booking. |
| `frayed` | Some sites kept a booking. The result names them, with their references. |

Until one of these is certain, the agreement stays `committing` or `unwinding`, and `settle` can be called again.

## What it cannot do

`frayed` cannot be designed away. If a site books, and another breaks its hold, and the first then stays dark until its free cancellation closes, no protocol can take the booking back. Bowline makes that case rare and reports it. This is the known limit of atomic commitment over an unreliable network.

A site can also lie. Bowline does not verify that a business honours its reference.

In the demo each site keeps its records in browser storage, because static hosting has no server. A real site passes `Participant` a `store` with `get`, `put` and `all` backed by its own server.

## Check a site

`checkParticipant(peer)` runs ten checks against any participant. It places one hold and lets it go. It never commits.
