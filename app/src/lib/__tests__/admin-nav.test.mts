/**
 * Administration › navigation (admin v3) : le modèle que lisent la sidebar, la barre du téléphone et la
 * palette. Les sept entrées, leurs adresses, les filets, la lettre de `G` puis lettre, l'entrée active
 * et la règle de chaque pastille. Valeurs attendues écrites à la main (brief admin-v3-shell, recherche § 5).
 */
import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

const nav = await import("../admin/nav");
const { ADMIN_NAV, ADMIN_HREF } = nav;

describe("les sept entrées", () => {
  it("dans l'ordre, avec leur adresse", () => {
    assert.deepEqual(
      ADMIN_NAV.map((e) => [e.label, e.href]),
      [
        ["Vue d’ensemble", "/admin"],
        ["Comptes", "/admin/comptes"],
        ["Argent", "/admin/argent"],
        ["IA", "/admin/ia"],
        ["Santé", "/admin/sante"],
        ["Support", "/admin/support"],
        ["Journal", "/admin/journal"],
      ],
    );
  });

  it("une seule source d'adresses : la table suit les entrées", () => {
    assert.deepEqual(Object.values(ADMIN_HREF), ADMIN_NAV.map((e) => e.href));
    assert.deepEqual(Object.keys(ADMIN_HREF), ADMIN_NAV.map((e) => e.key));
  });

  it("deux filets : avant Comptes et avant Santé", () => {
    assert.deepEqual(ADMIN_NAV.filter((e) => e.ruleBefore).map((e) => e.label), ["Comptes", "Santé"]);
  });

  it("Santé seule se déplie, sur trois ancres de sa page", () => {
    const withAnchors = ADMIN_NAV.filter((e) => e.anchors.length > 0);
    assert.deepEqual(withAnchors.map((e) => e.label), ["Santé"]);
    assert.deepEqual(
      withAnchors[0].anchors.map((a) => [a.label, a.href]),
      [
        ["Tâches du jour", "/admin/sante#hs-tasks"],
        ["Interrupteurs", "/admin/sante#hs-switches"],
        ["Base", "/admin/sante#hs-margin"],
      ],
    );
  });
});

describe("l'entrée active, à partir du chemin", () => {
  const cases: [string, string | null][] = [
    ["/admin", "vue"],
    ["/admin/", "vue"],
    ["/admin/comptes", "comptes"],
    ["/admin/comptes/0b1c", "comptes"],
    ["/admin/argent", "argent"],
    ["/admin/ia", "ia"],
    ["/admin/sante", "sante"],
    ["/admin/support", "support"],
    ["/admin/journal", "journal"],
    ["/admin/inconnu", null],
    ["/administration", null],
    ["/", null],
  ];
  for (const [path, expected] of cases) {
    it(`${path} → ${expected ?? "aucune"}`, () => assert.equal(nav.activeSection(path), expected));
  }
});

describe("G puis lettre", () => {
  it("sept lettres, toutes différentes : V, C, A, I, S, P, J", () => {
    assert.deepEqual(ADMIN_NAV.map((e) => e.letter), ["V", "C", "A", "I", "S", "P", "J"]);
  });

  it("la lettre mène à sa section, sans casse ; une autre touche ne mène nulle part", () => {
    assert.equal(nav.sectionForLetter("c"), "comptes");
    assert.equal(nav.sectionForLetter("P"), "support");
    assert.equal(nav.sectionForLetter("s"), "sante");
    assert.equal(nav.sectionForLetter("v"), "vue");
    assert.equal(nav.sectionForLetter("x"), null);
    assert.equal(nav.sectionForLetter(""), null);
  });
});

describe("au téléphone : quatre entrées dans la barre, le reste derrière « Plus »", () => {
  it("la barre porte Vue d'ensemble, Comptes, Santé et Support ; « Plus » porte Argent, IA et Journal", () => {
    assert.deepEqual(nav.PHONE_BAR.map((e) => e.label), ["Vue d’ensemble", "Comptes", "Santé", "Support"]);
    assert.deepEqual(nav.PHONE_MORE.map((e) => e.label), ["Argent", "IA", "Journal"]);
  });

  it("dans la barre, le libellé court de la vue d'ensemble", () => {
    assert.equal(nav.PHONE_BAR[0].short, "Vue");
  });
});

