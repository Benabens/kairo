/**
 * Bout en bout : l'Inbox affichée par le navigateur = la référence (`buildInboxView` +
 * `layoutInboxView`) calculée sur les mêmes lignes, lues directement en base.
 * Lecture seule, sauf le scénario « tri » (un Ignorer aussitôt annulé).
 *   ../../app/node_modules/.bin/tsx e2e-inbox.mts http://127.0.0.1:3005 [largeur] [triage]
 * (serveur de dev en bypass local, voir README.md ; « triage » ajoute le scénario qui écrit)
 */
import { readFileSync } from "node:fs";
import { chromium, type Page } from "playwright";

const APP = new URL("../../app", import.meta.url).pathname;
const env = Object.fromEntries(readFileSync(`${APP}/.env.local`, "utf8").split("\n").filter((l) => /^[A-Z_]+=/.test(l)).map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1).replace(/^["']|["']$/g, "")]; }));
process.env.NEXT_PUBLIC_SUPABASE_URL = env.NEXT_PUBLIC_SUPABASE_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const { toOpportunity, OPPORTUNITY_COLUMNS, defaultInboxQuery } = await import(`${APP}/src/lib/data.ts`);
const { buildInboxView, layoutInboxView, INBOX_PAGE, INBOX_BUFFER, sourceKey } = await import(`${APP}/src/lib/inbox-view.ts`);
const { DEFAULT_COLLAPSED, effectiveGroup } = await import(`${APP}/src/lib/inbox.ts`);
const { formatCount } = await import(`${APP}/src/lib/format.ts`);
const { KIND_TAG_LABELS, sourceLabel } = await import(`${APP}/src/lib/constants.ts`);

const base = process.argv[2];
const width = Number(process.argv[3] ?? 1440);
const DB = { stages: "internship", jobs: "job", programmes: "program" } as const;
type Space = keyof typeof DB;

async function rest(path: string): Promise<any[]> {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    const res = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/${path}`, {
      headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`, range: `${from}-${from + 999}` },
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    const page = await res.json();
    out.push(...page);
    if (page.length < 1000) return out;
  }
}
const cache = new Map<Space, any[]>();
async function boxOf(space: Space) {
  if (!cache.has(space)) {
    const [rows, apps] = await Promise.all([
      rest(`opportunity?select=${OPPORTUNITY_COLUMNS}&space=eq.${DB[space]}&order=id`),
      rest("application?select=opportunity_id&order=id"),
    ]);
    const tracked = new Set(apps.map((a) => a.opportunity_id));
    cache.set(space, rows.filter((r) => !tracked.has(r.id)).map(toOpportunity));
  }
  return cache.get(space)!;
}

/** Ce que l'écran montre, lu dans le DOM. */
const SCREEN_JS = `(() => {
  const t = (el) => ((el && el.textContent) || "").replace(/\\s+/g, " ").trim();
  return {
    sum: t(document.querySelector(".inbox-head .page-sum")),
    tiers: Array.from(document.querySelectorAll(".tiers .tier")).map((b) => t(b.childNodes[0]) + "=" + t(b.querySelector(".n"))),
    right: t(document.querySelector(".toolbar .right")),
    newChip: t((Array.from(document.querySelectorAll(".toolbar .filter.toggle")).find((b) => b.textContent.startsWith("Nouveaux")) || document.createElement("i")).querySelector("i")),
    groups: Array.from(document.querySelectorAll(".feed .group-head")).map((h) => ({
      label: t(h.childNodes[h.querySelector(".swatch") ? 2 : 1]),
      note: t(h.querySelector(".note")),
      count: t(h.querySelector(".n")),
      collapsed: h.classList.contains("collapsed"),
      beyond: h.classList.contains("beyond"),
    })),
    rows: Array.from(document.querySelectorAll(".feed .feed-row")).map((r) => r.dataset.id),
    more: t(document.querySelector(".feed-more")),
    beyondHidden: t(Array.from(document.querySelectorAll(".feed-loading")).find((d) => d.textContent.includes("plus bas")) || null),
    aside: t(document.querySelector(".feed-aside span")),
    sidebar: t(document.querySelector('.side-link[href="/inbox"] .side-count')),
    busy: document.querySelector(".feed") ? document.querySelector(".feed").getAttribute("aria-busy") : null,
  };
})()`;
async function screen(page: Page): Promise<any> {
  return page.evaluate(SCREEN_JS);
}

interface UiState {
  space: Space; sort: "score" | "due" | "fresh"; group: "auto" | "company" | "location" | "none";
  tiers: string[]; kind: string | null; source: string | null; due: "all" | "known" | "7d" | "30d" | "none";
  onlyNew: boolean; collapsed: string[]; limit: number;
}
const TIER_ORDER = ["top", "great", "good", "fair", "weak", "dropped", "unscored"];
const TIER_LABEL: Record<string, string> = { top: "Excellent", great: "Très bon", good: "Bon", fair: "Moyen", weak: "Faible", dropped: "Écartées par les règles", unscored: "Non notées" };

