/**
 * Administration › Journal (admin v3) : familles de gestes, vue gardée dans l'adresse, regroupement par
 * jour (heure de Zurich), phrase de tête. Valeurs écrites à la main.
 */
import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

const j = await import("../admin/journal");

describe("auditFamily : chaque geste du journal a sa famille", () => {
  it("les gestes faits pour quelqu'un sont des gestes sur un compte", () => {
    for (const action of ["gift_months", "block", "unblock", "view_as_start", "view_as_stop", "account_delete"]) {
      assert.equal(j.auditFamily(action), "comptes", action);
    }
  });

  it("un travail rejoué et un interrupteur ont chacun la leur", () => {
    assert.equal(j.auditFamily("job_replay"), "travaux");
    assert.equal(j.auditFamily("switch_set"), "interrupteurs");
  });

  it("un geste inconnu n'entre dans aucune famille (il reste visible sous « Tous »)", () => {
    assert.equal(j.auditFamily("something_new"), null);
    assert.equal(j.auditFamily(""), null);
  });
});

const ROWS = [
  { at: "2026-12-13T09:02:00Z", action: "unblock", target_user: "u-lea", email: "lea@example.org", detail: {} },
  { at: "2026-12-13T08:40:00Z", action: "switch_set", target_user: null, email: null, detail: { name: "gmail_sync", enabled: false } },
  { at: "2026-12-12T23:30:00Z", action: "job_replay", target_user: "u-bob", email: "bob@example.org", detail: { kind: "score" } },
  { at: "2026-12-12T17:05:00Z", action: "gift_months", target_user: "u-gone", email: null, detail: { months: 2, mode: "extend" } },
  { at: "2026-11-30T10:00:00Z", action: "something_new", target_user: null, email: null, detail: {} },
];

describe("readJournalView / journalHref : la vue est gardée dans l'adresse (?vue=)", () => {
  it("sans vue, ou avec une vue inconnue : tous les gestes", () => {
    assert.equal(j.readJournalView(undefined), "tous");
    assert.equal(j.readJournalView(""), "tous");
    assert.equal(j.readJournalView("argent"), "tous");
    assert.equal(j.readJournalView(["comptes", "travaux"]), "comptes");
  });

  it("les trois familles se lisent telles quelles", () => {
    assert.equal(j.readJournalView("comptes"), "comptes");
    assert.equal(j.readJournalView("travaux"), "travaux");
    assert.equal(j.readJournalView("interrupteurs"), "interrupteurs");
  });

  it("« Tous » n'ajoute rien à l'adresse, une famille s'y écrit", () => {
    assert.equal(j.journalHref("tous"), "/admin/journal");
    assert.equal(j.journalHref("travaux"), "/admin/journal?vue=travaux");
  });
});

describe("journalViews : les vues proposées, avec leur compte", () => {
  it("« Tous » compte tout, chaque famille ses gestes ; un geste inconnu ne compte que dans « Tous »", () => {
    assert.deepEqual(j.journalViews(ROWS), [
      { key: "tous", label: "Tous", count: 5 },
      { key: "comptes", label: "Comptes", count: 2 },
      { key: "travaux", label: "Travaux", count: 1 },
      { key: "interrupteurs", label: "Interrupteurs", count: 1 },
    ]);
  });

  it("une famille vide reste proposée, à zéro (les vues ne changent pas de place)", () => {
    assert.deepEqual(
      j.journalViews([ROWS[0]!]).map((v) => `${v.label} ${v.count}`),
      ["Tous 1", "Comptes 1", "Travaux 0", "Interrupteurs 0"],
    );
  });
});

describe("filterJournal : les gestes d'une vue, dans l'ordre reçu", () => {
  it("« Tous » rend tout", () => {
    assert.equal(j.filterJournal(ROWS, "tous").length, 5);
  });

  it("une famille ne garde que ses gestes", () => {
    assert.deepEqual(j.filterJournal(ROWS, "comptes").map((r) => r.action), ["unblock", "gift_months"]);
    assert.deepEqual(j.filterJournal(ROWS, "interrupteurs").map((r) => r.action), ["switch_set"]);
  });
});

