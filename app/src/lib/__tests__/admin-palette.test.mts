/**
 * Administration › actions rapides (⌘K) : filtrage et ordre des actions et des comptes, aperçu de
 * chaque action, refus sans compte choisi, cas vides. Valeurs écrites à la main.
 */
import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

const p = await import("../admin/palette");

const LEA = { id: "u-lea", email: "lea@example.org", isOwner: false, blocked: false };
const BLOCKED = { id: "u-bob", email: "bob@example.org", isOwner: false, blocked: true };
const OWNER = { id: "u-ben", email: "ben@example.org", isOwner: true, blocked: false };

describe("rankActions : actions de la palette", () => {
  it("sans saisie ni compte : les actions dans leur ordre, celles sur un compte finissent par « … »", () => {
    assert.deepEqual(
      p.rankActions("", null).map((a) => a.label),
      [
        "Ouvrir la fiche de …",
        "Écrire à …",
        "Voir les messages de …",
        "Offrir un mois à …",
        "Voir comme …",
        "Suspendre …",
        "Rejouer les échecs",
        "Aller à Vue d’ensemble",
        "Aller à Comptes",
        "Aller à Argent",
        "Aller à IA",
        "Aller à Santé",
        "Aller à Support",
        "Aller à Journal",
        "Voir les raccourcis clavier",
      ],
    );
  });

  it("les raccourcis : une liste à lire, rien à confirmer, pas de compte à choisir", () => {
    const a = p.rankActions("raccourcis", null);
    assert.deepEqual(a.map((x) => [x.key, x.needsAccount]), [["shortcuts", false]]);
    assert.deepEqual(p.planAction("shortcuts", null, { billing: true }), { kind: "shortcuts" });
  });

  it("« off » : « Offrir un mois à … » (début du libellé) avant tout le reste", () => {
    assert.equal(p.rankActions("off", null)[0].key, "gift");
  });

  it("« journal » et « support » trouvent leur page", () => {
    assert.deepEqual(p.rankActions("journal", null).map((a) => a.key), ["go:journal"]);
    assert.deepEqual(p.rankActions("support", null).map((a) => a.key), ["go:support"]);
  });

  it("sans casse ni accents : « sante » trouve « Aller à Santé »", () => {
    assert.deepEqual(p.rankActions("sante", null).map((a) => a.key), ["go:sante"]);
  });

  it("le début d'un mot passe avant un morceau de mot : « re » → Rejouer, puis Écrire et Suspendre", () => {
    assert.deepEqual(p.rankActions("re", null).map((a) => a.key), ["replay", "write", "block"]);
  });

  it("un compte choisi : ses actions, nommées par son adresse ; « Rendre l'accès » s'il est suspendu", () => {
    assert.deepEqual(
      p.rankActions("", LEA).map((a) => a.label),
      [
        "Ouvrir la fiche de lea@example.org",
        "Écrire à lea@example.org",
        "Voir les messages de lea@example.org",
        "Offrir un mois à lea@example.org",
        "Voir comme lea@example.org",
        "Suspendre lea@example.org",
      ],
    );
    assert.deepEqual(
      p.rankActions("", BLOCKED).map((a) => a.key),
      ["open", "write", "messages", "gift", "view", "unblock"],
    );
  });

  it("aucune action ne correspond → liste vide ; jamais de suppression de compte", () => {
    assert.deepEqual(p.rankActions("zzz", null), []);
    assert.deepEqual(p.rankActions("supprimer", LEA), []);
  });
});