/** Ce que l'écran DOIT montrer, d'après la référence. */
async function expected(ui: UiState, sidebarSpace: Space = ui.space) {
  const all = await boxOf(ui.space);
  const clock = defaultInboxQuery(ui.space, []);
  const tiers = ui.tiers.length ? TIER_ORDER.filter((t) => ui.tiers.includes(t)) : ["top", "great", "good", "fair", "weak"];
  const q = {
    ...clock, sort: ui.sort, group: effectiveGroup(ui.group, ui.sort), tiers,
    kinds: ui.kind ? Object.keys(KIND_TAG_LABELS).filter((k) => KIND_TAG_LABELS[k] === ui.kind) : null,
    sources: ui.source ? Array.from(new Set(all.map((o: any) => sourceKey(o.source)))).filter((k: any) => sourceLabel(k) === ui.source).sort() : null,
    due: ui.due, onlyNew: ui.onlyNew, collapsed: [...ui.collapsed].sort(),
  };
  const view = buildInboxView(all, q, { offset: 0, limit: ui.limit + INBOX_BUFFER });
  const lay = layoutInboxView(view, q, new Set(ui.collapsed), ui.limit);
  const asideParts: string[] = [];
  const dropped = tiers.includes("dropped") ? 0 : view.tierCounts.dropped;
  const unscored = tiers.includes("unscored") ? 0 : view.tierCounts.unscored;
  if (view.belowTiers) asideParts.push(`${formatCount(view.belowTiers)} hors des paliers cochés`);
  if (dropped) asideParts.push(`${formatCount(dropped)} écartées par les règles`);
  if (unscored) asideParts.push(`${formatCount(unscored)} pas encore notées`);
  if (view.others) asideParts.push(`${formatCount(view.others)} par type, source, échéance ou nouveauté`);
  const asideTotal = view.belowTiers + dropped + unscored + view.others;
  const rightParts: string[] = [];
  if (view.visibleCount !== view.relevantTotal) rightParts.push(`${formatCount(view.visibleCount)} affiché${view.visibleCount > 1 ? "s" : ""}`);
  if (asideTotal > 0 && view.visibleCount !== view.relevantTotal) rightParts.push("·");
  if (asideTotal > 0) rightParts.push(`${formatCount(asideTotal)} mis de côté`);
  const sidebarBox = await boxOf(sidebarSpace);
  return {
    sum: `${formatCount(view.relevantTotal)} signaux pertinents·${formatCount(view.newTotal)} nouveaux depuis ton dernier passage`,
    tiers: TIER_ORDER.map((t) => `${TIER_LABEL[t]}=${formatCount(view.tierCounts[t])}`),
    right: rightParts.join(""),
    newChip: formatCount(view.newCount),
    groups: lay.groups.map((g: any) => ({ label: g.label, note: g.note, count: formatCount(g.count), collapsed: g.collapsed, beyond: g.beyond })),
    rows: lay.groups.flatMap((g: any) => g.shown.map((o: any) => o.id)),
    more: lay.moreCount > 0 && lay.lastShownKey ? `Afficher ${formatCount(Math.min(INBOX_PAGE, lay.moreCount))} de plus· ${formatCount(lay.moreCount)} restants` : "",
    beyondHidden: lay.beyondHidden > 0 ? `… et ${formatCount(lay.beyondHidden)} autre${lay.beyondHidden > 1 ? "s" : ""} groupe${lay.beyondHidden > 1 ? "s" : ""} plus bas — « Afficher plus » pour continuer` : "",
    aside: asideTotal > 0 ? `Mis de côté : ${asideParts.join(" · ")}` : "",
    sidebar: formatCount(sidebarBox.filter((o: any) => o.score !== null && o.score > 0).length),
    busy: "false",
  };
}

