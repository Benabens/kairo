/**
 * Bout en bout : Aujourd'hui (3 espaces) = la logique D'ORIGINE de l'écran appliquée à
 * TOUT le catalogue lu en base (ce que le navigateur chargeait avant). Lecture seule.
 */
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
const APP = new URL("../../app", import.meta.url).pathname;
const env = Object.fromEntries(readFileSync(`${APP}/.env.local`, "utf8").split("\n").filter((l) => /^[A-Z_]+=/.test(l)).map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1).replace(/^["']|["']$/g, "")]; }));
process.env.NEXT_PUBLIC_SUPABASE_URL = env.NEXT_PUBLIC_SUPABASE_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const { toOpportunity, OPPORTUNITY_COLUMNS, viewClock } = await import(`${APP}/src/lib/data.ts`);
const { compareByScore, isRelevant, KANBAN_ARCHIVED_STATUSES } = await import(`${APP}/src/lib/constants.ts`);
const { daysUntil, formatCount } = await import(`${APP}/src/lib/format.ts`);

const base = process.argv[2];
const width = Number(process.argv[3] ?? 1440);
async function rest(path: string): Promise<any[]> {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    const res = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/${path}`, { headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`, range: `${from}-${from + 999}` } });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    const page = await res.json(); out.push(...page);
    if (page.length < 1000) return out;
  }
}
const all = (await rest(`opportunity?select=${OPPORTUNITY_COLUMNS}&order=id`)).map(toOpportunity);
const apps = new Map((await rest("application?select=opportunity_id,status&order=id")).map((a) => [a.opportunity_id, a.status]));
const { lastVisitAt } = viewClock();
const plural = (n: number, one: string, many: string) => `${formatCount(n)} ${n > 1 ? many : one}`;

/** today.tsx d'avant le 01/10, sur tout le catalogue. */
function expected(space: string) {
  const opportunities = all.filter((o: any) => o.space === space);
  const deadlinesAll = opportunities
    .filter((o: any) => (apps.has(o.id) ? !KANBAN_ARCHIVED_STATUSES.includes(apps.get(o.id)) : isRelevant(o.score)))
    .flatMap((o: any) => {
      if (o.deadline) { const du = daysUntil(o.deadline); if (du >= 0 && du <= 12) return [{ o, du, what: "candidature" }]; }
      if (o.startsAt) {
        const start = daysUntil(o.startsAt); const end = o.endsAt ? daysUntil(o.endsAt) : start;
        if (start >= 0 && start <= 12) return [{ o, du: start, what: "debut" }];
        if (start < 0 && end >= 0) return [{ o, du: end, what: "en_cours" }];
      }
      return [];
    })
    .sort((a: any, b: any) => Number(a.what !== "candidature") - Number(b.what !== "candidature") || a.du - b.du || compareByScore(a.o, b.o));
  const signauxAll = opportunities.filter((o: any) => !apps.has(o.id) && isRelevant(o.score)).sort(compareByScore);
  const fresh = signauxAll.filter((o: any) => o.scrapedAt > lastVisitAt).length;
  return {
    echeancesCount: formatCount(deadlinesAll.length),
    echeances: deadlinesAll.slice(0, 8).map((e: any) => e.o.title),
    signauxCount: formatCount(signauxAll.length),
    signaux: signauxAll.slice(0, 4).map((o: any) => o.title),
    ledeHas: [`${plural(deadlinesAll.length, "échéance", "échéances")} à venir`, `${plural(signauxAll.length, "signal", "signaux")} à trier`, ...(fresh ? [`${plural(fresh, "nouveau", "nouveaux")} depuis le scan`] : [])],
  };
}
const SCREEN = `(() => {
  const t = (el) => ((el && el.textContent) || "").replace(/\\s+/g, " ").replace(" (annonce, nouvel onglet)", "").trim();
  const block = (id) => document.querySelector('section[aria-labelledby="' + id + '"]');
  return {
    lede: t(document.querySelector(".today-lede")),
    echeancesCount: t(block("dl-title") && block("dl-title").querySelector(".block-count")),
    echeances: Array.from(block("dl-title") ? block("dl-title").querySelectorAll(".ag-row .ag-title") : []).map(t),
    signauxCount: t(block("sig-title") && block("sig-title").querySelector(".block-count")),
    signaux: Array.from(block("sig-title") ? block("sig-title").querySelectorAll(".ag-row .ag-title") : []).map(t),
  };
})()`;
const norm = (v: unknown) => JSON.stringify(v).replace(/[  ]/g, " ");

const browser = await chromium.launch({ channel: "chrome" });
const ctx = await browser.newContext({ viewport: { width, height: 900 } });
const page = await ctx.newPage();
const errors: string[] = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 300)));
page.on("pageerror", (e) => errors.push("pageerror " + String(e).slice(0, 300)));
await page.goto(base + "/", { waitUntil: "load" });
await page.waitForTimeout(1200);
let failures = 0;
for (const [key, space, label] of [["1", "stages", "Stages"], ["2", "jobs", "Jobs"], ["3", "programmes", "Programmes"], ["1", "stages", "Stages (retour)"]] as const) {
  await page.keyboard.press(key);
  const want = expected(space);
  let got: any = null, ok = false;
  for (let i = 0; i < 60 && !ok; i++) {
    got = await page.evaluate(SCREEN);
    ok = norm([got.echeancesCount, got.echeances, got.signauxCount, got.signaux]) === norm([want.echeancesCount, want.echeances, want.signauxCount, want.signaux]) && want.ledeHas.every((s: string) => norm(got.lede).includes(norm(s).slice(1, -1)));
    if (!ok) await page.waitForTimeout(100);
  }
  if (ok) console.log(`✔ ${label} — ${want.echeancesCount} échéances (8 premières identiques), ${want.signauxCount} à trier (4 premiers identiques)`);
  else { failures++; console.log(`✖ ${label}\n  écran   ${norm(got)}\n  attendu ${norm(want)}`); }
}
// Rechargement sur un autre espace : le serveur rend directement le bon (cookie).
await page.keyboard.press("3");
await page.waitForTimeout(600);
const res = await ctx.request.get(base + "/");
const html = await res.text();
const want3 = expected("programmes");
const ssrOk = html.includes(want3.echeances[0].replace(/&/g, "&amp;")) || html.includes(want3.echeances[0]);
console.log(ssrOk ? "✔ HTML servi : échéances de l'espace du cookie (Programmes) dès le premier rendu" : "✖ HTML servi sans les échéances de Programmes");
if (!ssrOk) failures++;
await page.keyboard.press("1");
await page.waitForTimeout(600);
console.log(errors.length ? `✖ erreurs console : ${JSON.stringify(errors)}` : "✔ 0 erreur console");
console.log(failures ? `\n${failures} ÉCART(S)` : "\nAUJOURD'HUI IDENTIQUE À LA LOGIQUE D'ORIGINE SUR TOUT LE CATALOGUE");
await browser.close();
process.exit(failures || errors.length ? 1 : 0);
