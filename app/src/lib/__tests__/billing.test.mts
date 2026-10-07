/**
 * Paiement Stripe — tests SANS réseau : signature de webhook (payload signé de test),
 * mapping événement → mise à jour, quotas par plan, propriétaire jamais facturé ni sdk.
 * Lancer : `npm test`.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Stripe from "stripe";

const { applyStripeEvent, HANDLED_EVENTS } = await import("../billing");
const { quotaStatus, limitsFor, spendCapUsd } = await import("../plans");
const { backendFor } = await import("../llm-routing");

const SECRET = "whsec_test_kairo_0123456789";
const stripe = new Stripe("sk_test_fake");

function signed(payload: object): { body: string; header: string } {
  const body = JSON.stringify(payload);
  return { body, header: stripe.webhooks.generateTestHeaderString({ payload: body, secret: SECRET }) };
}

const subEvent = {
  id: "evt_sub_1",
  object: "event",
  type: "customer.subscription.updated",
  data: {
    object: {
      id: "sub_123",
      object: "subscription",
      customer: "cus_123",
      status: "trialing",
      trial_end: 1_800_000_000,
      metadata: { user_id: "18142fb3-0000-4000-8000-000000000000" },
      items: { data: [{ current_period_end: 1_801_000_000, price: { product: { id: "prod_kairo", metadata: { llm_scores_per_day: "100", api_spend_cap_usd_per_month: "4" } } } }] },
    },
  },
};

describe("webhook Stripe : signature et mapping", () => {
  it("un payload signé avec le bon secret est accepté, un mauvais secret refusé", () => {
    const { body, header } = signed(subEvent);
    const event = stripe.webhooks.constructEvent(body, header, SECRET);
    assert.equal(event.type, "customer.subscription.updated");
    assert.throws(() => stripe.webhooks.constructEvent(body, header, "whsec_autre"));
    assert.throws(() => stripe.webhooks.constructEvent(body + " ", header, SECRET));
  });

  it("subscription.updated → plan pro, statut, fin de période, limites du produit", () => {
    const { body, header } = signed(subEvent);
    const up = applyStripeEvent(stripe.webhooks.constructEvent(body, header, SECRET));
    assert.ok(up);
    assert.equal(up.userId, "18142fb3-0000-4000-8000-000000000000");
    assert.equal(up.customerId, "cus_123");
    assert.equal(up.subscriptionId, "sub_123");
    assert.equal(up.plan, "pro");
    assert.equal(up.status, "trialing");
    assert.equal(up.currentPeriodEnd, new Date(1_801_000_000 * 1000).toISOString());
    assert.equal(up.limits?.llm_scores_per_day, "100");
  });

  it("subscription.deleted → free / canceled ; invoice.payment_failed → past_due ; inconnu → ignoré", () => {
    const del = applyStripeEvent({ ...subEvent, id: "evt_2", type: "customer.subscription.deleted" } as unknown as Stripe.Event);
    assert.equal(del?.plan, "free");
    assert.equal(del?.status, "canceled");
    const failed = applyStripeEvent({
      id: "evt_3", object: "event", type: "invoice.payment_failed",
      data: { object: { object: "invoice", customer: "cus_123", customer_email: "x@y.z", parent: { subscription_details: { subscription: "sub_123" } } } },
    } as unknown as Stripe.Event);
    assert.equal(failed?.status, "past_due");
    assert.equal(failed?.email, "x@y.z");
    assert.equal(applyStripeEvent({ id: "evt_4", object: "event", type: "charge.refunded", data: { object: {} } } as unknown as Stripe.Event), null);
    assert.equal(HANDLED_EVENTS.length, 6);
  });

  it("checkout.session.completed porte l'utilisateur (client_reference_id) et le client", () => {
    const up = applyStripeEvent({
      id: "evt_5", object: "event", type: "checkout.session.completed",
      data: { object: { object: "checkout.session", status: "complete", client_reference_id: "u-1", customer: "cus_9", subscription: "sub_9", customer_details: { email: "a@b.c" } } },
    } as unknown as Stripe.Event);
    assert.deepEqual([up?.userId, up?.customerId, up?.subscriptionId, up?.status], ["u-1", "cus_9", "sub_9", "checkout_complete"]);
  });
});

describe("quotas par plan (docs/PRICING-DECISIONS.md)", () => {
  it("free 10/5/3, pro 150/50/30, plafond 0,50 $ gratuit et 4 $ Pro, metadata Stripe prioritaires", () => {
    assert.deepEqual(limitsFor("free"), { llm_scores_per_day: 10, deadline_extractions_per_day: 5, apply_dossiers_per_month: 3 });
    assert.deepEqual(limitsFor("pro"), { llm_scores_per_day: 150, deadline_extractions_per_day: 50, apply_dossiers_per_month: 30 });
    assert.equal(limitsFor("pro", { llm_scores_per_day: "120" }).llm_scores_per_day, 120);
    assert.equal(spendCapUsd("pro", null), 4);
    assert.equal(spendCapUsd("free", null), 0.5);
    assert.equal(spendCapUsd("pro", { api_spend_cap_usd_per_month: "6" }), 6);
    const q = quotaStatus("free", { scoresToday: 10, deadlinesToday: 2, dossiersMonth: 0, spendMonthUsd: 0.5 });
    assert.equal(q.capReached, true);
    assert.equal(quotaStatus("pro", { scoresToday: 0, deadlinesToday: 0, dossiersMonth: 0, spendMonthUsd: 0.5 }).capReached, false);
    assert.deepEqual(q.exhausted, ["llm_scores_per_day"]);
    const ok = quotaStatus("pro", { scoresToday: 50, deadlinesToday: 0, dossiersMonth: 1, spendMonthUsd: 1 });
    assert.equal(ok.capReached, false);
    assert.deepEqual(ok.exhausted, []);
  });
});

describe("propriétaire", () => {
  it("n'est jamais routé sdk, donc jamais facturé ni soumis aux quotas", () => {
    assert.equal(backendFor("ben@example.com", "ben@example.com"), "claude-cli");
    assert.equal(backendFor("Ben@Example.com ", "ben@example.com"), "claude-cli");
    assert.equal(backendFor("client@example.com", "ben@example.com"), "sdk");
    assert.equal(backendFor("ben@example.com", ""), "sdk", "sans propriétaire connu : fail closed vers le backend facturé, jamais l'abonnement");
  });
});
