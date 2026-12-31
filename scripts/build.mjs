// Builds five static sites, one folder per origin, into dist/.
//   node scripts/build.mjs          production origins from sites.config.json
//   node scripts/build.mjs --local  loopback origins, for npm run dev
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { VENDORS } from "../sites/vendor/vendors.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const local = process.argv.includes("--local");
const OUT = path.join(ROOT, local ? "dist-local" : "dist");
const config = JSON.parse(await readFile(path.join(ROOT, "sites.config.json"), "utf8"));
const origin = (site) => (local ? `http://${site.localHost ?? "127.0.0.1"}:${site.port}` : site.origin ?? `https://${site.project}${config.hostSuffix}`);
const desk = origin(config.desk);
const vendors = Object.entries(config.vendors).map(([id, site]) => ({ id, ...VENDORS[id], project: site.project, origin: origin(site) }));
const buildId = Date.now().toString(36);
const skill = path.join(ROOT, "vendor/agentic-web");

// Git on Windows may check files out with CRLF line ends, so every template is read as LF.
const read = async (...p) => (await readFile(path.join(ROOT, ...p), "utf8")).replaceAll("\r\n", "\n");
const fill = (text, values) => text.replace(/\{\{(\w+)\}\}/g, (whole, key) => { if (!(key in values)) throw new Error(`No value for ${whole}`); return values[key]; });
const escape = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const json = (v) => `${JSON.stringify(v, null, 2)}\n`;

function manifest({ brand, network, front, description, samples, primary, peers, tools, extra = {} }) {
  return {
    brand,
    networks: [{ name: network, front_man: front, hocon: `./${network}.network.json`, description, tags: ["agentified-website", "bowline"], sample_queries: samples }],
    llm_router: { base_url: "https://api.otari.ai/api/v1", mock: false, byok_router: "https://api.otari.ai/api/v1" },
    allowed_peers: peers,
    peer_policy: { mode: "closed", deny_origins: [], note: peers.length ? "Calls only the partner sites in allowed_peers, after the visitor agrees." : "Local agents and page-local actions only." },
    agent_mcp: { protocol: "nsdeploy-agent-mcp/v1", network, front_man: front, available: false, reason: "This is a static bundle; a public MCP facade requires an application host." },
    theme: { primary },
    linking: { protocol: "nsdeploy-link/v1", exports: [{ network, front_man: front, aliases: [network, front], url: network }], imports: [], link_updates: { mode: "browser-local" } },
    deployment: { mode: "static", self_contained_runtime: true, browser_mock: false, direct_byok: true, direct_mcp_requires_cors: true, public_mcp_facade: false },
    actions: { version: 1, module: "./site-actions.js", bridge: "./bridge/action-bridge.html", agentTools: tools },
    ...extra,
  };
}

/** The headers every host must send. serve.mjs and deploy.mjs read the same list. */
function headers(network) {
  const open = { "Access-Control-Allow-Origin": "*" };
  const csp = ["default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: https:", "font-src 'self'", "connect-src 'self' https: http://localhost:* http://127.0.0.1:*", `frame-src 'self' https:${local ? " http://localhost:* http://127.0.0.1:*" : ""}`, "worker-src 'self' blob:", "object-src 'none'", "base-uri 'self'", "form-action 'self'"].join("; ");
  return [
    ["/(.*)", { "Content-Security-Policy": csp, "Referrer-Policy": "strict-origin-when-cross-origin", "X-Content-Type-Options": "nosniff", "Cache-Control": "public, max-age=0, must-revalidate" }],
    ...["/agent-manifest.json", `/${network}.network.json`, "/links.json", "/agent-mcp.json", "/.well-known/(.*)", "/lib/(.*)", "/build.json"].map((p) => [p, open]),
    ["/runtime/sandbox-worker.js", { "Content-Security-Policy": "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'" }],
  ];
}