describe("rankAccounts : recherche de compte", () => {
  const accounts = [
    { id: "1", email: "alea@example.org", isOwner: false, blocked: false },
    { id: "2", email: "zoe@example.org", isOwner: false, blocked: false },
    { id: "3", email: "paul.lea@example.org", isOwner: false, blocked: false },
    LEA,
  ];

  it("« lea » : l'adresse qui commence par lea, puis un mot qui commence par lea, puis le reste", () => {
    assert.deepEqual(p.rankAccounts("lea", accounts).map((a) => a.email), ["lea@example.org", "paul.lea@example.org", "alea@example.org"]);
  });

  it("moins de deux lettres → rien (on ne liste pas tous les comptes)", () => {
    assert.deepEqual(p.rankAccounts("l", accounts), []);
    assert.equal(p.searchable(" l "), false);
    assert.equal(p.searchable("le"), true);
  });

  it("un compte trouvé par son nom (pas son adresse) reste dans la liste", () => {
    const bob = { id: "4", email: "b.m@example.org", name: "Bob Martin", isOwner: false, blocked: false };
    assert.deepEqual(p.rankAccounts("martin", [bob]).map((a) => a.id), ["4"]);
  });

  it("aucun compte ne correspond → liste vide", () => {
    assert.deepEqual(p.rankAccounts("xyz", accounts), []);
  });
});

describe("planAction : aperçu, refus, navigation", () => {
  it("une action sur un compte, sans compte choisi → refusée", () => {
    assert.deepEqual(p.planAction("gift", null, { billing: true }), { kind: "refused", message: "Choisis d’abord un compte." });
    assert.deepEqual(p.planAction("block", null, { billing: true }), { kind: "refused", message: "Choisis d’abord un compte." });
  });

  it("offrir un mois : ce qui va se passer, puis le bouton qui le fait", () => {
    const plan = p.planAction("gift", LEA, { billing: true });
    assert.equal(plan.kind, "confirm");
    if (plan.kind !== "confirm") return;
    assert.equal(plan.title, "Offrir un mois à lea@example.org");
    assert.equal(
      plan.preview,
      "Stripe repousse sa prochaine échéance d’un mois ; sans abonnement, il lui ouvre un mois offert qui s’arrête seul. L’action s’inscrit au journal.",
    );
    assert.equal(plan.confirm, "Offrir 1 mois");
  });

  it("offrir sans Stripe configuré → refusé", () => {
    assert.deepEqual(p.planAction("gift", LEA, { billing: false }), { kind: "refused", message: "Stripe n’est pas configuré ici." });
  });

  it("rien sur son propre compte (offrir, voir comme, suspendre)", () => {
    for (const key of ["gift", "view", "block"] as const) {
      assert.deepEqual(p.planAction(key, OWNER, { billing: true }), { kind: "refused", message: "Pas sur ton propre compte." });
    }
  });

  it("suspendre un compte déjà suspendu → refusé ; rendre l'accès à un compte actif → refusé", () => {
    assert.equal(p.planAction("block", BLOCKED, { billing: true }).kind, "refused");
    assert.equal(p.planAction("unblock", LEA, { billing: true }).kind, "refused");
  });

  it("ouvrir la fiche et aller à un onglet : une navigation, sans aperçu", () => {
    assert.deepEqual(p.planAction("open", LEA, { billing: true }), { kind: "go", href: "/admin/comptes?compte=u-lea" });
    assert.deepEqual(p.planAction("go:sante", null, { billing: true }), { kind: "go", href: "/admin/sante" });
    // Admin v3 : les deux pages sans onglet s'atteignent d'ici.
    assert.deepEqual(p.planAction("go:support", null, { billing: true }), { kind: "go", href: "/admin/support" });
    assert.deepEqual(p.planAction("go:journal", null, { billing: true }), { kind: "go", href: "/admin/journal" });
  });
});