// ---------------------------------------------------------------------------------------------
// Les pastilles, depuis la vue d'ensemble lue
// ---------------------------------------------------------------------------------------------
const { readOverview } = await import("../admin/morning");

// Vendredi 11 décembre 2026, 09:14 UTC ; plafond d'IA à 50 $.
const NOW = new Date(Date.UTC(2026, 11, 11, 9, 14));
const CTX = { capUsd: 50, now: NOW };

/** Un jsonb d'`admin_overview()` où tout va bien ; chaque test ne change que ce qu'il regarde. */
function overview(over: { paymentFailed?: number; failed?: number; stuck?: number; spent?: number; sentinelOk?: boolean | null; scanAt?: string | null; sober?: boolean } = {}) {
  return readOverview({
    accounts: 41,
    blocked: 2,
    jobs_failed_14d: over.failed ?? 0,
    jobs_stuck: over.stuck ?? 0,
    money: { mrr_cents: 14574, paying: 17, gifted: 2, gifts_ending_7d: 0, payment_failed: over.paymentFailed ?? 0 },
    ai: { spent_month_usd: over.spent ?? 18, last_7_days_usd: 7 },
    health: {
      last_scan: over.scanAt === null ? null : { started_at: over.scanAt ?? "2026-12-11T05:00:00+00:00" },
      sentinel: over.sentinelOk === null ? null : { finished_at: "2026-12-11T06:02:00+00:00", ok: over.sentinelOk ?? true, failed: over.sentinelOk === false ? ["app"] : [] },
      quota: { sober_mode: over.sober ?? false },
    },
  });
}
const badges = (over: Parameters<typeof overview>[0] = {}) => nav.navBadges(overview(over), CTX);

describe("pastilles : rien quand tout va bien", () => {
  it("aucune entrée ne porte de pastille", () => {
    assert.deepEqual(badges(), {});
  });

  it("Vue d'ensemble, Comptes, Support et Journal n'en portent jamais, même quand tout est rouge", () => {
    const all = badges({ paymentFailed: 3, failed: 4, stuck: 1, spent: 60, sentinelOk: false, sober: true, scanAt: "2026-12-08T05:00:00+00:00" });
    assert.deepEqual(Object.keys(all).sort(), ["argent", "ia", "sante"]);
  });
});

describe("pastille d'Argent : le nombre de paiements refusés", () => {
  it("un paiement refusé", () => {
    assert.deepEqual(badges({ paymentFailed: 1 }).argent, { kind: "count", count: 1, text: "1 paiement refusé" });
  });
  it("plusieurs", () => {
    assert.deepEqual(badges({ paymentFailed: 3 }).argent, { kind: "count", count: 3, text: "3 paiements refusés" });
  });
  it("à zéro, le nombre disparaît", () => {
    assert.equal(badges({ paymentFailed: 0 }).argent, undefined);
  });
  it("une base qui ne donne pas l'argent : pas de pastille", () => {
    assert.equal(nav.navBadges(readOverview({ accounts: 3 }), CTX).argent, undefined);
  });
});

describe("pastille d'IA : les travaux en échec ou bloqués, sinon le plafond", () => {
  it("le nombre additionne échecs et blocages", () => {
    assert.deepEqual(badges({ failed: 16, stuck: 1 }).ia, { kind: "count", count: 17, text: "17 travaux en échec ou bloqués" });
  });
  it("un seul travail", () => {
    assert.deepEqual(badges({ stuck: 1 }).ia, { kind: "count", count: 1, text: "1 travail en échec ou bloqué" });
  });
  it("une seule pastille : le nombre passe devant le plafond, la dépense reste dans le nom lu", () => {
    assert.deepEqual(badges({ failed: 2, spent: 45 }).ia, {
      kind: "count",
      count: 2,
      text: "2 travaux en échec ou bloqués, dépense d’IA à 80 % du plafond",
    });
    assert.deepEqual(badges({ stuck: 1, spent: 50 }).ia, {
      kind: "count",
      count: 1,
      text: "1 travail en échec ou bloqué, plafond de dépense d’IA atteint",
    });
  });
  it("sans travail en échec : point orange à 80 % du plafond", () => {
    assert.deepEqual(badges({ spent: 40 }).ia, { kind: "dot", tone: "warn", text: "dépense d’IA à 80 % du plafond" });
  });
  it("sous 80 % : rien", () => {
    assert.equal(badges({ spent: 39.99 }).ia, undefined);
  });
  it("plafond atteint : le point reste orange, le nom lu dit le plafond", () => {
    assert.deepEqual(badges({ spent: 50 }).ia, { kind: "dot", tone: "warn", text: "plafond de dépense d’IA atteint" });
  });
});

