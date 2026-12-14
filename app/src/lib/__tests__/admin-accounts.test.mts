/**
 * Administration › Comptes (le registre) : ligne d'un compte, vues enregistrées, tri, totaux, lecture de
 * l'adresse et chronologie d'une fiche. Valeurs attendues écrites à la main (1 € = 1,1206 $).
 */
import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

const accounts = await import("../admin/accounts");
const { registryRow } = accounts;

// Vendredi 11 décembre 2026, 09:14 UTC.
const NOW = new Date(Date.UTC(2026, 11, 11, 9, 14));
const DAY = 86400 * 1000;
const daysAgo = (n: number): string => new Date(NOW.getTime() - n * DAY).toISOString();
const nbsp = (s: string): string => s.replace(/[  ]/g, " ");

type Input = Parameters<typeof registryRow>[0];

/** Un compte payant au mois, actif hier, accueil fini, 4,48 $ d'IA ce mois-ci (4,00 €). */
function account(over: Partial<Input> = {}): Input {
  return {
    user_id: "11111111-1111-4111-8111-111111111111",
    email: "lena.collet@exemple.ch",
    is_owner: false,
    created_at: daysAgo(40),
    last_seen_at: daysAgo(1),
    last_sign_in_at: daysAgo(3),
    onboarded_at: daysAgo(39),
    source: null,
    medium: null,
    ref: null,
    status: "active",
    subscribed: true,
    cancel_at_period_end: false,
    current_period_end: daysAgo(-20),
    trial_end: null,
    blocked_at: null,
    ai_cost_month_usd: 4.48,
    jobs_failed_14d: 0,
    jobs_stuck: 0,
    money: { shareCents: 900, gifted: false, paymentFailed: false, interval: "month", giftEndsAt: null },
    ...over,
  };
}