describe("replayPlan : rejouer les échecs", () => {
  it("14 travaux en échec, par cause → l'aperçu les compte", () => {
    const plan = p.replayPlan({
      total: 14,
      rows: [
        { kind: "quota", label: "Quota du fournisseur", count: 5, ids: ["q1", "q2", "q3", "q4", "q5"] },
        { kind: "network", label: "Réseau", count: 3, ids: ["n1", "n2", "n3"] },
        { kind: "unknown", label: "Autre erreur", count: 6, ids: ["u1", "u2", "u3", "u4", "u5", "u6"] },
      ],
    });
    assert.equal(plan.kind, "confirm");
    if (plan.kind !== "confirm") return;
    assert.equal(plan.title, "Rejouer les échecs");
    assert.equal(
      plan.preview,
      "14 travaux en échec depuis 14 jours repartent en file : Quota du fournisseur 5, Réseau 3, Autre erreur 6. Chaque reprise s’inscrit au journal ; un compte sans accès n’est pas rejoué.",
    );
    assert.equal(plan.confirm, "Rejouer 14 travaux");
    assert.equal(plan.jobIds.length, 14);
  });

  it("un seul échec : au singulier", () => {
    const plan = p.replayPlan({ total: 1, rows: [{ kind: "network", label: "Réseau", count: 1, ids: ["n1"] }] });
    assert.equal(plan.kind === "confirm" && plan.confirm, "Rejouer 1 travail");
  });

  it("plus que le plafond d'un envoi (300) → l'aperçu dit les 300 plus récents, pas davantage", () => {
    const ids = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${i}`);
    const plan = p.replayPlan({
      total: 400,
      rows: [
        { kind: "quota", label: "Quota du fournisseur", count: 200, ids: ids("q", 200) },
        { kind: "network", label: "Réseau", count: 200, ids: ids("n", 200) },
      ],
    });
    assert.equal(plan.kind, "confirm");
    if (plan.kind !== "confirm") return;
    assert.equal(plan.jobIds.length, 300);
    assert.equal(plan.confirm, "Rejouer 300 travaux");
    assert.match(plan.preview, /^300 des 400 travaux \(les plus récents\) en échec depuis 14 jours repartent en file/);
    assert.equal(p.REPLAY_MAX, 300);
  });

  it("une cause de 450 échecs dont la base garde 200 → l'aperçu dit 200 des 450", () => {
    const ids = Array.from({ length: 200 }, (_, i) => `n${i}`);
    const plan = p.replayPlan({ total: 450, rows: [{ kind: "network", label: "Réseau", count: 450, ids }] });
    assert.equal(plan.kind === "confirm" && plan.confirm, "Rejouer 200 travaux");
    assert.match(plan.kind === "confirm" ? plan.preview : "", /^200 des 450 travaux \(les plus récents\)/);
  });

  it("aucun échec → refusé, rien à rejouer", () => {
    assert.deepEqual(p.replayPlan({ total: 0, rows: [] }), { kind: "refused", message: "Aucun travail en échec à rejouer." });
  });
});

describe("planAction › support : des liens, aucune confirmation (rien n'est envoyé)", () => {
  it("« Écrire à » ouvre un brouillon adressé au compte, dans le même onglet", () => {
    assert.deepEqual(p.planAction("write", LEA, { billing: true }), { kind: "link", href: "mailto:lea@example.org", newTab: false });
  });

  it("« Voir les messages de » cherche l'adresse dans Gmail, dans un nouvel onglet", () => {
    assert.deepEqual(p.planAction("messages", { ...LEA, email: "ben+kairo@gmail.com" }, { billing: false }), {
      kind: "link",
      href: "https://mail.google.com/mail/u/0/#search/%22ben%2Bkairo%40gmail.com%22",
      newTab: true,
    });
  });

  it("« écri » trouve « Écrire à … » (sans accent)", () => {
    assert.equal(p.rankActions("ecri", null)[0].key, "write");
  });

  it("un compte sans adresse, son propre compte, ou aucun compte choisi → refusé", () => {
    assert.deepEqual(p.planAction("write", { ...LEA, email: null }, { billing: true }), { kind: "refused", message: "Ce compte n’a pas d’adresse." });
    assert.equal(p.planAction("messages", OWNER, { billing: true }).kind, "refused");
    assert.deepEqual(p.planAction("write", null, { billing: true }), { kind: "refused", message: "Choisis d’abord un compte." });
  });
});