describe("pastille de Santé : un point, jamais un nombre", () => {
  it("rouge si la sentinelle a vu une panne", () => {
    assert.deepEqual(badges({ sentinelOk: false }).sante, { kind: "dot", tone: "fail", text: "la sentinelle a vu une panne" });
  });
  it("orange en mode sobre", () => {
    assert.deepEqual(badges({ sober: true }).sante, { kind: "dot", tone: "warn", text: "mode sobre allumé" });
  });
  it("orange si le dernier scan a plus de 36 h", () => {
    assert.deepEqual(badges({ scanAt: "2026-12-09T21:13:00+00:00" }).sante, { kind: "dot", tone: "warn", text: "dernier scan en retard" });
  });
  it("à 36 h pile, le scan n'est pas en retard", () => {
    assert.equal(badges({ scanAt: "2026-12-09T21:14:00+00:00" }).sante, undefined);
  });
  it("mode sobre et scan en retard : un seul point, les deux raisons", () => {
    assert.deepEqual(badges({ sober: true, scanAt: "2026-12-08T05:00:00+00:00" }).sante, { kind: "dot", tone: "warn", text: "mode sobre allumé, dernier scan en retard" });
  });
  it("la panne passe devant l'orange", () => {
    assert.equal(badges({ sentinelOk: false, sober: true }).sante?.kind === "dot" && badges({ sentinelOk: false, sober: true }).sante?.tone, "fail");
  });
  it("sentinelle jamais passée, scan jamais relevé : rien à affirmer", () => {
    assert.equal(badges({ sentinelOk: null, scanAt: null }).sante, undefined);
  });
  it("les travaux en échec ne font pas un nombre sur Santé", () => {
    assert.equal(badges({ failed: 9 }).sante, undefined);
  });
});

describe("le nom lu par un lecteur d'écran porte la pastille", () => {
  it("sans pastille, le libellé seul", () => {
    assert.equal(nav.entryName(nav.navEntry("comptes"), undefined), "Comptes");
  });
  it("avec un nombre", () => {
    assert.equal(nav.entryName(nav.navEntry("argent"), badges({ paymentFailed: 2 }).argent), "Argent, 2 paiements refusés");
  });
  it("avec un point", () => {
    assert.equal(nav.entryName(nav.navEntry("sante"), badges({ sober: true }).sante), "Santé, mode sobre allumé");
  });
});

describe("« Plus », au téléphone : un point s'il cache une pastille", () => {
  it("rien derrière : pas de point", () => {
    assert.equal(nav.moreBadge(badges({ sentinelOk: false })), undefined);
  });
  it("un nombre derrière (Argent ou IA) : point rouge, la raison dite", () => {
    assert.deepEqual(nav.moreBadge(badges({ paymentFailed: 1 })), { kind: "dot", tone: "fail", text: "Argent : 1 paiement refusé" });
  });
  it("un point orange derrière : point orange", () => {
    assert.deepEqual(nav.moreBadge(badges({ spent: 45 })), { kind: "dot", tone: "warn", text: "IA : dépense d’IA à 80 % du plafond" });
  });
  it("deux pastilles derrière : le rouge l'emporte, les deux raisons", () => {
    assert.deepEqual(nav.moreBadge(badges({ paymentFailed: 2, spent: 45 })), {
      kind: "dot",
      tone: "fail",
      text: "Argent : 2 paiements refusés ; IA : dépense d’IA à 80 % du plafond",
    });
  });
});