describe("registryRow — une ligne du registre", () => {
  it("payant au mois : 9 € de revenu, 4 € d'IA, marge +5 €, aucun signal", () => {
    const r = registryRow(account(), NOW);
    assert.equal(r.state, "active");
    assert.equal(r.subscription.label, "Payant, au mois");
    assert.equal(r.subscription.tone, "ok");
    assert.equal(r.revenueCents, 900);
    assert.equal(r.costCents, 400);
    assert.equal(r.marginCents, 500);
    assert.deepEqual(r.signals, []);
    assert.equal(r.lastActivity, daysAgo(1));
  });

  it("annuel : « Payant, à l'année » et 6,58 € par mois", () => {
    const r = registryRow(account({ money: { shareCents: 658, gifted: false, paymentFailed: false, interval: "year", giftEndsAt: null } }), NOW);
    assert.equal(r.subscription.label, "Payant, à l’année");
    assert.equal(r.revenueCents, 658);
  });

  it("11,21 $ d'IA pour 9 € : marge −1 €, signal « En perte »", () => {
    const r = registryRow(account({ ai_cost_month_usd: 11.21 }), NOW);
    assert.equal(r.marginCents, -100);
    assert.deepEqual(
      r.signals.map((s) => [s.key, s.label]),
      [["loss", "En perte"]],
    );
  });

  it("offert qui consomme de l'IA : en perte, libellé avec la date de fin", () => {
    const r = registryRow(
      account({
        status: "trialing",
        ai_cost_month_usd: 1.12,
        money: { shareCents: 0, gifted: true, paymentFailed: false, interval: "month", giftEndsAt: "2027-01-09T10:00:00Z" },
      }),
      NOW,
    );
    assert.equal(r.state, "gifted");
    assert.equal(nbsp(r.subscription.label), "Offert jusqu’au 9 janv.");
    assert.equal(r.subscription.tone, "none");
    assert.equal(r.revenueCents, 0);
    assert.equal(r.marginCents, -100);
    assert.deepEqual(r.signals.map((s) => s.key), ["loss"]);
  });

  it("offert qui finit sous 7 jours : pastille orange", () => {
    const r = registryRow(
      account({ status: "trialing", money: { shareCents: 0, gifted: true, paymentFailed: false, interval: null, giftEndsAt: daysAgo(-4) } }),
      NOW,
    );
    assert.equal(r.subscription.tone, "warn");
  });

  it("remise de 100 % sur un abonnement actif : offert (le miroir le dit)", () => {
    const r = registryRow(account({ money: { shareCents: 0, gifted: true, paymentFailed: false, interval: "month", giftEndsAt: null } }), NOW);
    assert.equal(r.state, "gifted");
    assert.equal(r.subscription.label, "Offert");
  });

  it("paiement refusé : signal rouge en tête, avant le travail bloqué et la perte", () => {
    const r = registryRow(
      account({ status: "past_due", jobs_stuck: 1, jobs_failed_14d: 2, ai_cost_month_usd: 20, money: { shareCents: 900, gifted: false, paymentFailed: true, interval: "month", giftEndsAt: null } }),
      NOW,
    );
    assert.equal(r.state, "payment_failed");
    assert.equal(r.subscription.label, "Paiement refusé");
    assert.equal(r.subscription.tone, "fail");
    assert.deepEqual(
      r.signals.map((s) => [s.key, s.tone]),
      [
        ["payment", "fail"],
        ["stuck", "warn"],
        ["failed", "fail"],
        ["loss", "warn"],
      ],
    );
  });

  it("résiliation prévue : « S'arrête le … », orange", () => {
    const r = registryRow(account({ cancel_at_period_end: true, current_period_end: "2026-12-28T08:00:00Z" }), NOW);
    assert.equal(r.state, "cancel_scheduled");
    assert.equal(nbsp(r.subscription.label), "S’arrête le 28 déc.");
    assert.equal(r.subscription.tone, "warn");
  });

  it("sans abonnement : « Sans abonnement », revenu nul, pas de perte sans coût", () => {
    const r = registryRow(account({ status: "none", subscribed: false, ai_cost_month_usd: 0, money: null }), NOW);
    assert.equal(r.state, "none");
    assert.equal(r.subscription.label, "Sans abonnement");
    assert.equal(r.revenueCents, null);
    assert.equal(r.marginCents, null);
    assert.deepEqual(r.signals, []);
  });

  it("abonnement arrêté : « Arrêté »", () => {
    const r = registryRow(account({ status: "canceled", subscribed: false, money: { shareCents: 0, gifted: false, paymentFailed: false, interval: "month", giftEndsAt: null } }), NOW);
    assert.equal(r.subscription.label, "Arrêté");
    assert.equal(r.subscription.tone, "none");
  });

  it("propriétaire : ni revenu ni signal de perte, « Propriétaire »", () => {
    const r = registryRow(account({ is_owner: true, ai_cost_month_usd: 30, money: null }), NOW);
    assert.equal(r.subscription.label, "Propriétaire");
    assert.equal(r.revenueCents, null);
    assert.deepEqual(r.signals, []);
  });

  it("suspendu : signal rouge « Suspendu »", () => {
    const r = registryRow(account({ blocked_at: daysAgo(2) }), NOW);
    assert.deepEqual(r.signals.map((s) => s.label), ["Suspendu"]);
  });

  it("dernière activité : la plus récente des deux dates, `null` si jamais", () => {
    assert.equal(registryRow(account({ last_seen_at: daysAgo(9), last_sign_in_at: daysAgo(2) }), NOW).lastActivity, daysAgo(2));
    assert.equal(registryRow(account({ last_seen_at: null, last_sign_in_at: null }), NOW).lastActivity, null);
  });

  it("montants texte venus de PostgREST (numeric) : lus comme des nombres", () => {
    const r = registryRow(account({ ai_cost_month_usd: "4.48" as unknown as number, jobs_stuck: "1" as unknown as number }), NOW);
    assert.equal(r.costCents, 400);
    assert.deepEqual(r.signals.map((s) => s.key), ["stuck"]);
  });
});