describe("journalDays : les gestes rangés par jour, heure de Zurich", () => {
  const NOW = new Date("2026-12-13T10:00:00Z"); // dimanche 13 décembre, 11:00 à Zurich
  const days = j.journalDays(ROWS, NOW);

  it("aujourd'hui, hier, puis le jour en toutes lettres ; l'ordre reçu est gardé", () => {
    assert.deepEqual(
      days.map((d) => [d.day, d.label, d.lines.map((l) => l.time)]),
      [
        // 23:30 UTC la veille = 00:30 à Zurich : le geste est d'aujourd'hui.
        ["2026-12-13", "Aujourd’hui", ["10:02", "09:40", "00:30"]],
        ["2026-12-12", "Hier", ["18:05"]],
        ["2026-11-30", "lundi 30 novembre", ["11:00"]],
      ],
    );
  });

  it("une ligne dit quoi en mots, jamais le nom technique du geste", () => {
    const texts = days.flatMap((d) => d.lines.map((l) => l.text));
    assert.equal(texts[0], "Accès rendu");
    assert.equal(texts[1], "Interrupteur coupé : Courrier");
    assert.equal(texts[3], "2 mois offerts (échéance repoussée)");
    assert.equal(texts[4], "Action");
  });

  it("pour qui : un lien vers la fiche, « compte supprimé » sans lien, rien pour un geste sans compte", () => {
    const targets = days.flatMap((d) => d.lines.map((l) => l.target));
    assert.deepEqual(targets[0], { href: "/admin/comptes?compte=u-lea", label: "lea@example.org" });
    assert.equal(targets[1], null);
    assert.deepEqual(targets[3], { href: null, label: "compte supprimé" });
  });

  it("la date entière de chaque geste, pour l'infobulle", () => {
    assert.equal(days[0]!.lines[0]!.full, "dimanche 13 décembre 2026 à 10:02");
    assert.equal(days[2]!.lines[0]!.full, "lundi 30 novembre 2026 à 11:00");
  });

  it("une autre année s'écrit", () => {
    const old = j.journalDays([{ at: "2025-12-30T08:00:00Z", action: "block", target_user: null, email: null, detail: {} }], NOW);
    assert.equal(old[0]!.label, "mardi 30 décembre 2025");
  });

  it("chaque ligne a une clé à elle, même à la même seconde", () => {
    const twice = j.journalDays([ROWS[0]!, ROWS[0]!], NOW);
    const keys = twice[0]!.lines.map((l) => l.key);
    assert.equal(new Set(keys).size, 2);
  });

  it("aucun geste : aucun jour", () => {
    assert.deepEqual(j.journalDays([], NOW), []);
  });
});

describe("journalReading : la phrase de tête dit ce qu'on lit, et la limite de la base", () => {
  it("journal vide : ce qui s'y inscrira", () => {
    assert.equal(
      j.journalReading(0, 0, "tous"),
      "Aucun geste pour l’instant. Offrir un mois, suspendre un compte, rejouer un travail ou couper un interrupteur s’inscrit ici.",
    );
  });

  it("sous la limite : le nombre de gestes", () => {
    assert.equal(j.journalReading(1, 1, "tous"), "1 geste au journal.");
    assert.equal(j.journalReading(12, 12, "tous"), "12 gestes au journal, du plus récent au plus ancien.");
  });

  it("à la limite : « les 100 derniers gestes », sans pagination", () => {
    assert.equal(j.JOURNAL_LIMIT, 100);
    assert.equal(j.journalReading(100, 100, "tous"), "Les 100 derniers gestes, du plus récent au plus ancien. Il y en a peut-être de plus anciens : ils ne s’affichent pas ici.");
  });

  it("une famille : son nombre, en mots", () => {
    assert.equal(j.journalReading(12, 3, "comptes"), "3 gestes sur des comptes.");
    assert.equal(j.journalReading(12, 1, "comptes"), "1 geste sur un compte.");
    assert.equal(j.journalReading(12, 2, "travaux"), "2 travaux rejoués.");
    assert.equal(j.journalReading(12, 1, "interrupteurs"), "1 geste sur un interrupteur.");
  });

  it("une famille à la limite : comptée parmi les 100 derniers gestes seulement", () => {
    assert.equal(j.journalReading(100, 40, "comptes"), "40 gestes sur des comptes, parmi les 100 derniers gestes.");
  });

  it("une famille vide : une phrase, pas une liste vide", () => {
    assert.equal(j.journalReading(12, 0, "travaux"), "Aucun travail rejoué pour l’instant.");
    assert.equal(j.journalReading(100, 0, "interrupteurs"), "Aucun geste sur un interrupteur parmi les 100 derniers gestes.");
  });
});
