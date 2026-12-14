/**
 * Administration (/admin) : état de l'abonnement, part mensuelle, MRR, churn, marge, mois offerts.
 */
import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

const core = await import("../admin/admin-core");
const {
  addMonths,
  auditLabel,
  churnOfMonth,
  giftMode,
  giftMonths,
  jobLabel,
  marginCents,
  monthStartSeconds,
  monthlyShareCents,
  mrrCents,
  spendCapUsd,
  subscriptionState,
  usdToEurCents,
} = core;

type Sub = Parameters<typeof monthlyShareCents>[0];
const NOW = Math.floor(Date.UTC(2026, 11, 6, 12) / 1000);
const DEC_1 = Math.floor(Date.UTC(2026, 11, 1) / 1000);
const NOV_1 = Math.floor(Date.UTC(2026, 10, 1) / 1000);

function sub(over: Partial<Sub> = {}): Sub {
  return {
    id: "sub_1",
    customerId: "cus_1",
    userId: "u1",
    status: "active",
    startedAt: NOV_1,
    endedAt: null,
    items: [{ unitAmountCents: 900, quantity: 1, interval: "month", intervalCount: 1 }],
    percentOff: null,
    amountOffCents: null,
    discountEnd: null,
    adminGift: false,
    ...over,
  };
}
const yearly = { unitAmountCents: 7900, quantity: 1, interval: "year" as const, intervalCount: 1 };

describe("état de l'abonnement", () => {
  it("dit les six états de CONTEXT.md", () => {
    assert.equal(subscriptionState({ status: "active", cancelAtPeriodEnd: false }), "active");
    assert.equal(subscriptionState({ status: "active", cancelAtPeriodEnd: true }), "cancel_scheduled");
    assert.equal(subscriptionState({ status: "active", cancelAtPeriodEnd: false, fullyDiscounted: true }), "gifted");
    assert.equal(subscriptionState({ status: "trialing", cancelAtPeriodEnd: false }), "gifted");
    assert.equal(subscriptionState({ status: "past_due", cancelAtPeriodEnd: false }), "payment_failed");
    assert.equal(subscriptionState({ status: "unpaid", cancelAtPeriodEnd: false }), "payment_failed");
    assert.equal(subscriptionState({ status: "canceled", cancelAtPeriodEnd: false }), "canceled");
    assert.equal(subscriptionState({ status: "incomplete_expired", cancelAtPeriodEnd: false }), "canceled");
    assert.equal(subscriptionState({ status: "none", cancelAtPeriodEnd: false }), "none");
  });
});

describe("part mensuelle et MRR", () => {
  it("9 € par mois comptent 9 €, 79 € par an comptent 6,58 €", () => {
    assert.equal(monthlyShareCents(sub(), NOW), 900);
    assert.equal(monthlyShareCents(sub({ items: [yearly] }), NOW), 658);
  });

  it("remise en cours déduite, remise finie ignorée", () => {
    assert.equal(monthlyShareCents(sub({ percentOff: 50 }), NOW), 450);
    assert.equal(monthlyShareCents(sub({ percentOff: 100 }), NOW), 0);
    assert.equal(monthlyShareCents(sub({ percentOff: 100, discountEnd: NOW - 60 }), NOW), 900);
    assert.equal(monthlyShareCents(sub({ items: [yearly], amountOffCents: 1200 }), NOW), 558);
  });

  it("essai, mois offerts sans carte, résilié ou incomplet : zéro", () => {
    assert.equal(monthlyShareCents(sub({ status: "trialing" }), NOW), 0);
    assert.equal(monthlyShareCents(sub({ adminGift: true }), NOW), 0);
    assert.equal(monthlyShareCents(sub({ status: "canceled", endedAt: NOW - 10 }), NOW), 0);
    assert.equal(monthlyShareCents(sub({ status: "incomplete" }), NOW), 0);
  });

  it("le MRR est la somme des parts mensuelles", () => {
    assert.equal(mrrCents([sub(), sub({ id: "s2", items: [yearly] }), sub({ id: "s3", status: "canceled" })], NOW), 1558);
  });
});

