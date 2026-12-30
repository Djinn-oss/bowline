// Serves the five built sites on five loopback origins, with the headers from vercel.json.
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const config = JSON.parse(await readFile(path.join(ROOT, "sites.config.json"), "utf8"));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".json": "application/json", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8", ".png": "image/png" };
for (const site of [config.desk, ...Object.values(config.vendors)]) {
  const root = path.join(ROOT, "dist-local", site.project);
  const rules = JSON.parse(await readFile(path.join(root, "vercel.json"), "utf8")).headers.map((r) => ({ test: new RegExp(`^${r.source}$`), headers: r.headers }));
  http.createServer(async (req, res) => {
    const name = decodeURIComponent(new URL(req.url, "http://x").pathname);
    const file = path.join(root, name.endsWith("/") ? `${name}index.html` : name);
    if (!file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
    for (const rule of rules) if (rule.test.test(name)) for (const { key, value } of rule.headers) res.setHeader(key, value);
    try { const body = await readFile(file); res.setHeader("Content-Type", TYPES[path.extname(file)] ?? "application/octet-stream"); res.end(body); }
    catch { res.writeHead(404, { "Content-Type": "text/plain" }).end("Not found"); }
  }).listen(site.port, site.localHost ?? "127.0.0.1");
  console.log(`http://${site.localHost ?? "127.0.0.1"}:${site.port}/  ${site.project}`);
}
