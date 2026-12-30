// npm run drill [runs] [seed]: the page's failure drill, from the command line.
import { runDrill } from "../packages/bowline/src/index.js";

const [runs = 20_000, seed = 1] = process.argv.slice(2).map(Number);
const t = await runDrill({ runs, seed });
const share = (n) => `${n.toLocaleString("en-US").padStart(8)}  ${((n / runs) * 100).toFixed(1)}%`;
console.log(`${runs.toLocaleString("en-US")} agreements, ${t.faults.toLocaleString("en-US")} injected failures, seed ${seed}

One site after another, no recovery
  all booked        ${share(t.naiveAll)}
  nothing booked    ${share(t.naiveNone)}
  left half-booked  ${share(t.naiveHalf)}

Bowline
  all booked        ${share(t.all)}
  nothing booked    ${share(t.none)}
  part booked, said ${share(t.reported)}
  still open        ${share(t.open)}
  wrong report      ${share(t.lie)}`);
if (t.lie) { console.error(`Seeds with a wrong report: ${t.badSeeds.join(", ")}`); process.exitCode = 1; }
