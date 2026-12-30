import { VENDOR, offer } from "./vendor.js";
import { weekendDates } from "./calendar.js";

export function offerAction() {
  return {
    name: "get_offer",
    description: `Read what ${VENDOR.name} offers, with prices, and which of the next four weekends are free for a number of guests. Changes nothing.`,
    effect: "read",
    inputSchema: { type: "object", additionalProperties: false, required: ["guests"], properties: { guests: { type: "integer", minimum: 1, maximum: 400, description: "How many guests." } } },
    execute: ({ guests }) => ({
      name: VENDOR.name, offers: VENDOR.offers, facts: Object.fromEntries(VENDOR.facts), page: new URL("./", import.meta.url).href,
      joins_agreements: "Free ten-minute holds, and free cancellation for fifteen minutes after booking.",
      dates: weekendDates().map((date) => { const a = offer(VENDOR, { date, guests }); return a.ok ? { date, free: true, price: a.price } : { date, free: false, reason: a.reason }; }),
    }),
  };
}
export function registerActions(actions) { actions.register(offerAction()); }