const norm = (v: unknown) => JSON.stringify(v).replace(/[  ]/g, " ");
let failures = 0;
async function check(page: Page, label: string, ui: UiState) {
  const want = await expected(ui);
  let got: any = null;
  // L'écran se met à jour après la lecture : on attend qu'il se stabilise sur l'attendu.
  for (let i = 0; i < 60; i++) {
    got = await screen(page);
    if (norm(got) === norm(want)) break;
    await page.waitForTimeout(100);
  }
  if (norm(got) === norm(want)) {
    console.log(`✔ ${label} — ${want.rows.length} lignes, ${want.groups.length} groupes, ${want.sum}`);
    return;
  }
  failures++;
  console.log(`✖ ${label}`);
  for (const k of Object.keys(want) as (keyof typeof want)[]) {
    const a = norm((got as any)[k]), b = norm(want[k]);
    if (a === b) continue;
    if (k === "rows") {
      const ga = (got as any).rows as string[], wa = want.rows as string[];
      const i = ga.findIndex((id, n) => id !== wa[n]);
      console.log(`    rows : ${ga.length} affichées, ${wa.length} attendues, 1er écart à l'index ${i} (${ga[i]} ≠ ${wa[i]})`);
    } else console.log(`    ${k} :\n      écran   ${a.slice(0, 600)}\n      attendu ${b.slice(0, 600)}`);
  }
}

const browser = await chromium.launch({ channel: "chrome" });
const ctx = await browser.newContext({ viewport: { width, height: 900 } });
const page = await ctx.newPage();
const errors: string[] = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 300)));
page.on("pageerror", (e) => errors.push("pageerror " + String(e).slice(0, 300)));

