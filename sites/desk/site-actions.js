// What the agents can do on this page. Each action calls the same Desk method as the
// page's own buttons. The ones that change something at another site ask the visitor first.
import { desk } from "./main.js";
import { TERMS, drillAction } from "./facts.js";

const none = { type: "object", additionalProperties: false, properties: {} };
export function registerActions(actions) {
  const add = (name, effect, description, inputSchema, execute, extra = {}) => actions.register({ name, effect, description, inputSchema, execute, ...extra });
  add("get_desk_state", "read", "Read the guest count, the four partner sites with links to their pages, the dates that work for all four, and the current agreement. Changes nothing.", none, () => desk.state());
  add("find_dates", "read", "Ask all four sites for a price on each of the next twelve weekend dates. The visitor is asked once before any site is contacted. Books and holds nothing.",
    { type: "object", additionalProperties: false, required: ["guests"], properties: { guests: { type: "integer", minimum: 1, maximum: 400, description: "How many guests. Use the desk state's number unless the visitor gave another." } } }, (args) => desk.findDates(args));
  add("hold_date", "write", "Place a free hold on one date at all four sites, or at none, only when the visitor asks. The page shows the visitor the four requests first. Holds lapse after ten minutes.",
    { type: "object", additionalProperties: false, required: ["date"], properties: { date: { type: "string", format: "date", description: "A date that find_dates said works." } } }, (args) => desk.holdDate(args));
  add("book_all", "irreversible", "Book the held date at all four sites, or at none. The page asks the visitor to confirm, and they type their own name there, so never ask for it. Takes the agreement id and exact total from the hold.",
    { type: "object", additionalProperties: false, required: ["agreementId", "total"], properties: { agreementId: { type: "string", minLength: 8, maxLength: 80, description: "agreement_id from the hold." }, total: { type: "integer", minimum: 0, description: "The total in dollars from the hold." } } }, (args) => desk.bookAll(args));
  add("let_go", "write", "Let go of the holds, or take back all four bookings while cancelling is still free, only when the visitor asks.", none, () => desk.letGo());
  add("get_terms", "read", "Read what a hold, a booking and a cancellation mean here, and what each site is told at each step.", none, () => TERMS);
  add("get_ledger", "read", "Read every step of the current or last agreement and what is true at each site now.", none, () => desk.ledger());
  add("settle_agreement", "write", "Go on with an unfinished agreement: ask each site what it did, then finish or go back. The visitor already approved it. Never books anything new.", none, () => desk.settle());
  actions.register(drillAction());
}
