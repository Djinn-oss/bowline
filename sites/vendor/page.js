import { VENDOR, offer } from "./vendor.js";
import { weekendDates } from "./calendar.js";

const list = document.querySelector("#calendar");
const guests = document.querySelector("#guests");
const day = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
function draw() {
  list.replaceChildren(...weekendDates().map((date) => {
    const answer = offer(VENDOR, { date, guests: guests.valueAsNumber });
    const item = document.createElement("li");
    item.className = answer.ok ? "yes" : "no";
    const when = document.createElement("b"); when.textContent = day.format(new Date(date));
    const what = document.createElement("span"); what.textContent = answer.ok ? `$${answer.price.toLocaleString("en-US")}` : answer.reason;
    item.append(when, what);
    return item;
  }));
}
guests.addEventListener("input", draw);
draw();
