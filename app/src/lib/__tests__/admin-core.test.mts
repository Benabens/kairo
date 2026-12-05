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
  });
});