describe("churn du mois", () => {
  it("terminés depuis le 1er parmi ceux en cours le 1er", () => {
    const subs = [
      sub({ id: "a" }),
      sub({ id: "b", status: "canceled", endedAt: DEC_1 + 3600 }),
      sub({ id: "c", startedAt: DEC_1 + 7200 }), // arrivé ce mois-ci : hors base
      sub({ id: "d", status: "canceled", endedAt: NOV_1 + 3600 }), // fini avant le 1er : hors base
      sub({ id: "e", adminGift: true, status: "canceled", endedAt: DEC_1 + 60 }), // offert, jamais payé
      sub({ id: "f", status: "incomplete_expired", endedAt: DEC_1 + 60 }),
    ];
    const churn = churnOfMonth(subs, monthStartSeconds(new Date(NOW * 1000)));
    assert.deepEqual(churn, { ended: 1, atStart: 2, rate: 0.5 });
  });

  it("aucun abonnement le 1er : pas de taux", () => {
    assert.equal(churnOfMonth([], DEC_1).rate, null);
  });
});

describe("coût, revenu, marge", () => {
  it("convertit au taux de PRICING-COSTS.md (1 € = 1,1206 $)", () => {
    assert.equal(usdToEurCents(1.1206), 100);
    assert.equal(marginCents(900, 2.2412), 700);
    assert.equal(marginCents(0, 1.1206), -100);
  });

  it("plafond du worker : 50 $ par défaut, jamais nul", () => {
    assert.equal(spendCapUsd(undefined), 50);
    assert.equal(spendCapUsd("abc"), 50);
    assert.equal(spendCapUsd("0"), 50);
    assert.equal(spendCapUsd("80"), 80);
  });
});

describe("mois offerts", () => {
  it("n'accepte que les durées proposées", () => {
    assert.equal(giftMonths(3), 3);
    assert.equal(giftMonths("12"), 12);
    assert.equal(giftMonths(4), null);
    assert.equal(giftMonths(-1), null);
    assert.equal(giftMonths("1; drop"), null);
  });

  it("échéance repoussée sur tout abonnement en cours, abonnement offert sinon", () => {
    assert.equal(giftMode(sub()), "extend");
    assert.equal(giftMode(sub({ status: "past_due" })), "extend");
    assert.equal(giftMode(sub({ items: [yearly] })), "extend");
    assert.equal(giftMode(sub({ status: "active", endedAt: 1 })), "trial");
    assert.equal(giftMode(sub({ status: "trialing" })), "extend");
    assert.equal(giftMode(sub({ status: "canceled" })), "trial");
    assert.equal(giftMode(null), "trial");
  });

  it("ajoute des mois calendaires sans déborder (31 janvier + 1 mois = 28 février)", () => {
    const jan31 = Math.floor(Date.UTC(2027, 0, 31, 10) / 1000);
    assert.equal(new Date(addMonths(jan31, 1) * 1000).toISOString(), "2027-02-28T10:00:00.000Z");
    assert.equal(new Date(addMonths(jan31, 12) * 1000).toISOString(), "2028-01-31T10:00:00.000Z");
  });
});

describe("libellés", () => {
  it("un travail inconnu reste lisible, sans identifiant", () => {
    assert.equal(jobLabel("requirements"), "Lecture de l’annonce");
    assert.equal(jobLabel("quelque_chose"), "Autre travail");
  });

  it("le journal dit l'action en mots", () => {
    assert.equal(auditLabel("gift_months", { months: 3, mode: "extend" }), "3 mois offerts (échéance repoussée)");
    assert.equal(auditLabel("gift_months", { months: 1, mode: "trial" }), "1 mois offert (abonnement offert)");
    assert.equal(auditLabel("job_replay", { kind: "rescore" }), "Travail rejoué : Notation des offres");
    assert.equal(auditLabel("block", {}), "Accès suspendu");
    assert.equal(auditLabel("switch_set", { name: "ai_scoring", enabled: false }), "Interrupteur coupé : Notation par l’IA");
    assert.equal(auditLabel("switch_set", { name: "scan", enabled: true }), "Interrupteur rallumé : Recherche d’offres");
  });
});

