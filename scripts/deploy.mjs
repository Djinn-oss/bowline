// Builds the five sites, publishes each to its own Vercel project, and checks what is live.
//   npm run deploy
//   npm run deploy -- --check   only checks what is already published
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI = "npx --yes vercel@69";
const checkOnly = process.argv.includes("--check");
const run = (command, cwd = ROOT) => spawnSync(command, { cwd, shell: true, stdio: "inherit" }).status === 0;
const stop = (message) => { console.error(`\n${message}`); process.exit(1); };

if (!checkOnly && !run("node scripts/build.mjs")) stop("The build failed, so nothing was published.");

const config = JSON.parse(await readFile(path.join(ROOT, "sites.config.json"), "utf8"));
const sites = [...Object.values(config.vendors), config.desk].map((s) => ({ project: s.project, origin: s.origin ?? `https://${s.project}${config.hostSuffix}` }));

/** What is live at an address: our build id, "other" for someone else's site, or null for nothing. */
async function live(origin) {
  try {
    const response = await fetch(`${origin}/build.json`, { cache: "no-store" });
    if (response.ok) return (await response.json().catch(() => null))?.build ?? "other";
    return (await fetch(`${origin}/`, { cache: "no-store" })).ok ? "other" : null;
  } catch { return null; }
}

if (!checkOnly) {
  // Every site carries the addresses of the others, so a taken name has to be caught first.
  const taken = (await Promise.all(sites.map(async (s) => ((await live(s.origin)) === "other" ? s.origin : null)))).filter(Boolean);
  if (taken.length) stop(`Someone else already uses ${taken.join(", ")}.\nChange "project" for that site in sites.config.json, then run this again. Nothing was published.`);
  if (!run(`${CLI} whoami`) && !run(`${CLI} login`)) stop("Vercel sign-in did not finish. Nothing was published.");
  for (const s of sites) {
    console.log(`\nPublishing ${s.project}`);
    if (!run(`${CLI} deploy --prod --yes --create-if-missing --project ${s.project}`, path.join(ROOT, "dist", s.project))) stop(`Vercel did not accept ${s.project}. Its message is above. It is safe to run this again.`);
  }
}

const expected = JSON.parse(await readFile(path.join(ROOT, "dist", config.desk.project, "build.json"), "utf8")).build;
let bad = 0;
console.log("");
for (const s of sites) {
  let found = null;
  for (let i = 0; i < 6 && found !== expected; i++) { if (i) await new Promise((r) => setTimeout(r, 3_000)); found = await live(s.origin); }
  const cors = found === expected && (await fetch(`${s.origin}/agent-manifest.json`)).headers.get("access-control-allow-origin") === "*";
  const ok = found === expected && cors;
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${s.origin}${ok ? "" : found === expected ? "  agent-manifest.json has no CORS header" : `  expected build ${expected}, found ${found ?? "nothing"}`}`);
}
if (bad) stop("Some sites are not live at the address the others expect. If Vercel gave a site another address, put it in sites.config.json as \"origin\" for that site and run this again.");
console.log(`\nAll five are live. Submit this one: ${sites.at(-1).origin}/`);