/** Un petit registre : 6 comptes + le propriétaire, chacun dans un cas. */
function registry() {
  const { registryRow: row } = accounts;
  const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
  return [
    row(account({ user_id: id(1), email: "a@x.ch" }), NOW), // payant, actif hier
    row(account({ user_id: id(2), email: "b@x.ch", status: "past_due", money: { shareCents: 900, gifted: false, paymentFailed: true, interval: "month", giftEndsAt: null } }), NOW),
    row(account({ user_id: id(3), email: "c@x.ch", status: "trialing", ai_cost_month_usd: 0, money: { shareCents: 0, gifted: true, paymentFailed: false, interval: null, giftEndsAt: daysAgo(-30) } }), NOW),
    row(account({ user_id: id(4), email: "d@x.ch", onboarded_at: null, status: "none", subscribed: false, ai_cost_month_usd: 0, last_seen_at: null, last_sign_in_at: daysAgo(30), money: null }), NOW),
    // payant mais muet depuis 20 jours, et qui coûte plus qu'il ne paie
    row(account({ user_id: id(5), email: "e@x.ch", last_seen_at: daysAgo(20), last_sign_in_at: daysAgo(25), ai_cost_month_usd: 11.21 }), NOW),
    // arrêté et muet depuis 60 jours : pas « inactif » (rien en cours)
    row(account({ user_id: id(6), email: "f@x.ch", status: "canceled", subscribed: false, ai_cost_month_usd: 0, last_seen_at: daysAgo(60), last_sign_in_at: null, money: { shareCents: 0, gifted: false, paymentFailed: false, interval: "month", giftEndsAt: null } }), NOW),
    row(account({ user_id: id(7), email: "ben@x.ch", is_owner: true, onboarded_at: null, money: null }), NOW),
  ];
}
const emails = (rows: { email: string | null }[]) => rows.map((r) => r.email);

describe("vues enregistrées", () => {
  const rows = registry();
  const { filterView } = accounts;
  it("Tous : tout le monde, propriétaire compris", () => assert.equal(filterView(rows, "tous", NOW).length, 7));
  it("Payants : part mensuelle > 0, paiement refusé compris", () => assert.deepEqual(emails(filterView(rows, "payants", NOW)), ["a@x.ch", "b@x.ch", "e@x.ch"]));
  it("Offerts", () => assert.deepEqual(emails(filterView(rows, "offerts", NOW)), ["c@x.ch"]));
  it("Paiement refusé", () => assert.deepEqual(emails(filterView(rows, "refuse", NOW)), ["b@x.ch"]));
  it("Sans accueil : jamais le propriétaire", () => assert.deepEqual(emails(filterView(rows, "sans-accueil", NOW)), ["d@x.ch"]));
  it("Inactifs 14 j : abonnement en cours, rien depuis 14 jours", () => assert.deepEqual(emails(filterView(rows, "inactifs", NOW)), ["e@x.ch"]));
  it("En perte", () => assert.deepEqual(emails(filterView(rows, "en-perte", NOW)), ["e@x.ch"]));
  it("zéro compte : chaque vue est vide", () => {
    for (const v of accounts.ACCOUNT_VIEWS) assert.deepEqual(filterView([], v.key, NOW), []);
  });
  it("compteurs des puces : un par vue", () => {
    assert.deepEqual(accounts.viewCounts(rows, NOW), { tous: 7, payants: 3, offerts: 1, refuse: 1, "sans-accueil": 1, inactifs: 1, "en-perte": 1 });
  });
  it("sans le revenu par compte (lecture ratée ou base sans la 246), « En perte » ne se compte pas : ni 0 ni un nombre", () => {
    const bare = [accounts.registryRow(account({ money: null }), NOW), accounts.registryRow(account({ user_id: "22222222-2222-4222-8222-222222222222", money: null }), NOW)];
    for (const money of ["failed", "missing"] as const) {
      const counts = accounts.viewCounts(bare, NOW, money);
      assert.equal(counts["en-perte"], null);
      assert.equal(counts.tous, 2);
      assert.equal(counts.payants, 2);
    }
    assert.equal(accounts.viewCounts(bare, NOW, "read")["en-perte"], 0);
  });
  it("sans l'argent de la base (246 absente) : Payants retombe sur l'état", () => {
    const bare = accounts.registryRow(account({ money: null }), NOW);
    assert.deepEqual(filterView([bare], "payants", NOW).length, 1);
  });
});

