// Four invented businesses. Each has its own rule for what it can do on a date. The build
// puts exactly one of them on each origin, as vendor.js, so no site can see another's rule.
import { weekendSlot, DAY_NAMES } from "./calendar.js";

/** Checks every site shares: a real weekend date, a sane guest count, and no clash. */
export function basics({ date, guests }, { taken }, limits) {
  const slot = weekendSlot(date);
  if (!slot) return { no: "We only take weekend dates." };
  if (!Number.isInteger(guests) || guests < 1) return { no: "Tell us how many guests." };
  if (guests > limits.max) return { no: `We can host ${limits.max} guests at most.` };
  if (guests < (limits.min ?? 1)) return { no: `Our smallest job is ${limits.min} guests.` };
  if (taken.some((t) => t?.date === date)) return { no: "We already have a booking that day." };
  return { slot };
}

/**
 * Weeks alternate. `open` lists the days (0 Friday, 1 Saturday, 2 Sunday) a business works in
 * each kind of week. `price` and `summary` are its price list.
 */
export const VENDORS = {
  fernhill: { short: "Room for 140 guests",
    name: "Fernhill Barn", network: "fernhill_barn", agent: "barn_keeper", role: "The hall",
    line: "A timber barn on a hill, with room for a hundred and forty.",
    offers: "a barn for weddings and parties", accent: "#b9d38a", ink: "#1d2a16", paper: "#eef3e2",
    facts: [["Room for", "140 guests"], ["Price", "$2,400 a day, $2,900 on Saturdays"], ["Included", "Tables, chairs, a kitchen and the keys until midnight"]],
    limits: { max: 140 }, open: { even: [2], odd: [0, 1, 2] },
    price: { flat: 2400, saturday: 2900 }, summary: "The barn, tables and chairs, 10 am to midnight",
  },
  ladle: { short: "Three courses, served",
    name: "The Copper Ladle", network: "copper_ladle", agent: "kitchen_lead", role: "The food",
    line: "Three courses from a kitchen that fits in one van.",
    offers: "wedding and party catering", accent: "#f2a65e", ink: "#33190b", paper: "#fbeee0",
    facts: [["Per guest", "$38 for three courses"], ["Party size", "40 to 160 guests"], ["Included", "Cooks, servers, plates and the washing up"]],
    limits: { min: 40, max: 160 }, open: { even: [0, 1], odd: [1, 2] },
    price: { perGuest: 38 }, summary: "Three courses, served, with the washing up",
  },
  owls: { short: "Two live sets, with sound",
    name: "The Night Owls", network: "night_owls", agent: "band_manager", role: "The band",
    line: "Five players, two sets, one song you ask for.",
    offers: "a five-piece live band", accent: "#a9a4f0", ink: "#1a1838", paper: "#ecebfb",
    facts: [["Price", "$950 for the evening"], ["Sets", "Two, with a break for speeches"], ["We bring", "Speakers, lights and one microphone for toasts"]],
    limits: { max: 300 }, open: { even: [0, 1, 2], odd: [0, 1] },
    price: { flat: 950 }, summary: "Two live sets, sound and lights",
  },
  loop: { short: "Buses until the last guest",
    name: "Loop Shuttles", network: "loop_shuttles", agent: "dispatcher", role: "The ride home",
    line: "Small buses that keep going round until everyone is home.",
    offers: "shuttle buses for guests", accent: "#7fd0e6", ink: "#0b2830", paper: "#e3f4f8",
    facts: [["Price", "$180 per bus, 50 guests on each"], ["Hours", "From 4 pm until the last guest is home"], ["Fleet", "Four buses"]],
    limits: { max: 200 }, open: { even: [0, 2], odd: [0, 1, 2] },
    price: { per50: 180 }, summary: "Buses looping until the last guest is home",
  },
};

/** One business's answer for one date: {ok, price, summary} or {ok: false, reason}. */
export function offer(vendor, request, context = { taken: [] }) {
  const { no, slot } = basics(request, context, vendor.limits);
  if (no) return { ok: false, reason: no };
  if (!vendor.open[slot.odd ? "odd" : "even"].includes(slot.day)) return { ok: false, reason: `Booked up that ${DAY_NAMES[slot.day]}.` };
  const { flat = 0, saturday, perGuest = 0, per50 = 0 } = vendor.price;
  const price = (slot.day === 1 && saturday ? saturday : flat) + perGuest * request.guests + per50 * Math.ceil(request.guests / 50);
  return { ok: true, price, summary: vendor.summary };
}