describe("la vue d'ensemble n'a pas pu être lue : la barre le dit, sans rien affirmer", () => {
  const unread = nav.navBadges(null, CTX);
  it("Argent, IA et Santé portent un signe neutre, jamais un nombre ni une couleur d'alerte", () => {
    assert.deepEqual(Object.keys(unread).sort(), ["argent", "ia", "sante"]);
    for (const badge of Object.values(unread)) assert.deepEqual(badge, { kind: "unread", text: "état non lu" });
  });
  it("le nom lu le dit", () => {
    assert.equal(nav.entryName(nav.navEntry("argent"), unread.argent), "Argent, état non lu");
    assert.equal(nav.entryName(nav.navEntry("sante"), unread.sante), "Santé, état non lu");
  });
  it("les entrées sans pastille n'en gagnent pas", () => {
    assert.equal(unread.vue, undefined);
    assert.equal(unread.comptes, undefined);
    assert.equal(unread.support, undefined);
    assert.equal(unread.journal, undefined);
  });
  it("« Plus » ne vire ni au rouge ni à l'orange : il porte le même signe neutre", () => {
    assert.deepEqual(nav.moreBadge(unread), { kind: "unread", text: "Argent : état non lu ; IA : état non lu" });
  });
});

describe("goChord : G puis une lettre mène à une section", () => {
  it("G arme, la lettre part", () => {
    const armed = nav.goChord(null, "g", 1_000);
    assert.deepEqual(armed, { armedAt: 1_000, go: null, taken: false });
    assert.deepEqual(nav.goChord(armed.armedAt, "c", 1_400), { armedAt: null, go: "comptes", taken: true });
  });
  it("majuscule ou minuscule, c'est la même touche", () => {
    assert.deepEqual(nav.goChord(nav.goChord(null, "G", 0).armedAt, "P", 100), { armedAt: null, go: "support", taken: true });
  });
  it("une lettre seule, sans G avant, ne fait rien", () => {
    assert.deepEqual(nav.goChord(null, "c", 1_000), { armedAt: null, go: null, taken: false });
  });
  it("passé une seconde et demie, G est oublié", () => {
    assert.deepEqual(nav.goChord(1_000, "c", 2_500), { armedAt: null, go: "comptes", taken: true });
    assert.deepEqual(nav.goChord(1_000, "c", 2_501), { armedAt: null, go: null, taken: false });
  });
  it("une lettre qui n'ouvre rien désarme ; G de nouveau réarme", () => {
    assert.deepEqual(nav.goChord(1_000, "x", 1_100), { armedAt: null, go: null, taken: true });
    assert.deepEqual(nav.goChord(1_000, "g", 1_100), { armedAt: 1_100, go: null, taken: true });
  });
});

// Sur Comptes, le registre écoute aussi J et K. La règle qui départage : `taken`.
describe("goChord : accord armé, la touche suivante appartient à la barre", () => {
  it("G puis J ouvre le Journal et la touche est prise (le registre ne descend pas d'une ligne)", () => {
    assert.deepEqual(nav.goChord(nav.goChord(null, "g", 5_000).armedAt, "j", 5_200), { armedAt: null, go: "journal", taken: true });
  });
  it("G seul n'est pas pris : rien d'autre que la barre n'en fait quelque chose, et il reste lisible ailleurs", () => {
    assert.equal(nav.goChord(null, "g", 5_000).taken, false);
  });
  it("J ou K seuls ne sont pas pris : ils parcourent le registre", () => {
    assert.equal(nav.goChord(null, "j", 5_000).taken, false);
    assert.equal(nav.goChord(null, "k", 5_000).taken, false);
  });
  it("G oublié (plus d'une seconde et demie) : J revient au registre", () => {
    assert.deepEqual(nav.goChord(5_000, "j", 6_501), { armedAt: null, go: null, taken: false });
  });
  it("une lettre sans section, accord armé : prise quand même (elle ne fuit pas vers la page), et l'accord tombe", () => {
    assert.deepEqual(nav.goChord(5_000, "k", 5_100), { armedAt: null, go: null, taken: true });
  });
});