describe("liste sans ligne : vide, ou pas lue", () => {
  const { registryEmpty } = accounts;
  it("des lignes à montrer : rien à dire", () => {
    assert.equal(registryEmpty({ total: 7, shown: 3, query: "", view: "payants", money: "read" }), null);
  });
  it("aucun compte en base : le dit, et dit d'où viendra le premier", () => {
    assert.deepEqual(registryEmpty({ total: 0, shown: 0, query: "", view: "tous", money: "read" }), {
      kind: "empty",
      text: "Aucun compte pour l’instant : chaque inscription s’ajoute ici.",
    });
  });
  it("une vue sans compte", () => {
    assert.deepEqual(registryEmpty({ total: 7, shown: 0, query: "", view: "offerts", money: "read" }), { kind: "empty", text: "Aucun compte dans cette vue." });
  });
  it("une recherche sans résultat cite ce qui a été cherché", () => {
    assert.deepEqual(registryEmpty({ total: 7, shown: 0, query: "  zed ", view: "tous", money: "read" }), {
      kind: "empty",
      text: "Aucune adresse ne contient « zed » dans cette vue.",
    });
  });
  it("« En perte » sans le revenu par compte : pas lu, jamais « aucun compte »", () => {
    assert.deepEqual(registryEmpty({ total: 7, shown: 0, query: "", view: "en-perte", money: "failed" }), {
      kind: "failed",
      text: "Sans le revenu par compte, la marge de chaque compte est inconnue.",
    });
    assert.deepEqual(registryEmpty({ total: 7, shown: 0, query: "", view: "en-perte", money: "missing" }), {
      kind: "missing",
      text: "Sans le revenu par compte, la marge de chaque compte est inconnue.",
    });
  });
  it("« En perte » avec le revenu lu et personne en perte : un vrai vide", () => {
    assert.deepEqual(registryEmpty({ total: 7, shown: 0, query: "", view: "en-perte", money: "read" }), { kind: "empty", text: "Aucun compte dans cette vue." });
  });
  it("les autres vues ne dépendent pas du revenu", () => {
    assert.equal(registryEmpty({ total: 7, shown: 2, query: "", view: "offerts", money: "failed" }), null);
  });
});

describe("totaux", () => {
  it("42 comptes · 17 payants… : propriétaire exclu des chiffres, mais dit", () => {
    assert.deepEqual(accounts.registryTotals(registry()), { accounts: 6, owner: true, paying: 3, gifted: 1, paymentFailed: 1 });
  });
  it("aucun compte", () => assert.deepEqual(accounts.registryTotals([]), { accounts: 0, owner: false, paying: 0, gifted: 0, paymentFailed: 0 }));
  it("la phrase des totaux", () => {
    assert.deepEqual(accounts.totalsParts({ accounts: 42, owner: false, paying: 17, gifted: 1, paymentFailed: 1 }), [
      { text: "42 comptes" },
      { text: "17 payants" },
      { text: "1 offert" },
      { text: "1 paiement refusé", tone: "fail" },
    ]);
    assert.deepEqual(accounts.totalsParts({ accounts: 1, owner: false, paying: 0, gifted: 0, paymentFailed: 0 }), [{ text: "1 compte" }, { text: "aucun payant" }]);
  });
  // La puce « Tous » compte le propriétaire, les totaux non : la phrase dit l'écart (9 et le tien = Tous 10).
  it("le compte du propriétaire est nommé à part : la phrase et la puce « Tous » disent le même nombre", () => {
    assert.equal(accounts.totalsParts({ accounts: 9, owner: true, paying: 3, gifted: 0, paymentFailed: 0 })[0].text, "9 comptes et le tien");
    assert.equal(accounts.totalsParts({ accounts: 1, owner: true, paying: 0, gifted: 0, paymentFailed: 0 })[0].text, "1 compte et le tien");
    assert.equal(accounts.totalsParts({ accounts: 0, owner: true, paying: 0, gifted: 0, paymentFailed: 0 })[0].text, "aucun compte hors le tien");
  });
  it("le registre de test : 6 et le tien, la puce « Tous » en compte 7", () => {
    const rows = registry();
    const t = accounts.registryTotals(rows);
    assert.equal(accounts.viewCounts(rows, NOW).tous, t.accounts + 1);
  });
});

