# Devpost submission

Copy each block into the matching field. Lines marked **You** need your own input.

## Project name

Bowline: four sites, one yes

## Elevator pitch (under 200 characters)

> Agents can ask many sites. Bowline lets them act on many sites at once: every site books, or none does. A small open library, shown on five live agentic sites.

## Links

- **Try it out:** https://bowline-desk.vercel.app/
- **Source and library:** https://github.com/Djinn-oss/bowline
- **You:** the YouTube link to your video

## About the project

### The problem

A wedding venue floods. The couple needs a new date that works for a hall, a caterer, a band and a shuttle company. An agent can ask all four sites today. Then it starts booking. The hall says yes, the caterer says yes, and the band's reply never arrives. Did the band book? If the agent tries again, it may book twice. If it stops, the couple owns half a wedding.

Any agent that acts on more than one website meets this problem. The Agentic Web spec covers how agents find and consult each other, and leaves writes across sites to extensions. Bowline is that extension.

### What it does

You find a date, hold it at four independent sites for free, and say yes once. Then every site books, or none does.

You can also break it on purpose. Make a site lose its reply, drop its hold or go dark, or have the tab reload with two of the four booked. Four ropes show the state of each site, and a step list shows each message. When a reply is lost, Bowline asks the site what happened. It never sends a booking a second time on a guess.

If the network makes "all or none" impossible, it says so and names the site that kept a booking.

### Try it with no key

- The desk, the failures, the failure drill and the site checker need no AI at all.
- **Run the agents without a key** runs the published agent network in your browser with a scripted planner in the model's place. The agents, their tools and the calls to another site's agent are the real ones.
- To chat with a real model, open **AI model settings** and use Otari, OpenAI, Anthropic, OpenRouter or another provider. The key stays in your browser.

### How it is built

- **Five agentic sites on five origins.** Each has its own public manifest, network JSON, site actions and browser runtime. The desk has three agents: a guide, a terms reader and a recovery officer.
- **It consults other sites' agents.** The guide fetches a partner's published network and runs it in the visitor's tab, after the visitor agrees. The partner's agent answers from its own site's data.
- **Other sites can call it.** Each site shares read actions through the standard action bridge.
- **A protocol with five messages that matter:** quote, hold, commit, undo and status. Each site serves them from a page on its own origin. The browser proves who is calling, and only listed origins may hold or book.
- **A journal.** The decision is written down before any site hears it, so a reload in the middle picks up where it stopped.
- **One confirmation.** Agents can propose a booking but cannot approve it. The name on the booking goes to the four sites and never to an agent.

The reference runtime is used unmodified. The rest is plain JavaScript, HTML and CSS with no dependencies and no build tools beyond Node.

### Does it hold up?

The repository has a failure drill with a virtual clock and a fixed seed. In 20,000 agreements with 73,931 injected failures, a plain loop that books one site after another left 46% half-booked. Bowline left 0.8% part booked and named the sites each time. Its report disagreed with the sites' own records zero times. Anyone can repeat this with `npm run drill`, or press the button on the page for 2,000 fresh runs.

### Challenges

- **"No reply" is not "no".** The library treats a lost reply as its own state, and may only leave that state by reading the site's record.
- **Messages can overtake each other.** A cancellation can arrive before the hold it cancels. Sites leave a marker, so the late hold is refused.
- **Perfection is impossible.** If a site books and then stays dark until free cancellation closes, no protocol can take that booking back. The interface has an honest third ending for it.

### What is not real

The four businesses are invented and nothing is paid. They keep records in browser storage, because static hosting has no server. A real business passes the library its own store.

### What's next

A server adapter for sites with their own database, and a pull request that proposes the `bowline` manifest entry as an optional extension to the spec.

## Community impact

The reusable part is `packages/bowline`: about 37 KB of plain, readable ES modules with no dependencies, under Apache-2.0.

- **For site owners:** write one pricing rule, add one page and one manifest entry, and your site can join agreements with others. The library handles holds, expiry, repeats and cancellations.
- **For agent builders:** `Coordinator` turns several sites into one all-or-nothing step, with crash recovery.
- **For everyone:** a written protocol, a checker that tests any participant without booking, and a drill that finds broken recovery logic.

It is useful wherever a job spans sites: travel, events, moving house, medical referrals, or ordering parts from several suppliers.

Library: https://github.com/Djinn-oss/bowline/tree/main/packages/bowline

## Mozilla Otari

- **You:** Otari account email: `______________________`
- **How Otari is used:** all five networks name hosted Otari as their default router, with `alibaba/qwen3.8-flash`. The settings panel offers **Connect with Otari** for the US and EU regions, so a visitor can approve a key with a spending limit and copy nothing.
- **Feedback on Otari:**

> Static sites call Otari straight from the browser, so a small mistake in the base URL is hard to read: `/v1` instead of `/api/v1` returns a 404 that the browser reports as a CORS error. If that 404 carried CORS headers and a hint with the right path, the page could show the real cause.

**You:** connect your Otari account on the live site and send one message before you submit. The feedback above comes from the hackathon's Otari guide. Replace it if you hit something else yourself.

## Built with

`javascript` `html` `css` `agentic-web` `neuro-san` `otari` `postmessage` `vercel`

## Screenshots to upload

From `docs/screenshots/`: `tied.png` (use as the thumbnail), `lost-reply.png`, `agents.png`, `drill.png`.

## Before you press Submit

- [ ] The live site opens in a private window.
- [ ] The video is public, under two minutes, and in your own voice.
- [ ] The GitHub repository is public.
- [ ] The Otari email is filled in.
- [ ] You meet the age and country rules on the [rules page](https://cognizant-agenticweb.devpost.com/rules).
- [ ] Submitted before 11 January 2027, 16:00 UTC.