describe("shortcutList : ce que « ? » affiche dans la palette", () => {
  it("sur un Mac : ⌘, puis G et la lettre de chaque section, dans l'ordre de la barre", () => {
    assert.deepEqual(nav.shortcutList(true), [
      { keys: ["⌘", "K"], label: "Chercher ou agir" },
      { keys: ["⌘", "\\"], label: "Replier ou déplier la barre" },
      { keys: ["G", "V"], label: "Aller à Vue d’ensemble" },
      { keys: ["G", "C"], label: "Aller à Comptes" },
      { keys: ["G", "A"], label: "Aller à Argent" },
      { keys: ["G", "I"], label: "Aller à IA" },
      { keys: ["G", "S"], label: "Aller à Santé" },
      { keys: ["G", "P"], label: "Aller à Support" },
      { keys: ["G", "J"], label: "Aller à Journal" },
      { keys: ["?"], label: "Voir ces raccourcis" },
    ]);
  });
  it("ailleurs : Ctrl à la place de ⌘", () => {
    assert.deepEqual(nav.shortcutList(false).slice(0, 2).map((s) => s.keys), [["Ctrl", "K"], ["Ctrl", "\\"]]);
  });
});

describe("refreshDue : relire les pastilles au retour sur l'onglet, une fois par minute au plus", () => {
  it("moins d'une minute après la dernière lecture : non", () => {
    assert.equal(nav.refreshDue(10_000, 69_999), false);
  });
  it("une minute ou plus : oui", () => {
    assert.equal(nav.refreshDue(10_000, 70_000), true);
  });
});

describe("le repli se garde à part de celui de l'app", () => {
  it("sa propre clé, lue par un script sans dépendance", () => {
    assert.equal(nav.ADMIN_SIDE_KEY, "kairo.admin.sidebar");
    assert.notEqual(nav.ADMIN_SIDE_KEY, "kairo.sidebar");
    assert.ok(nav.ADMIN_SIDE_BOOT.includes('"kairo.admin.sidebar"'));
    assert.ok(nav.ADMIN_SIDE_BOOT.includes("adminSide"));
  });
  it("le script pose l'attribut quand le choix gardé est « collapsed », et seulement alors", () => {
    const run = (stored: string | null) => {
      const dataset: Record<string, string> = {};
      const env = { localStorage: { getItem: () => stored }, document: { documentElement: { dataset } } };
      new Function("localStorage", "document", nav.ADMIN_SIDE_BOOT)(env.localStorage, env.document);
      return dataset.adminSide;
    };
    assert.equal(run("collapsed"), "collapsed");
    assert.equal(run("expanded"), undefined);
    assert.equal(run(null), undefined);
  });
  it("un stockage interdit (navigation privée) ne casse rien", () => {
    const dataset: Record<string, string> = {};
    const throwing = { getItem: () => { throw new Error("denied"); } };
    new Function("localStorage", "document", nav.ADMIN_SIDE_BOOT)(throwing, { documentElement: { dataset } });
    assert.equal(dataset.adminSide, undefined);
  });
});

describe("pastille en chiffre : ce qui s'affiche, et ce qui se lit (admin v3, finition 3)", () => {
  it("jusqu'à 99, le nombre tel quel", () => {
    assert.equal(nav.badgeFigure(1), "1");
    assert.equal(nav.badgeFigure(17), "17");
    assert.equal(nav.badgeFigure(99), "99");
  });
  it("au-delà, « 99+ » : la pastille garde sa largeur", () => {
    assert.equal(nav.badgeFigure(100), "99+");
    assert.equal(nav.badgeFigure(1234), "99+");
  });
  it("le nom lu garde le nombre exact, jamais « 99+ »", () => {
    const argent = ADMIN_NAV.find((e) => e.key === "argent")!;
    assert.equal(nav.entryName(argent, { kind: "count", count: 120, text: "120 paiements refusés" }), "Argent, 120 paiements refusés");
  });
});