describe("tri", () => {
  const rows = registry();
  const { sortRows } = accounts;
  it("par défaut : activité la plus récente d'abord, « jamais » en dernier", () => {
    const out = emails(sortRows(rows, { key: "activite", dir: "desc" }));
    assert.equal(out[out.length - 1], "f@x.ch");
    assert.deepEqual(out.slice(0, 1), ["a@x.ch"]);
  });
  it("activité croissante : le plus ancien d'abord", () => {
    assert.equal(emails(sortRows(rows, { key: "activite", dir: "asc" }))[0], "f@x.ch");
  });
  it("adresse : ordre alphabétique", () => {
    assert.deepEqual(emails(sortRows(rows, { key: "adresse", dir: "asc" })), ["a@x.ch", "b@x.ch", "ben@x.ch", "c@x.ch", "d@x.ch", "e@x.ch", "f@x.ch"]);
  });
  it("IA du mois décroissante", () => {
    assert.deepEqual(emails(sortRows(rows, { key: "ia", dir: "desc" })).slice(0, 2), ["e@x.ch", "a@x.ch"]);
  });
  it("revenu décroissant : les inconnus (—) en dernier", () => {
    const out = emails(sortRows(rows, { key: "revenu", dir: "desc" }));
    assert.deepEqual(out.slice(-2).sort(), ["ben@x.ch", "d@x.ch"]);
    assert.equal(out[0], "a@x.ch");
  });
  it("signal : le plus grave d'abord, les comptes sans signal à la fin", () => {
    const out = emails(sortRows(rows, { key: "signal", dir: "desc" }));
    assert.deepEqual(out.slice(0, 2), ["b@x.ch", "e@x.ch"]);
  });
  it("abonnement : paiement refusé, résiliation, payants, offerts, arrêtés, aucun, propriétaire", () => {
    const out = emails(sortRows(rows, { key: "abonnement", dir: "desc" }));
    assert.deepEqual(out, ["b@x.ch", "a@x.ch", "e@x.ch", "c@x.ch", "f@x.ch", "d@x.ch", "ben@x.ch"]);
  });
  it("ne modifie pas la liste reçue", () => {
    const before = emails(rows);
    sortRows(rows, { key: "adresse", dir: "desc" });
    assert.deepEqual(emails(rows), before);
  });
});

describe("adresse (?vue= ?tri= ?sens= ?compte=)", () => {
  const { readRegistryParams, registryHref } = accounts;
  it("vide : Tous, activité décroissante, aucune fiche", () => {
    assert.deepEqual(readRegistryParams({}), { view: "tous", sort: { key: "activite", dir: "desc" }, account: null });
  });
  it("valeurs connues lues, sens par défaut de la colonne", () => {
    assert.deepEqual(readRegistryParams({ vue: "en-perte", tri: "adresse", compte: "11111111-1111-4111-8111-111111111111" }), {
      view: "en-perte",
      sort: { key: "adresse", dir: "asc" },
      account: "11111111-1111-4111-8111-111111111111",
    });
  });
  it("valeurs inconnues ou piégées : ignorées", () => {
    assert.deepEqual(readRegistryParams({ vue: "x", tri: "drop", sens: "up", compte: "../../etc" }), { view: "tous", sort: { key: "activite", dir: "desc" }, account: null });
    assert.deepEqual(readRegistryParams({ vue: ["payants", "offerts"] }).view, "payants");
  });
  it("l'adresse n'écrit que ce qui diffère du défaut", () => {
    assert.equal(registryHref({ view: "tous", sort: { key: "activite", dir: "desc" }, account: null }), "/admin/comptes");
    assert.equal(
      registryHref({ view: "payants", sort: { key: "ia", dir: "asc" }, account: "11111111-1111-4111-8111-111111111111" }),
      "/admin/comptes?vue=payants&tri=ia&sens=asc&compte=11111111-1111-4111-8111-111111111111",
    );
    assert.equal(registryHref({ view: "tous", sort: { key: "adresse", dir: "asc" }, account: null }), "/admin/comptes?tri=adresse");
  });
  it("aller-retour : lire ce qu'on a écrit redonne le même état", () => {
    const state = { view: "inactifs" as const, sort: { key: "revenu" as const, dir: "asc" as const }, account: null };
    const qs = new URLSearchParams(registryHref(state).split("?")[1]);
    assert.deepEqual(readRegistryParams(Object.fromEntries(qs)), state);
  });
  it("la fiche d'un compte s'ouvre sur le registre par défaut", () => {
    assert.equal(accounts.accountHref("11111111-1111-4111-8111-111111111111"), "/admin/comptes?compte=11111111-1111-4111-8111-111111111111");
  });
});