// ---------------------------------------------------------------------------------------------
// Admin v2 : la ligne `subscription` enrichie par le webhook (migration 245), même règle que le SQL.
// Valeurs attendues écrites à la main (docs/plans/admin-v2-recherche.md § Cas de test).
// ---------------------------------------------------------------------------------------------
type Row = Parameters<typeof core.factsFromRow>[0];
const DEC_11 = Math.floor(Date.UTC(2026, 11, 11, 9) / 1000);
const DAY = 86400;

function row(over: Partial<Row> = {}): Row {
  return {
    status: "active",
    amountCents: 900,
    interval: "month",
    percentOff: null,
    amountOffCents: null,
    discountEnd: null,
    gift: false,
    startedAt: NOV_1,
    endedAt: null,
    ...over,
  };
}

describe("admin v2 : MRR depuis la ligne d'abonnement", () => {
  const set = [
    row(),
    row({ amountCents: 7900, interval: "year" }),
    row({ status: "trialing", gift: true }),
    row({ percentOff: 50, discountEnd: DEC_11 + DAY }),
  ];
  it("mensuel 9 € + annuel 79 € + offert + mensuel à 50 % jusqu'à demain = 2 008 centimes", () => {
    assert.equal(mrrCents(set.map(core.factsFromRow), DEC_11), 2008);
  });
  it("le même jeu après la fin de la remise = 2 458 centimes", () => {
    assert.equal(mrrCents(set.map(core.factsFromRow), DEC_11 + 2 * DAY), 2458);
  });
  it("une ligne sans montant (avant le rattrapage) compte zéro", () => {
    assert.equal(mrrCents([row({ amountCents: null, interval: null })].map(core.factsFromRow), DEC_11), 0);
  });
});

describe("admin v2 : départs du mois depuis les lignes", () => {
  it("4 payants le 1er, 1 résilié le 10, 1 nouveau le 12 → 25 % ; un offert résilié ne compte pas", () => {
    const DEC_10 = DEC_1 + 9 * DAY;
    const DEC_12 = DEC_1 + 11 * DAY;
    const rows = [
      row(),
      row(),
      row({ amountCents: 7900, interval: "year" }),
      row({ status: "canceled", endedAt: DEC_10 }),
      row({ startedAt: DEC_12 }),
      row({ status: "canceled", gift: true, endedAt: DEC_10 }),
    ];
    const churn = churnOfMonth(rows.map(core.factsFromRow), DEC_1);
    assert.deepEqual(churn, { ended: 1, atStart: 4, rate: 0.25 });
  });
});

describe("admin v2 : depuis hier", () => {
  it("J-1 deux mensuels (1 800), J + un annuel souscrit dans la journée (2 458) → « +1 abonné, +6,58 € de MRR »", () => {
    const delta = core.sinceYesterday({ paying: 2, mrrCents: 1800 }, { paying: 3, mrrCents: 2458 });
    assert.deepEqual(delta, { paying: 1, mrrCents: 658 });
    assert.equal(core.deltaLabel(delta).replace(/\s/g, " "), "+1 abonné, +6,58 € de MRR");
  });
  it("une baisse se dit avec le signe moins, sans instantané d'hier rien n'est dit", () => {
    assert.equal(core.deltaLabel({ paying: -2, mrrCents: -1800 }).replace(/\s/g, " "), "−2 abonnés, −18,00 € de MRR");
    assert.equal(core.deltaLabel(core.sinceYesterday(null, { paying: 3, mrrCents: 2458 })), "");
  });
});

