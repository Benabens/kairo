/**
 * Administration › Argent › « Parcours des inscrits » : l'entonnoir de `kairo_funnel()` (237), lu dans
 * `admin_overview().funnel` (245). Étapes en mots, parts des inscrits, semaines, cas vides. Valeurs
 * écrites à la main.
 */
import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

const f = await import("../admin/funnel");

const sp = (s: string): string => s.replace(/[  ]/g, " ");
// Vendredi 11 décembre 2026.
const NOW = new Date("2026-12-11T09:14:00Z");

const RAW = {
  depuis: "2026-09-18",
  semaines: [
    { semaine: "2026-11-23", inscrits: 12, profil_rempli: 9, abonnes: 4, payants_aujourd_hui: 3, offre_notee: 4, offre_retenue: 3, candidature: 2, assistant_connecte: 1, resilies: 1 },
    { semaine: "2026-11-30", inscrits: 6, profil_rempli: 5, abonnes: 2, payants_aujourd_hui: 2, offre_notee: 2, offre_retenue: 1, candidature: 0, assistant_connecte: 0, resilies: 0 },
    { semaine: "2026-12-07", inscrits: 2, profil_rempli: 1, abonnes: 0, payants_aujourd_hui: 0, offre_notee: 0, offre_retenue: 0, candidature: 0, assistant_connecte: 0, resilies: 0 },
  ],
};

describe("funnelSteps : les marches sur toute la fenêtre, en parts des inscrits", () => {
  const steps = f.funnelSteps(f.readFunnel(RAW)!);

  it("six marches dans l'ordre du parcours, en mots simples", () => {
    assert.deepEqual(steps.map((s) => s.label), [
      "Inscrits",
      "Profil rempli",
      "Abonnés",
      "Ont gardé une offre",
      "Ont candidaté",
      "Ont relié Claude",
    ]);
  });

  it("20 inscrits ; 15 profils (75 %), 6 abonnés (30 %), 4 offres gardées (20 %), 2 candidatures (10 %), 1 Claude (5 %)", () => {
    assert.deepEqual(steps.map((s) => s.count), [20, 15, 6, 4, 2, 1]);
    assert.deepEqual(steps.map((s) => sp(s.share)), ["100 %", "75 %", "30 %", "20 %", "10 %", "5 %"]);
    assert.deepEqual(steps.map((s) => s.ratio), [1, 0.75, 0.3, 0.2, 0.1, 0.05]);
  });

  it("chaque marche dit ce qu'elle compte (définition au survol, sans nom de table)", () => {
    for (const s of steps) assert.equal(/[a-z]+_[a-z]+|\(\)/.test(s.hint), false, s.hint);
    assert.match(steps[3].hint, /suivi/);
  });

  it("les à-côtés : 5 payants aujourd'hui, 1 résilié", () => {
    assert.deepEqual(f.funnelAside(f.readFunnel(RAW)!), { payingNow: 5, cancelled: 1 });
  });
});

describe("funnelWeeks : une ligne par semaine d'inscription, la plus récente d'abord", () => {
  const weeks = f.funnelWeeks(f.readFunnel(RAW)!, NOW);

  it("trois semaines, datées par leur lundi en mots", () => {
    assert.deepEqual(weeks.map((w) => sp(w.label)), ["7 déc.", "30 nov.", "23 nov."]);
  });

  it("chaque marche en nombre et en part des inscrits de la semaine", () => {
    const nov23 = weeks[2];
    assert.equal(nov23.signups, 12);
    assert.deepEqual(nov23.cells.map((c) => c.count), [9, 4, 3, 2, 1]);
    assert.deepEqual(nov23.cells.map((c) => sp(c.share)), ["75 %", "33,3 %", "25 %", "16,7 %", "8,3 %"]);
  });

  it("une marche à zéro n'a pas de part : « 0 » suffit, sans « 0 % » répété à chaque case", () => {
    const dec7 = weeks[0];
    assert.deepEqual(dec7.cells.map((c) => [c.count, sp(c.share)]), [[1, "50 %"], [0, ""], [0, ""], [0, ""], [0, ""]]);
  });

  it("une semaine de moins de 14 jours est « récente » : ses inscrits n'ont pas fini leur parcours", () => {
    assert.deepEqual(weeks.map((w) => w.recent), [true, true, false]);
  });
});

describe("cas vides", () => {
  it("aucune inscription sur la fenêtre : des marches à zéro, part « — », aucune semaine", () => {
    const empty = f.readFunnel({ depuis: "2026-09-18", semaines: [] })!;
    assert.deepEqual(f.funnelSteps(empty).map((s) => [s.count, s.share]), [
      [0, "—"],
      [0, "—"],
      [0, "—"],
      [0, "—"],
      [0, "—"],
      [0, "—"],
    ]);
    assert.deepEqual(f.funnelWeeks(empty, NOW), []);
    assert.equal(f.funnelSteps(empty)[1].ratio, 0);
  });

  it("clé absente (base sans la 237) ou illisible → null, jamais une exception", () => {
    assert.equal(f.readFunnel(null), null);
    assert.equal(f.readFunnel("x"), null);
    assert.equal(f.readFunnel({ semaines: "x" }), null);
  });

  it("une semaine mal formée est ignorée, un nombre manquant compte zéro", () => {
    const r = f.readFunnel({ semaines: [{ semaine: "pas une date", inscrits: 3 }, { semaine: "2026-12-07", inscrits: "4" }] })!;
    assert.equal(r.weeks.length, 1);
    assert.deepEqual(f.funnelSteps(r).map((s) => s.count), [4, 0, 0, 0, 0, 0]);
  });
});
