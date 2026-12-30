// The next four weekends, and which kind of week each one is in.
const DAY = 86_400_000;
export const iso = (ms) => new Date(ms).toISOString().slice(0, 10);

/** Twelve dates: Friday, Saturday and Sunday of four weekends, starting at least five days out. */
export function weekendDates(now = Date.now()) {
  let day = Math.floor(now / DAY) + 5;
  while (new Date(day * DAY).getUTCDay() !== 5) day++;
  return Array.from({ length: 12 }, (_, i) => iso((day + Math.floor(i / 3) * 7 + (i % 3)) * DAY));
}

/** {day: 0 Friday | 1 Saturday | 2 Sunday, odd: boolean}, or null for a weekday or a bad date. */
export function weekendSlot(date) {
  const ms = Date.parse(`${date}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "") || !Number.isFinite(ms) || iso(ms) !== date) return null;
  const sinceFriday = ms / DAY - 1; // 2 January 1970 was a Friday
  const day = ((sinceFriday % 7) + 7) % 7;
  return day > 2 ? null : { day, odd: Math.floor(sinceFriday / 7) % 2 === 1 };
}
export const DAY_NAMES = ["Friday", "Saturday", "Sunday"];