describe("admin v2 : projection de la dépense d'IA", () => {
  const cap = 50;
  it("11 décembre, 18 $ dépensés, 1,40 $/jour sur 7 jours → 46 $, sous le plafond", () => {
    const p = core.spendProjection({ spentUsd: 18, last7DaysUsd: 1.4 * 7, now: new Date(Date.UTC(2026, 11, 11, 9)) }, cap);
    assert.equal(p.daysLeft, 20);
    assert.ok(Math.abs(p.projectedUsd - 46) < 1e-9);
    assert.equal(p.alert, false);
  });
  it("à 1,80 $/jour → 54 $, alerte", () => {
    const p = core.spendProjection({ spentUsd: 18, last7DaysUsd: 1.8 * 7, now: new Date(Date.UTC(2026, 11, 11, 9)) }, cap);
    assert.ok(Math.abs(p.projectedUsd - 54) < 1e-9);
    assert.equal(p.alert, true);
  });
});

describe("admin v2 : coût de l'IA face au revenu d'un compte", () => {
  it("4,48 $ de coût pour 9 € de revenu → 0,44 ; marge +5,00 €, pas en perte", () => {
    assert.equal(Math.round(core.costRevenueRatio(4.48, 900)! * 100) / 100, 0.44);
    assert.equal(marginCents(900, 4.48), 500);
  });
  it("11,21 $ → 10,00 € de coût, marge −1,00 €, en perte ; sans revenu pas de ratio", () => {
    assert.ok(core.costRevenueRatio(11.21, 900)! > 1);
    assert.equal(marginCents(900, 11.21), -100);
    assert.equal(core.costRevenueRatio(1, 0), null);
  });
});

describe("admin v2 : mouvements du MRR (ChartMogul)", () => {
  it("nouveau, réactivation, départ, hausse, baisse, neutre", () => {
    assert.equal(core.mrrMovement(0, 900, false), "new");
    assert.equal(core.mrrMovement(0, 900, true), "reactivation");
    assert.equal(core.mrrMovement(900, 0, true), "churn");
    assert.equal(core.mrrMovement(450, 900, true), "expansion");
    assert.equal(core.mrrMovement(900, 658, true), "contraction");
    assert.equal(core.mrrMovement(900, 900, true), "neutral");
  });
});

describe("percent : le même format que l'onglet Santé (Intl)", () => {
  it("espace fine insécable avant « % » : « 30 % » ne se coupe jamais en fin de ligne", async () => {
    const { percent } = await import("../admin/admin-core");
    assert.equal(percent(0.3), "30 %");
    assert.equal(percent(1 / 3), "33,3 %");
    assert.equal(percent(null), "—");
  });
});

describe("plural : le nombre et son mot accordé", () => {
  it("un, plusieurs, zéro", () => {
    assert.equal(core.plural(1, "compte", "comptes"), "1 compte");
    assert.equal(core.plural(3, "compte", "comptes"), "3 comptes");
    assert.equal(core.plural(0, "compte", "comptes"), "0 compte");
  });
});

describe("notRead : une lecture en échec se dit en une phrase, accordée", () => {
  it("singulier masculin", () => {
    assert.equal(core.notRead("Le journal", "lu"), "Le journal n’a pas pu être lu. Recharge la page dans un instant.");
  });
  it("pluriel masculin", () => {
    assert.equal(core.notRead("Les comptes suspendus", "lus"), "Les comptes suspendus n’ont pas pu être lus. Recharge la page dans un instant.");
  });
  it("pluriel féminin", () => {
    assert.equal(core.notRead("Les suppressions", "lues"), "Les suppressions n’ont pas pu être lues. Recharge la page dans un instant.");
  });
});

