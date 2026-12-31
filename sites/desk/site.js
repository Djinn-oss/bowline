// Boots the agents in this page, on the published network, and gives them this page's dialogs.
import { desk, askVisitor, confirmBooking } from "./main.js";
import { runScripted } from "./scripted.js";

/** The scripted run shows the partner question in this page's own dialog, not in the chat. */
const askPartner = async (info) => await askVisitor({
  title: `Ask ${info.peerLabel}’s agent?`,
  text: `The guide has one question for the agent published at ${info.peerOrigin}: “${info.requestText}”`,
  yes: "Ask it", no: "Skip it",
}) ? "allow" : "decline";

const status = document.querySelector("#assistant-status");
const base = new URL("./", import.meta.url).href;
try {
  const { boot } = await import("./runtime/index.js");
  const { engine, trace } = await boot("#agent-app", { originUrl: base, sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", base).href });
  const review = engine.onActionConfirm;
  engine.onActionConfirm = async (items) => {
    const books = items.filter((i) => i.action === "book_all" && i.origin === location.origin);
    if (!books.length) return review(items);
    if (items.length > 1) throw new Error("Nothing ran. Booking needs its own confirmation, so ask for it on its own.");
    const problem = desk.bookingProblem(books[0].arguments);
    if (problem) throw new Error(problem);
    return confirmBooking();
  };
  const needsKey = !engine.byokKey || engine.byokKey === "demo";
  status.textContent = needsKey ? "The agents are ready. To chat with a real model, add your key in AI model settings." : "The agents are ready.";
  if (!needsKey) {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) first.textContent = "I can find a date that works for a hall, food, a band and shuttles, hold it for free, and book all four together. You approve every step.";
  }
  const scripted = document.querySelector("#scripted-run");
  scripted.addEventListener("click", (event) => runScripted({ engine, trace, button: event.currentTarget, log: document.querySelector("#scripted-log"), askPartner }));
  scripted.textContent = "Run the agents without a key";
  scripted.disabled = false;
} catch (error) {
  status.textContent = "The agents could not load. Everything else on this page still works.";
  document.querySelector("#scripted-run").textContent = "The agents could not load";
  console.error("The agent runtime did not start", error);
}
