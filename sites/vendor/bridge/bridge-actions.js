// The read this site shares with every other agent site, through the standard action bridge.
import { offerAction } from "../site-actions.js";
export function registerActions(actions) {
  actions.register({ ...offerAction(), availability: "bridge", callerOrigins: ["*"] });
}