describe("chronologie d'une fiche", () => {
  const { accountTimeline } = accounts;
  type TInput = Parameters<typeof accountTimeline>[0];
  const base = (over: Partial<TInput> = {}): TInput => ({
    account: {
      created_at: "2026-07-24T08:00:00Z",
      onboarded_at: "2026-07-24T08:20:00Z",
      last_seen_at: "2026-12-11T07:00:00Z",
      last_sign_in_at: "2026-12-01T07:00:00Z",
      source: null,
      medium: null,
      ref: "léa",
    },
    subscription: null,
    mrrEvents: [],
    jobs: [],
    audit: [],
    ...over,
  });
  const titles = (t: ReturnType<typeof accountTimeline>) => t.map((e) => e.title);

  it("compte sans abonnement ni travail : visite, accueil, inscription (du plus récent au plus ancien)", () => {
    const t = accountTimeline(base());
    assert.deepEqual(titles(t), ["Dernière visite", "Accueil fini", "Inscription"]);
    assert.equal(t[2].detail, "venu par lien léa");
  });

  it("accueil jamais fini, jamais revenu : seulement l'inscription", () => {
    const t = accountTimeline(base({ account: { ...base().account, onboarded_at: null, last_seen_at: null, last_sign_in_at: null, ref: null } }));
    assert.deepEqual(titles(t), ["Inscription"]);
    assert.equal(t[0].detail, null);
  });

  it("fusion triée : abonnement, travaux, actions du propriétaire, visite", () => {
    const t = accountTimeline(
      base({
        subscription: { status: "active", interval: "year", amount_cents: 7900, gift: false, started_at: "2026-07-25T09:00:00Z", ended_at: null },
        mrrEvents: [{ at: "2026-07-25T09:00:00Z", movement: "new", mrr_before: 0, mrr_after: 658 }],
        jobs: [
          { kind: "rescore", status: "failed", attempts: 3, created_at: "2026-12-10T20:00:00Z", started_at: "2026-12-10T20:01:00Z", finished_at: "2026-12-10T20:05:00Z", stuck: false },
          { kind: "rescore", status: "done", attempts: 1, created_at: "2026-12-09T06:00:00Z", started_at: null, finished_at: "2026-12-09T06:02:00Z", stuck: false },
          { kind: "cv_sheet", status: "done", attempts: 1, created_at: "2026-12-09T10:00:00Z", started_at: null, finished_at: "2026-12-09T10:03:00Z", stuck: false },
          { kind: "deadlines", status: "running", attempts: 1, created_at: "2026-12-11T06:00:00Z", started_at: "2026-12-11T06:00:00Z", finished_at: null, stuck: true },
        ],
        audit: [{ at: "2026-11-02T10:00:00Z", action: "gift_months", detail: { months: 2, mode: "extend" } }],
      }));
    assert.deepEqual(titles(t), [
      "Dernière visite",
      "Bloqué : dates limites",
      "En échec : notation des offres",
      "2 travaux d’IA",
      "2 mois offerts (échéance repoussée)",
      "Abonnement payant ouvert",
      "Accueil fini",
      "Inscription",
    ]);
    const byTitle = new Map(t.map((e) => [e.title, e]));
    assert.equal(byTitle.get("En échec : notation des offres")?.tone, "fail");
    assert.equal(byTitle.get("En échec : notation des offres")?.detail, "3 essais");
    assert.equal(byTitle.get("Bloqué : dates limites")?.tone, "warn");
    assert.equal(byTitle.get("2 travaux d’IA")?.detail, "Notation des offres, Fiche du CV");
    assert.equal(nbsp(byTitle.get("Abonnement payant ouvert")?.detail ?? ""), "6,58 € par mois");
    // Les dates sont gardées : la plus récente du groupe.
    assert.equal(byTitle.get("2 travaux d’IA")?.at, "2026-12-09T10:03:00Z");
  });

  it("mouvements du MRR : hausse, baisse, départ, retour", () => {
    const t = accountTimeline(
      base({
        mrrEvents: [
          { at: "2026-08-01T00:00:00Z", movement: "new", mrr_before: 0, mrr_after: 450 },
          { at: "2026-09-01T00:00:00Z", movement: "expansion", mrr_before: 450, mrr_after: 900 },
          { at: "2026-10-01T00:00:00Z", movement: "contraction", mrr_before: 900, mrr_after: 658 },
          { at: "2026-11-01T00:00:00Z", movement: "churn", mrr_before: 658, mrr_after: 0 },
          { at: "2026-12-01T00:00:00Z", movement: "reactivation", mrr_before: 0, mrr_after: 900 },
        ],
        account: { ...base().account, last_seen_at: null, last_sign_in_at: null },
      }));
    assert.deepEqual(
      t.slice(0, 5).map((e) => [e.title, nbsp(e.detail ?? ""), e.tone]),
      [
        ["Abonnement repris", "9,00 € par mois", "none"],
        ["Abonnement arrêté", "−6,58 € par mois", "warn"],
        ["Abonnement en baisse", "9,00 € → 6,58 € par mois", "none"],
        ["Abonnement en hausse", "4,50 € → 9,00 € par mois", "none"],
        ["Abonnement payant ouvert", "4,50 € par mois", "none"],
      ],
    );
  });

  it("mois offerts à un compte sans abonnement : une entrée, sans mouvement du MRR", () => {
    const t = accountTimeline(
      base({ subscription: { status: "trialing", interval: "month", amount_cents: 900, gift: true, started_at: "2026-12-01T12:00:00Z", ended_at: null } }));
    assert.ok(titles(t).includes("Mois offerts ouverts"));
  });

  it("base sans les mouvements (246 absente) : l'ouverture et la fin de l'abonnement viennent de sa ligne", () => {
    const t = accountTimeline(
      base({
        subscription: { status: "canceled", interval: "month", amount_cents: 900, gift: false, started_at: "2026-08-01T00:00:00Z", ended_at: "2026-11-15T00:00:00Z" },
        mrrEvents: null,
      }));
    const subs = t.filter((e) => e.title.startsWith("Abonnement"));
    assert.deepEqual(
      subs.map((e) => [e.title, nbsp(e.detail ?? "")]),
      [
        ["Abonnement terminé", ""],
        ["Abonnement ouvert", "9,00 € par mois"],
      ],
    );
  });

  it("annuel sans mouvements : « 79,00 € par an »", () => {
    const t = accountTimeline(
      base({ subscription: { status: "active", interval: "year", amount_cents: 7900, gift: false, started_at: "2026-08-01T00:00:00Z", ended_at: null }, mrrEvents: [] }));
    assert.equal(nbsp(t.find((e) => e.title === "Abonnement ouvert")?.detail ?? ""), "79,00 € par an");
  });

  it("dates illisibles : ignorées, jamais d'exception", () => {
    const t = accountTimeline(base({ audit: [{ at: "pas une date", action: "block", detail: {} }] }));
    assert.ok(!titles(t).includes("Accès suspendu"));
  });
});

