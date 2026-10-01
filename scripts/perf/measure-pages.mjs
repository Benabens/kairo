// TTFB, poids du document (brut / gzip) et charge RSC de chaque route. Usage : node measure-pages.mjs <base> [runs]
import http from "node:http";
import https from "node:https";
import { gunzipSync, brotliDecompressSync } from "node:zlib";

const base = process.argv[2];
const runs = Number(process.argv[3] ?? 3);
const cookie = process.env.COOKIE ?? "";
const routes = ["/", "/inbox", "/pipeline", "/reseau"];

function get(path, headers = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, base);
    const lib = url.protocol === "https:" ? https : http;
    const t0 = performance.now();
    const req = lib.get(url, { headers: { "accept-encoding": "gzip", ...(cookie ? { cookie } : {}), ...headers } }, (res) => {
      const ttfb = performance.now() - t0;
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const wire = Buffer.concat(chunks);
        const enc = res.headers["content-encoding"];
        const body = enc === "gzip" ? gunzipSync(wire) : enc === "br" ? brotliDecompressSync(wire) : wire;
        resolve({ status: res.statusCode, ttfb, total: performance.now() - t0, wire: wire.length, raw: body.length, body: body.toString("utf8"), vercel: res.headers["x-vercel-id"] });
      });
    });
    req.on("error", reject);
  });
}
const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const kb = (n) => (n / 1024).toFixed(n < 102400 ? 1 : 0) + " Ko";

const out = [];
for (const route of routes) {
  await get(route); // chauffe (compilation dev, connexions)
  const doc = [], rsc = [];
  for (let i = 0; i < runs; i++) {
    doc.push(await get(route));
    rsc.push(await get(route, { rsc: "1" }));
  }
  const d = doc[0];
  let flight = 0;
  for (let at = 0; ; ) {
    const start = d.body.indexOf('self.__next_f.push([1,"', at);
    if (start === -1) break;
    const end = d.body.indexOf('"])</script>', start);
    if (end === -1) break;
    flight += end - start - 23;
    at = end;
  }
  out.push({
    route, status: d.status,
    ttfb_ms: Math.round(med(doc.map((x) => x.ttfb))), total_ms: Math.round(med(doc.map((x) => x.total))),
    document: kb(d.raw), document_gzip: kb(d.wire), flight_in_html: kb(flight),
    rsc_ttfb_ms: Math.round(med(rsc.map((x) => x.ttfb))), rsc_payload: kb(rsc[0].raw), rsc_gzip: kb(rsc[0].wire),
    vercel: d.vercel ?? "",
  });
}
console.table(out);
console.log(JSON.stringify(out));