async function finish(dir, network) {
  await cp(path.join(skill, "runtime"), path.join(dir, "runtime"), { recursive: true });
  await cp(path.join(ROOT, "packages/bowline/src"), path.join(dir, "lib"), { recursive: true });
  await cp(path.join(ROOT, "fonts"), path.join(dir, "fonts"), { recursive: true });
  await writeFile(path.join(dir, "links.json"), json({ version: 1, networks: { [network]: {} } }));
  await writeFile(path.join(dir, "build.json"), json({ build: buildId }));
  const list = headers(network);
  await writeFile(path.join(dir, "vercel.json"), json({ headers: list.map(([source, h]) => ({ source, headers: Object.entries(h).map(([key, value]) => ({ key, value })) })) }));
  await writeFile(path.join(dir, "_headers"), `${list.map(([p, h]) => `${p.replace("(.*)", "*")}\n${Object.entries(h).map(([k, v]) => `  ${k}: ${v}`).join("\n")}`).join("\n")}\n`);
  const out = execFileSync(process.execPath, [path.join(skill, "scripts/build_network.mjs"), path.join(dir, `${network}.hocon`), "--manifest", path.join(dir, "agent-manifest.json")], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  for (const line of out.split("\n")) if (/^(WARNING|ERROR)/.test(line)) console.log(`  ${network}: ${line}`);
}

await rm(OUT, { recursive: true, force: true });

const vendorHocon = await read("sites/vendor/network.hocon");
for (const v of vendors) {
  const dir = path.join(OUT, v.project);
  await mkdir(dir, { recursive: true });
  for (const name of ["bowline", "bridge"]) await cp(path.join(ROOT, "sites/vendor", name), path.join(dir, name), { recursive: true });
  for (const name of ["styles.css", "page.js", "calendar.js", "site-actions.js"]) await cp(path.join(ROOT, "sites/vendor", name), path.join(dir, name));
  const values = { ...v, desk, facts: v.facts.map(([k, t]) => `<div><dt>${escape(k)}</dt><dd>${escape(t)}</dd></div>`).join("") };
  for (const name of ["index.html", "bowline/participant.html", "bowline/participant.js"]) await writeFile(path.join(dir, name), fill(await read("sites/vendor", name), values));
  const rules = (await read("sites/vendor/vendors.js")).replace(/export const VENDORS = \{[\s\S]*?\n\};\n/, () => `export const VENDOR = ${JSON.stringify(VENDORS[v.id], null, 2)};\n`)
    .replace(/^\/\/ Four invented[\s\S]*?\n(?=import)/, "// One invented business: its price list, and its own rule for what it can do on a date.\n");
  if (!rules.includes("export const VENDOR = ")) throw new Error(`vendor.js for ${v.id} came out without its price list.`);
  await writeFile(path.join(dir, "vendor.js"), rules);
  await writeFile(path.join(dir, "favicon.svg"), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${v.ink}"/><circle cx="16" cy="16" r="8" fill="none" stroke="${v.accent}" stroke-width="5"/></svg>\n`);
  await writeFile(path.join(dir, `${v.network}.hocon`), fill(vendorHocon, values));
  await writeFile(path.join(dir, "agent-manifest.json"), json(manifest({
    brand: v.name, network: v.network, front: v.agent, description: `Ask ${v.name} about ${v.offers}, prices and free weekends.`,
    samples: ["Which weekends are free for 90 guests?", "What does it cost?"], primary: v.ink, peers: [], tools: ["get_offer"],
    extra: { bowline: { version: 1, participant: "./bowline/participant.html" } },
  })));
  await finish(dir, v.network);
}

const dir = path.join(OUT, config.desk.project);
await cp(path.join(ROOT, "sites/desk"), dir, { recursive: true });
await cp(path.join(ROOT, "sites/vendor/calendar.js"), path.join(dir, "calendar.js"));
await writeFile(path.join(dir, "partners.js"), `// Written by scripts/build.mjs: who this desk may ask, and where they live.\nexport const PARTNERS = ${JSON.stringify(vendors.map((v) => ({ id: v.id, name: v.name, role: v.role, short: v.short, accent: v.accent, origin: v.origin, participant: `${v.origin}/bowline/participant.html`, network: `${v.origin}/${v.network}` })), null, 2)};\nexport const REPO = ${JSON.stringify(config.repo)};\n`);
const deskValues = { repo: config.repo, desk, labels: vendors.map((v) => `        "${v.origin}/${v.network}": "${v.name}"`).join(",\n"), partners: vendors.map((v) => `"${v.origin}/${v.network}"`).join(", ") };
for (const name of ["index.html", "bowline_desk.hocon"]) await writeFile(path.join(dir, name), fill(await read("sites/desk", name), deskValues));
await writeFile(path.join(dir, "agent-manifest.json"), json(manifest({
  brand: "Bowline", network: "bowline_desk", front: "bowline_guide",
  description: "Books four independent sites as one agreement: every site says yes, or nothing is booked.",
  samples: ["Find a weekend that works for 90 guests.", "What happens if one site goes dark while booking?", "Hold the cheapest date that works for everyone.", "Is anything half-booked right now?", "Ask Fernhill Barn what is included."],
  primary: "#f4c64e", peers: vendors.map((v) => v.origin),
  tools: ["get_desk_state", "find_dates", "hold_date", "book_all", "let_go", "get_terms", "get_ledger", "settle_agreement", "run_failure_drill"],
})));
await finish(dir, "bowline_desk");
console.log(`Built 5 sites in ${path.relative(ROOT, OUT)}/ (build ${buildId}). Desk: ${desk}`);