describe("coût par travail et journal", () => {
  it("coût du mois par travail, en euros, du plus cher au moins cher ; les inconnus regroupés", () => {
    const out = accounts.costByJob([
      { kind: "cv_sheet", usd: 1.12, calls: 3 },
      { kind: "rescore", usd: 5.87, calls: 40 },
      { kind: "mystere", usd: 0.5, calls: 1 },
      { kind: "autre", usd: 0.62, calls: 2 },
    ]);
    assert.deepEqual(out, [
      { label: "Notation des offres", calls: 40, cents: 524 },
      { label: "Autre travail", calls: 3, cents: 100 },
      { label: "Fiche du CV", calls: 3, cents: 100 },
    ]);
  });

  it("cible d'une ligne du journal : la fiche, ou « compte supprimé »", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    assert.deepEqual(accounts.journalTarget({ target_user: id, email: "a@x.ch" }), { href: `/admin/comptes?compte=${id}`, label: "a@x.ch" });
    assert.deepEqual(accounts.journalTarget({ target_user: id, email: null }), { href: null, label: "compte supprimé" });
    assert.equal(accounts.journalTarget({ target_user: null, email: null }), null);
  });
});

describe("fiche d'un compte (deux appels : admin_account + admin_account_timeline)", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  function card(over: Record<string, unknown> = {}) {
    return {
      account: {
        user_id: id,
        email: "lena.collet@exemple.ch",
        is_owner: false,
        created_at: daysAgo(40),
        last_seen_at: daysAgo(1),
        last_sign_in_at: null,
        onboarded_at: daysAgo(39),
        source: "linkedin",
        medium: "social",
        ref: null,
        status: "active",
        scored_offers: "212",
        applications: 7,
        mcp_calls_30d: "31",
        ai_cost_total_usd: "11.206",
        stripe_customer_id: "cus_123",
        ...over,
      },
      block_reason: null,
      jobs: [],
      cost_by_kind_month: [{ kind: "rescore", usd: "1.1206", calls: "9" }],
      audit: [],
    };
  }

  it("compte supprimé (la base ne rend rien) : pas de fiche", () => {
    assert.equal(accounts.accountPanel(null, { kind: "missing" }, NOW), null);
  });

  it("faits lus défensivement (nombres en chaîne), coût total en euros, échéance repoussée si abonnement en cours", () => {
    const p = accounts.accountPanel(card(), { kind: "read", value: { subscription: null, mrr_events: [] } }, NOW);
    assert.ok(p);
    assert.equal(p.id, id);
    assert.equal(p.scoredOffers, 212);
    assert.equal(p.claudeCalls30d, 31);
    assert.equal(p.costTotalCents, 1000);
    assert.deepEqual(p.costByJob, [{ label: "Notation des offres", calls: 9, cents: 100 }]);
    assert.equal(p.giftExtends, true);
    assert.equal(p.hasStripeCustomer, true);
    assert.equal(p.source, "linkedin · social");
    assert.equal(p.loadedAt, NOW.toISOString());
  });

  it("sans abonnement et base sans la 246 : abonnement offert à part, chronologie sans mouvements", () => {
    const p = accounts.accountPanel(card({ status: "none", stripe_customer_id: null }), { kind: "missing" }, NOW);
    assert.ok(p);
    assert.equal(p.giftExtends, false);
    assert.equal(p.hasStripeCustomer, false);
    assert.equal(p.timelineMoves, "missing");
    assert.deepEqual(
      p.timeline.map((e) => e.title),
      ["Dernière visite", "Accueil fini", "Inscription"],
    );
  });

  it("mouvements d'abonnement illisibles : la fiche tient, la chronologie garde ses autres lignes et le dit", () => {
    const p = accounts.accountPanel(card({ status: "none", stripe_customer_id: null }), { kind: "failed" }, NOW);
    assert.ok(p);
    assert.equal(p.timelineMoves, "failed");
    assert.deepEqual(
      p.timeline.map((e) => e.title),
      ["Dernière visite", "Accueil fini", "Inscription"],
    );
  });

  it("mouvements lus : rien à signaler", () => {
    const p = accounts.accountPanel(card(), { kind: "read", value: { subscription: null, mrr_events: [] } }, NOW);
    assert.equal(p?.timelineMoves, "read");
  });
});
