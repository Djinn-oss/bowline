// What this desk shares with every other agent site: its terms, and the failure drill.
import { TERMS, drillAction } from "../facts.js";
export function registerActions(actions) {
  const shared = { availability: "bridge", callerOrigins: ["*"] };
  actions.register({ name: "get_terms", effect: "read", description: "Read what a hold, a booking and a cancellation mean in a Bowline agreement.", inputSchema: { type: "object", additionalProperties: false, properties: {} }, execute: () => TERMS, ...shared });
  actions.register({ ...drillAction(), ...shared });
}