const pick = async (label: string, option: string) => {
  await page.locator(`.toolbar .dd button.filter[aria-label^="Filtre ${label} "]`).click();
  await page.locator(`.toolbar .dd .menu[aria-label="Filtre ${label}"] button`, { hasText: new RegExp(`^${option.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) }).click();
};
const tier = (label: string) => page.locator(".tiers .tier", { hasText: new RegExp("^" + label) }).first().click();
const groupHead = (label: string) => page.locator(".feed .group-head", { hasText: label }).first().click();
const space = async (label: string) => {
  if (width <= 640) { await page.keyboard.press(label === "Stages" ? "1" : label === "Jobs" ? "2" : "3"); return; }
  await page.locator(".space-menu button, .space-menu [role=menuitemradio], .space-menu a", { hasText: label }).first().click();
};

const ui: UiState = { space: "stages", sort: "score", group: "auto", tiers: [], kind: null, source: null, due: "all", onlyNew: false, collapsed: [...DEFAULT_COLLAPSED], limit: INBOX_PAGE };

await page.goto(base + "/inbox", { waitUntil: "load" });
await page.waitForTimeout(1500);
await check(page, "défaut (Stages, score, paliers)", ui);

await page.locator(".feed-more").click(); ui.limit += INBOX_PAGE;
await check(page, "Afficher plus (240)", ui);
await page.locator(".feed-more").click(); ui.limit += INBOX_PAGE;
await check(page, "Afficher plus (360)", ui);

await pick("Tri", "Échéance"); ui.sort = "due"; ui.limit = INBOX_PAGE;
await check(page, "tri Échéance (groupes d'horizon)", ui);
await groupHead("Dépassées"); ui.collapsed = ui.collapsed.filter((k) => k !== "due:past");
await check(page, "déplier « Dépassées »", ui);
await groupHead("Cette semaine"); ui.collapsed.push("due:week");
await check(page, "replier « Cette semaine »", ui);
await pick("Tri", "Fraîcheur"); ui.sort = "fresh";
await check(page, "tri Fraîcheur (groupes d'âge)", ui);
await groupHead("Plus ancien"); ui.collapsed = ui.collapsed.filter((k) => k !== "age:older");
await check(page, "déplier « Plus ancien »", ui);
await pick("Tri", "Score"); ui.sort = "score";
await pick("Grouper", "Entreprise"); ui.group = "company";
await check(page, "grouper par Entreprise", ui);
await page.locator(".feed-more").click(); ui.limit += INBOX_PAGE;
await check(page, "Entreprise + Afficher plus", ui);
await pick("Grouper", "Lieu"); ui.group = "location"; ui.limit = INBOX_PAGE;
await check(page, "grouper par Lieu", ui);
await pick("Grouper", "Aucun"); ui.group = "none";
await check(page, "sans regroupement", ui);
await pick("Tri", "Échéance"); ui.sort = "due";
await check(page, "sans regroupement, tri Échéance", ui);
await pick("Grouper", "Selon le tri"); ui.group = "auto";
await pick("Tri", "Score"); ui.sort = "score";
await check(page, "retour au défaut (groupes dépliés gardés)", ui);

await tier("Excellent"); ui.tiers = ["top"];
await check(page, "palier Excellent seul", ui);
await tier("Bon"); ui.tiers = ["top", "good"];
await check(page, "paliers Excellent + Bon", ui);
await tier("Écartées par les règles"); ui.tiers = ["top", "good", "dropped"];
await check(page, "… + Écartées (repliées par défaut)", ui);
await groupHead("Écartées par les règles"); ui.collapsed = ui.collapsed.filter((k) => k !== "tier:dropped");
await check(page, "déplier Écartées", ui);
await page.locator(".tiers-reset").click(); ui.tiers = [];
await check(page, "Tous les pertinents", ui);

await pick("Source", "Greenhouse"); ui.source = "Greenhouse";
await check(page, "source Greenhouse", ui);
await pick("Échéance", "Dans les 30 jours"); ui.due = "30d";
await check(page, "source Greenhouse + échéance 30 j", ui);
await pick("Source", "Toutes"); ui.source = null;
await pick("Échéance", "Avec échéance connue"); ui.due = "known";
await check(page, "échéance connue", ui);
await page.locator(".toolbar .filter.toggle", { hasText: "Nouveaux" }).click(); ui.onlyNew = true;
await check(page, "… + Nouveaux", ui);
await page.locator(".feed-aside button", { hasText: "Tout remettre" }).click(); ui.onlyNew = false; ui.due = "all";
await check(page, "Tout remettre", ui);

await space("Jobs"); ui.space = "jobs"; ui.limit = INBOX_PAGE;
await check(page, "espace Jobs", ui);
await space("Programmes"); ui.space = "programmes";
await check(page, "espace Programmes", ui);
await pick("Type", "Hackathon"); ui.kind = "Hackathon";
await check(page, "Programmes : type Hackathon", ui);
await pick("Tri", "Échéance"); ui.sort = "due";
await check(page, "Programmes : Hackathon, tri Échéance", ui);
await pick("Type", "Tous"); ui.kind = null;
await pick("Tri", "Score"); ui.sort = "score";
await space("Stages"); ui.space = "stages";
await check(page, "retour Stages", ui);

// Clavier : j en butée de fenêtre étend la fenêtre.
await page.locator(".feed .feed-row").first().focus();
for (let i = 0; i < INBOX_PAGE; i++) await page.keyboard.press("j");
ui.limit += INBOX_PAGE;
await check(page, "120 × j : la fenêtre s'étend", ui);
const sel = await page.evaluate(`(document.querySelector(".feed-row.sel") || {dataset:{}}).dataset.id`);
const wantSel = (await expected(ui)).rows[INBOX_PAGE];
console.log(sel === wantSel ? "✔ sélection sur la 121e ligne" : `✖ sélection ${sel} ≠ ${wantSel}`);
if (sel !== wantSel) failures++;

// Rechargement : préférences relues (tri / groupes repliés persistés), cookie d'espace.
await page.reload({ waitUntil: "load" });
ui.limit = INBOX_PAGE;
await check(page, "rechargement (préférences et espace mémorisés)", ui);


if (process.argv[4] === "triage") {
  // Tri RÉEL sur un signal faible, aussitôt annulé : la ligne part, les compteurs
  // bougent tout de suite (écran et sidebar), « Annuler » la ramène ; la base retrouve son état.
  const appsBefore = (await rest("application?select=id")).length;
  await tier("Faible"); ui.tiers = ["weak"];
  await groupHead("Faible"); ui.collapsed = ui.collapsed.filter((k) => k !== "tier:weak");
  await check(page, "palier Faible déplié", ui);
  const box = await boxOf("stages");
  for (const [key, label] of [["e", "Ignorer"], ["s", "Wishlist"]] as const) {
    const first = (await expected(ui)).rows[0];
    await page.locator(`.feed-row[data-id="${first}"]`).focus();
    await page.keyboard.press(key);
    cache.set("stages", box.filter((o: any) => o.id !== first));
    await check(page, `${label} (${key}) : la ligne part, compteurs −1`, ui);
    await page.waitForTimeout(1200); // l'écriture part en base
    const during = (await rest("application?select=id")).length;
    console.log(during === appsBefore + 1 ? `✔ ${label} : candidature écrite en base` : `✖ ${label} : ${during} candidatures en base, attendu ${appsBefore + 1}`);
    if (during !== appsBefore + 1) failures++;
    await page.locator("[data-sonner-toast] button", { hasText: "Annuler" }).first().click();
    cache.set("stages", box);
    await check(page, `${label} annulé : la ligne revient, compteurs rétablis`, ui);
    await page.waitForTimeout(1200);
    const after = (await rest("application?select=id")).length;
    console.log(after === appsBefore ? `✔ ${label} annulé : base revenue à ${appsBefore} candidatures` : `✖ base : ${after} candidatures, attendu ${appsBefore}`);
    if (after !== appsBefore) failures++;
  }
  await page.locator(".tiers-reset").click(); ui.tiers = [];
}

console.log(errors.length ? `✖ erreurs console : ${JSON.stringify(errors)}` : "✔ 0 erreur console");
console.log(failures ? `\n${failures} ÉCART(S)` : "\nTOUT EST IDENTIQUE À LA RÉFÉRENCE");
await browser.close();
process.exit(failures || errors.length ? 1 : 0);
