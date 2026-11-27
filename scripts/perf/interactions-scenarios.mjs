// Scénarios du banc « interactions » (interactions-inp.mjs). Chacun amène son écran (`setup`, hors mesure) puis joue
// des interactions réelles (souris, clavier) : ce sont les gestes que Ben répète dans la journée.
// Rien n'écrit en base, sauf les scénarios marqués « écrit » (le banc est une base locale jetable).

const nap = (page, ms) => page.waitForTimeout(ms);

export function declare({ scenario, page, open }) {
  const first = async (sel) => {
    const l = page.locator(sel).first();
    await l.waitFor({ state: "visible", timeout: 8000 });
    return l;
  };

  // ── Coque ────────────────────────────────────────────────────────────────────────────────────────
  scenario("⌘K : ouvrir, taper « jane », fermer", () => open("/inbox"), async () => {
    await page.keyboard.press("Meta+k");
    await page.waitForSelector(".cmdk input", { timeout: 5000 });
    for (const ch of "jane") { await page.keyboard.type(ch); await nap(page, 120); }
    await nap(page, 400);
    await page.keyboard.press("Escape");
    await nap(page, 200);
  });
  scenario("⌘K : naviguer ↓×6 dans les résultats", async () => {
    await open("/inbox");
    await page.keyboard.press("Meta+k");
    await page.waitForSelector(".cmdk input", { timeout: 5000 });
    await page.keyboard.type("in");
    await nap(page, 500);
  }, async () => {
    for (let i = 0; i < 6; i++) { await page.keyboard.press("ArrowDown"); await nap(page, 90); }
    await page.keyboard.press("Escape");
  });
  scenario("Barre latérale : replier puis déplier", () => open("/inbox"), async () => {
    await (await first(".side-toggle")).click();
    await nap(page, 450);
    await (await first(".side-toggle")).click();
    await nap(page, 450);
  });
  scenario("Menu du compte : ouvrir, thème clair, thème sombre, fermer", () => open("/inbox"), async () => {
    await (await first(".side-me")).click();
    await nap(page, 200);
    const sw = page.locator(".side-menu label", { hasText: "Thème clair" }).first();
    await sw.click();
    await nap(page, 350);
    await sw.click();
    await nap(page, 350);
    await page.keyboard.press("Escape");
    await (await first(".side-me")).click().catch(() => {});
  });

  // ── Inbox ────────────────────────────────────────────────────────────────────────────────────────
  scenario("Inbox : ouvrir une fiche, la fermer (Échap)", () => open("/inbox"), async () => {
    await (await first(".feed-row a.olink-stretch")).click();
    await page.waitForSelector("[role=dialog]", { timeout: 8000 });
    await nap(page, 700);
    await page.keyboard.press("Escape");
    await nap(page, 400);
  });
  scenario("Inbox : j ×6 puis k ×3", () => open("/inbox"), async () => {
    for (let i = 0; i < 6; i++) { await page.keyboard.press("j"); await nap(page, 110); }
    for (let i = 0; i < 3; i++) { await page.keyboard.press("k"); await nap(page, 110); }
  });
  scenario("Inbox : replier / déplier un groupe", () => open("/inbox"), async () => {
    // La poignée, pas le localisateur : replié, le groupe ne répond plus à [aria-expanded=true].
    const head = await (await first(".feed-group .group-head[aria-expanded=true]")).elementHandle();
    await head.click();
    await nap(page, 400);
    await head.click();
    await nap(page, 500);
  });
  scenario("Inbox : changer de tri / filtre", () => open("/inbox"), async () => {
    const f = page.locator(".main button.filter").first();
    await f.click(); await nap(page, 500);
    await f.click(); await nap(page, 500);
  });

  // ── Pipeline, Entreprises ────────────────────────────────────────────────────────────────────────
  scenario("Pipeline : parcourir les 6 onglets", () => open("/pipeline"), async () => {
    const tabs = page.locator(".main [role=tab].fl-tab");
    const n = await tabs.count();
    for (let i = 0; i < n; i++) { await tabs.nth(i).click(); await nap(page, 250); }
    await tabs.first().click();
  });
  scenario("Pipeline : trier par chaque colonne", () => open("/pipeline"), async () => {
    const s = page.locator(".main button.ent-sort");
    const n = await s.count();
    for (let i = 0; i < n; i++) { await s.nth(i).click(); await nap(page, 200); }
  });
  scenario("Pipeline : ouvrir une fiche, la fermer", () => open("/pipeline"), async () => {
    await (await first("tr.ent-row .ent-title-btn")).click();
    await page.waitForSelector("[role=dialog]", { timeout: 8000 });
    await nap(page, 700);
    await page.keyboard.press("Escape");
    await nap(page, 400);
  });
  scenario("Pipeline : glisser une ligne sur une autre étape puis la ramener (écrit)", () => open("/pipeline"), async () => {
    const tiles = page.locator(".main [role=tab].fl-tab");
    const here = await tiles.evaluateAll((ts) => ts.findIndex((t) => t.getAttribute("aria-selected") === "true"));
    const there = here === 0 ? 1 : 0;
    await page.dragAndDrop("tr.ent-row >> nth=0", `.main [role=tab].fl-tab >> nth=${there}`);
    await nap(page, 600);
    await tiles.nth(there).click(); await nap(page, 300);
    await page.dragAndDrop("tr.ent-row >> nth=0", `.main [role=tab].fl-tab >> nth=${here}`);
    await nap(page, 600);
  });
  scenario("Entreprises : trier, taper dans la recherche", () => open("/entreprises"), async () => {
    const s = page.locator(".main button.ent-sort");
    for (let i = 0; i < Math.min(4, await s.count()); i++) { await s.nth(i).click(); await nap(page, 200); }
    await (await first(".main input.field-in")).click();
    for (const ch of "goo") { await page.keyboard.type(ch); await nap(page, 120); }
    await page.keyboard.press("Meta+a"); await page.keyboard.press("Backspace");
    await nap(page, 300);
  });

  // ── Entraînement, Entretiens, Leviers, Réseau ───────────────────────────────────────────────────
  scenario("Entraînement : 4 catégories puis recherche", () => open("/entrainement/technique"), async () => {
    const f = page.locator(".ivq-facets a");
    for (let i = 1; i < Math.min(5, await f.count()); i++) { await f.nth(i).click(); await nap(page, 300); }
    await f.first().click(); await nap(page, 300);
    await (await first(".main input.field-in")).click();
    for (const ch of "prob") { await page.keyboard.type(ch); await nap(page, 120); }
    await page.keyboard.press("Meta+a"); await page.keyboard.press("Backspace");
    await nap(page, 300);
  });
  scenario("Entretiens : onglets", () => open("/entretiens"), async () => {
    const t = page.locator(".main nav a, .main [role=tab]");
    for (let i = 0; i < Math.min(3, await t.count()); i++) { await t.nth(i).click(); await nap(page, 600); }
  });
  scenario("Leviers : déplier un levier", () => open("/leviers"), async () => {
    const b = await (await first(".main button.lv-fold")).elementHandle();
    await b.click(); await nap(page, 400);
    await b.click(); await nap(page, 400);
  });
  scenario("Réseau : filtres et recherche", () => open("/reseau"), async () => {
    const f = page.locator(".main button.filter");
    for (let i = 0; i < await f.count(); i++) { await f.nth(i).click(); await nap(page, 250); }
    await (await first(".main input.field-in")).click();
    for (const ch of "mar") { await page.keyboard.type(ch); await nap(page, 120); }
    await page.keyboard.press("Meta+a"); await page.keyboard.press("Backspace");
  });

  // ── Aujourd'hui, Échéances ───────────────────────────────────────────────────────────────────────
  scenario("Aujourd'hui : ouvrir une fiche, la fermer", () => open("/"), async () => {
    await (await first(".main a.olink-stretch, .main .olink")).click();
    await page.waitForSelector("[role=dialog]", { timeout: 8000 });
    await nap(page, 700);
    await page.keyboard.press("Escape");
    await nap(page, 400);
  });
  scenario("Échéances : afficher puis masquer les passées", () => open("/echeances"), async () => {
    const sw = page.locator(".main label", { hasText: "Afficher les passées" }).first();
    await sw.click(); await nap(page, 500);
    await sw.click(); await nap(page, 400);
  });

  // ── Réglages, Mon CV ─────────────────────────────────────────────────────────────────────────────
  scenario("Réglages : parcourir les onglets", () => open("/reglages"), async () => {
    const t = page.locator(".main [role=tab]");
    const n = await t.count();
    for (let i = 0; i < n; i++) { await t.nth(i).click(); await nap(page, 250); }
    await t.first().click();
  });
  scenario("Réglages : taper dans un champ du profil", () => open("/reglages"), async () => {
    const f = await first(".main [role=tabpanel]:not([hidden]) input.field-in");
    await f.click();
    await page.keyboard.press("End");
    for (const ch of " test") { await page.keyboard.type(ch); await nap(page, 90); }
    for (let i = 0; i < 5; i++) { await page.keyboard.press("Backspace"); await nap(page, 60); }
    await page.locator(".main h1").first().click();
  });
  scenario("Réglages : cocher / décocher 4 cibles", () => open("/reglages"), async () => {
    const c = page.locator(".main button.tgt-chip");
    for (let i = 0; i < Math.min(4, await c.count()); i++) { await c.nth(i).click(); await nap(page, 150); await c.nth(i).click(); await nap(page, 150); }
  });
}