// ---------------------------------------------------------------------------------------------
// Les trois états d'un bloc (admin v3, finition 1) : lu (même vide), absent de cette base, raté.
// Valeurs écrites à la main : une liste vide lue n'est jamais une lecture ratée, et inversement.
// ---------------------------------------------------------------------------------------------
describe("rpcReading : ce qu'une réponse de la base veut dire", () => {
  it("une liste vide sans erreur est LUE : le bloc est vide, pas en panne", () => {
    assert.deepEqual(core.rpcReading({ data: [], error: null }), { kind: "read", value: [] });
  });
  it("une valeur nulle sans erreur est lue aussi (le compte n'existe plus)", () => {
    assert.deepEqual(core.rpcReading({ data: null, error: null }), { kind: "read", value: null });
  });
  it("la fonction n'existe pas dans cette base : absente, pas ratée", () => {
    assert.deepEqual(core.rpcReading({ data: null, error: { code: "PGRST202" } }), { kind: "missing" });
    assert.deepEqual(core.rpcReading({ data: null, error: { code: "42883" } }), { kind: "missing" });
  });
  it("toute autre erreur est une lecture ratée, même si des données traînent", () => {
    assert.deepEqual(core.rpcReading({ data: null, error: { code: "57014" } }), { kind: "failed" });
    assert.deepEqual(core.rpcReading({ data: [], error: {} }), { kind: "failed" });
  });
});

describe("unreadOf : ce qu'un bloc sans valeur doit dire", () => {
  it("lecture ratée : ratée, jamais « pas encore lisible »", () => {
    assert.equal(core.unreadOf({ kind: "failed" }), "failed");
  });
  it("fonction absente de cette base : pas encore lisible, jamais « ratée »", () => {
    assert.equal(core.unreadOf({ kind: "missing" }), "missing");
  });
  it("lue, mais cette base n'a pas encore la valeur : pas encore lisible", () => {
    assert.equal(core.unreadOf({ kind: "read", value: null }), "missing");
  });
});

describe("mapReading et readOr : on ne transforme que ce qui a été lu", () => {
  it("une lecture ratée reste ratée, la fonction n'est pas appelée", () => {
    let called = 0;
    const out = core.mapReading<number, number>({ kind: "failed" }, (n) => ((called += 1), n + 1));
    assert.deepEqual(out, { kind: "failed" });
    assert.equal(called, 0);
  });
  it("une lecture réussie est transformée", () => {
    assert.deepEqual(core.mapReading({ kind: "read", value: 2 }, (n: number) => n * 3), { kind: "read", value: 6 });
  });
  it("readOr rend la valeur lue, sinon le repli", () => {
    assert.equal(core.readOr({ kind: "read", value: 4 }, 0), 4);
    assert.equal(core.readOr<number>({ kind: "missing" }, 0), 0);
    assert.equal(core.readOr<number | null>({ kind: "failed" }, null), null);
  });
});

describe("notYet et unreadLine : une phrase par état, accordée", () => {
  it("absent, au singulier et au pluriel", () => {
    assert.equal(core.notYet("Le détail par compte", "lu"), "Le détail par compte n’est pas encore lisible en base.");
    assert.equal(core.notYet("Les interrupteurs", "lus"), "Les interrupteurs ne sont pas encore lisibles en base.");
  });
  it("raté : la phrase de lecture ratée", () => {
    assert.equal(core.unreadLine("failed", "Les paiements refusés", "lus"), "Les paiements refusés n’ont pas pu être lus. Recharge la page dans un instant.");
  });
  it("absent : pas encore lisible, jamais « n'a pas pu être lu »", () => {
    assert.equal(core.unreadLine("missing", "Les paiements refusés", "lus"), "Les paiements refusés ne sont pas encore lisibles en base.");
  });
});

describe("cellNote : un chiffre qui manque dit pourquoi, sous son tiret", () => {
  it("absent de cette base", () => {
    assert.equal(core.cellNote("missing"), "pas encore lisible en base");
  });
  it("lecture ratée : jamais la légende du chiffre, jamais un zéro", () => {
    assert.equal(core.cellNote("failed"), "lecture ratée, recharge la page");
  });
});
