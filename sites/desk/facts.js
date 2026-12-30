// Facts and pure computation, with no page: the page's agents and the bridge share them.
import { runDrill } from "./lib/drill.js";

export const TERMS = {
  protocol: "bowline/1",
  hold: "Free. It lapses by itself after ten minutes. Each site is told the date and the number of guests.",
  booking: "Each site is told to book, and gets the name the visitor typed. No agent and no AI model sees that name.",
  taking_it_back: "Free at every site for fifteen minutes after booking.",
  promise: "The agreement ends with every site booked, or with none. If a site kept a booking it should not have, the desk names it.",
  if_a_site_goes_silent: "The desk never sends a booking twice on a guess. It asks the site what happened, and sends again only if the site says the booking did not happen.",
  demo: "The four businesses are invented. Nothing is paid, and no real booking is made.",
};

export function drillAction() {
  return {
    name: "run_failure_drill", effect: "read",
    description: "Simulate up to 2000 four-site agreements where replies get lost, sites go dark, holds are broken and the page closes half way. Returns how many ended booked, not booked or falsely reported, next to an agent that books one site after another.",
    inputSchema: { type: "object", additionalProperties: false, required: ["runs"], properties: { runs: { type: "integer", minimum: 10, maximum: 2000, description: "How many agreements to simulate. 500 is plenty." }, seed: { type: "integer", minimum: 1, maximum: 1000000, description: "The same seed gives the same result." } } },
    execute: async ({ runs, seed = 1 }) => {
      const r = await runDrill({ runs, seed });
      return { simulated: r.runs, seed, faults: r.faults, bowline: { booked_everywhere: r.all, booked_nowhere: r.none, partly_booked_and_reported: r.reported, false_reports: r.lie }, one_after_another: { booked_everywhere: r.naiveAll, booked_nowhere: r.naiveNone, left_half_booked: r.naiveHalf } };
    },
  };
}
