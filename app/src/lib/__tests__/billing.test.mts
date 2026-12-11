/**
 * Paiement Stripe — tests SANS réseau : signature de webhook (payload signé de test),
 * mapping événement → mise à jour, quotas par plan, propriétaire jamais facturé ni sdk.
 * Lancer : `npm test`.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Stripe from "stripe";

const { applyStripeEvent, billingClosedReason, checkoutParams, HANDLED_EVENTS } = await import("../billing");
const { nextCharge, subscriptionConfirmationMail } = await import("../billing-mail");
const { PRICES, LOOKUP_KEYS } = await import("../plans");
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
      metadata: { app: "kairo", user_id: "18142fb3-0000-4000-8000-000000000000" },
      items: { data: [{ current_period_end: 1_801_000_000, price: { product: { id: "kairo_pro", metadata: { llm_scores_per_day: "100", api_spend_cap_usd_per_month: "4" } } } }] },
      cancel_at_period_end: true,
      cancel_at: 1_801_000_000,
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
    assert.equal(up.cancelAtPeriodEnd, true);
    assert.equal(up.cancelAt, new Date(1_801_000_000 * 1000).toISOString());
    assert.equal(up.limits?.llm_scores_per_day, "100");
  });

  it("subscription.deleted → canceled (le statut ferme l'accès) ; invoice.payment_failed → rien sur le plan ; inconnu → ignoré", () => {
    const del = applyStripeEvent({ ...subEvent, id: "evt_2", type: "customer.subscription.deleted" } as unknown as Stripe.Event);
    // Plus de plan gratuit : l'abonnement reste celui de Kairo Pro, c'est son statut qui dit l'accès.
    assert.equal(del?.plan, "pro");
    assert.equal(del?.status, "canceled");
    const failed = applyStripeEvent({
      id: "evt_3", object: "event", type: "invoice.payment_failed",
      data: { object: { object: "invoice", customer: "cus_123", customer_email: "x@y.z", parent: { subscription_details: { subscription: "sub_123", metadata: { app: "kairo", user_id: "u-1" } } } } },
    } as unknown as Stripe.Event);
    // Une facture ne dit ni le plan ni le statut (l'abonnement s'en charge) et ne rattache rien par e-mail.
    assert.deepEqual([failed?.userId, failed?.customerId, failed?.subscriptionId, failed?.plan, failed?.status, failed?.email], ["u-1", "cus_123", "sub_123", null, null, null]);
    assert.equal(applyStripeEvent({ id: "evt_4", object: "event", type: "charge.refunded", data: { object: {} } } as unknown as Stripe.Event), null);
    assert.equal(HANDLED_EVENTS.length, 6);
  });

  it("checkout.session.completed porte l'utilisateur (client_reference_id) et le client, sans écrire de statut", () => {
    const session = { object: "checkout.session", status: "complete", client_reference_id: "u-1", customer: "cus_9", subscription: "sub_9", customer_details: { email: "a@b.c" }, metadata: { app: "kairo", user_id: "u-1", trial: "1" } };
    const up = applyStripeEvent({ id: "evt_5", object: "event", type: "checkout.session.completed", data: { object: session } } as unknown as Stripe.Event);
    // Arrivée APRÈS customer.subscription.created, elle ne doit pas rétrograder un compte qui paie.
    assert.deepEqual([up?.userId, up?.customerId, up?.subscriptionId, up?.plan, up?.status, up?.email], ["u-1", "cus_9", "sub_9", null, null, "a@b.c"]);
  });
});

describe("webhook Stripe : le compte sert aussi d'autres produits", () => {
  const ev = (type: string, object: object) => applyStripeEvent({ id: "evt_x", object: "event", type, data: { object } } as unknown as Stripe.Event);

  it("une session de paiement d'un autre produit est ignorée, même avec l'adresse d'un compte Kairo", () => {
    assert.equal(ev("checkout.session.completed", { object: "checkout.session", status: "complete", client_reference_id: "autre-app-42", customer: "cus_c", subscription: "sub_c", customer_details: { email: "alice@example.com" }, metadata: { user_id: "autre-app-42" } }), null);
  });

  it("un abonnement à un autre produit est ignoré ; un abonnement Kairo d'avant la marque est reconnu à son produit", () => {
    const other = { id: "sub_c", object: "subscription", customer: "cus_c", status: "active", metadata: { user_id: "autre-app-42" }, items: { data: [{ price: { product: "prod_autre" } }] } };
    assert.equal(ev("customer.subscription.created", other), null);
    assert.equal(ev("customer.subscription.deleted", other), null);
    const legacy = { ...other, metadata: { user_id: "u-1" }, items: { data: [{ current_period_end: 1_801_000_000, price: { product: "kairo_pro" } }] } };
    assert.deepEqual([ev("customer.subscription.updated", legacy)?.userId, ev("customer.subscription.updated", legacy)?.plan], ["u-1", "pro"]);
    const marked = { ...other, metadata: { app: "kairo", user_id: "u-2" } };
    assert.equal(ev("customer.subscription.created", marked)?.userId, "u-2");
  });

  it("une facture payée ailleurs avec l'adresse d'un compte Kairo ne donne pas le Pro", () => {
    const foreign = { object: "invoice", customer: "cus_c", customer_email: "alice@example.com", parent: { subscription_details: { subscription: "sub_c", metadata: { user_id: "autre-app-42" } } }, lines: { data: [{ pricing: { price_details: { product: "prod_autre", price: "price_c" } } }] } };
    assert.equal(ev("invoice.paid", foreign), null);
    assert.equal(ev("invoice.paid", { object: "invoice", customer: "cus_c", customer_email: "alice@example.com" }), null);
    const ours = ev("invoice.paid", { ...foreign, parent: { subscription_details: { subscription: "sub_k", metadata: { user_id: "u-1" } } }, lines: { data: [{ pricing: { price_details: { product: "kairo_pro", price: "price_k" } } }] } });
    // Reconnue à son produit, rattachée par l'identifiant écrit par Kairo, sans effet sur le plan.
    assert.deepEqual([ours?.userId, ours?.subscriptionId, ours?.plan, ours?.status], ["u-1", "sub_k", null, null]);
  });
});

describe("quotas de l'abonnement (docs/PRICING-DECISIONS.md) — une seule offre, plus de plan gratuit", () => {
  it("150 / 50 / 30, plafond 4 $, metadata Stripe prioritaires", () => {
    assert.deepEqual(limitsFor(), { llm_scores_per_day: 150, deadline_extractions_per_day: 50, apply_dossiers_per_month: 30 });
    assert.equal(limitsFor({ llm_scores_per_day: "120" }).llm_scores_per_day, 120);
    assert.equal(spendCapUsd(null), 4);
    assert.equal(spendCapUsd({ api_spend_cap_usd_per_month: "6" }), 6);
    const spent = quotaStatus({ scoresToday: 150, deadlinesToday: 2, dossiersMonth: 0, spendMonthUsd: 4 });
    assert.equal(spent.capReached, true);
    assert.deepEqual(spent.exhausted, ["llm_scores_per_day"]);
    const ok = quotaStatus({ scoresToday: 50, deadlinesToday: 0, dossiersMonth: 1, spendMonthUsd: 1 });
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

describe("offre publique : Pro 9 €/mois ou 79 €/an (grille A, décision de Ben du 09/10)", () => {
  it("deux prix, retrouvés par lookup_key", () => {
    assert.deepEqual(PRICES, { monthlyEur: 9, yearlyEur: 79 });
    assert.deepEqual(LOOKUP_KEYS, { monthly: "kairo_pro_monthly", yearly: "kairo_pro_yearly" });
  });
});

describe("checkout : consentement, pas d'essai", () => {
  const input = { userId: "u-1", email: "a@b.c", customerId: null, interval: "monthly" as const, origin: "https://app.test" };
  const site = "https://kairocareer.app";

  it("case CGV obligatoire, avec liens CGV + CGU, exécution immédiate et renonciation à la rétractation", () => {
    const p = checkoutParams(input, "price_1", site);
    assert.equal(p.consent_collection?.terms_of_service, "required");
    const msg = p.custom_text?.terms_of_service_acceptance?.message ?? "";
    assert.ok(msg.includes(`(${site}/fr/legal/cgv)`) && msg.includes(`(${site}/fr/legal/cgu)`), msg);
    assert.match(msg, /commence\s+tout de suite/);
    assert.match(msg, /renoncer à mon droit de rétractation de 14 jours/);
    assert.ok(msg.length <= 1200, "limite Stripe du texte personnalisé");
    assert.equal(p.mode, "subscription");
    assert.deepEqual(p.line_items, [{ price: "price_1", quantity: 1 }]);
    assert.equal("payment_method_types" in p, false, "moyens de paiement dynamiques (dashboard)");
  });

  it("pas d'essai gratuit : payant dès la souscription ; client Stripe réutilisé", () => {
    const first = checkoutParams(input, "price_1", site);
    // Décision de Ben (09/10) : aucune période d'essai, sous aucune forme.
    assert.equal(JSON.stringify(first).includes("trial"), false);
    assert.equal(first.customer_email, "a@b.c");
    assert.equal(first.client_reference_id, "u-1");
    assert.equal(first.subscription_data?.metadata?.user_id, "u-1");
    // La marque du produit, sur la session ET sur l'abonnement : sans elle le webhook ignore l'événement.
    assert.deepEqual([first.metadata?.app, first.subscription_data?.metadata?.app], ["kairo", "kairo"]);
    // La périodicité choisie suit la commande jusqu'au webhook (e-mail de confirmation).
    assert.equal(first.metadata?.interval, "monthly");
    assert.equal(checkoutParams({ ...input, interval: "yearly" }, "price_y", site).metadata?.interval, "yearly");
    // Retour du paiement : la page d'abonnement, qui attend le webhook puis ouvre Kairo.
    assert.equal(first.success_url, "https://app.test/abonnement?billing=success");
    assert.equal(first.cancel_url, "https://app.test/abonnement?billing=cancel");
    const again = checkoutParams({ ...input, customerId: "cus_1" }, "price_1", site);
    assert.equal(again.customer, "cus_1");
    assert.equal("customer_email" in again, false);
  });

  it("e-mail de confirmation : prix, débit immédiat, résiliation, renonciation, liens — aucun essai", () => {
    const mail = subscriptionConfirmationMail({ site });
    assert.match(mail.text, /débitée de 9 € aujourd'hui, puis chaque mois/);
    assert.match(mail.text, /9 € par mois/);
    const yearly = subscriptionConfirmationMail({ site, interval: "yearly" });
    assert.match(yearly.text, /débitée de 79 € aujourd'hui, puis chaque année/);
    assert.match(yearly.text, /Prix : 79 € par an/);
    assert.doesNotMatch(yearly.text, /par mois/);
    assert.match(mail.text, /TVA non applicable, art\. 293 B du CGI/);
    assert.match(mail.text, /renoncer à ton droit de rétractation de 14 jours/);
    assert.ok(mail.text.includes(`${site}/fr/legal/cgv`) && mail.text.includes(`${site}/reglages`));
    assert.match(mail.text, /SIREN 130 707 144/);
    assert.doesNotMatch(mail.text, /essai/);
  });

  it("reçu : HTML sur le gabarit commun, prochaine échéance, adresse de l'éditeur gardée", () => {
    const mail = subscriptionConfirmationMail({ site, interval: "yearly", now: new Date("2026-11-24T10:00:00Z") });
    assert.equal(mail.subject, "Ton reçu Kairo Pro");
    assert.match(mail.text, /Prochaine échéance : 24 novembre 2027/);
    const html = mail.html ?? "";
    assert.match(html, /<meta name="color-scheme" content="dark"/);
    assert.match(html, /Kairo Pro, annuel/);
    assert.match(html, /79 € par an/);
    assert.match(html, /24 novembre 2027/);
    assert.match(html, /TVA non applicable, art\. 293 B du CGI/);
    assert.match(html, /Benabens/);
    assert.doesNotMatch(html + mail.text, /Strasbourg|67\d{3}/);
    assert.match(html, /SIREN 130 707 144/);
    assert.ok(html.includes(`href="${site}/reglages#abonnement"`) && html.includes(`href="${site}/fr/legal/cgv"`));
    assert.equal(html.match(/class="btn"/g)?.length, 1);
    assert.doesNotMatch(html, /\{\{/);
    assert.match(subscriptionConfirmationMail({ site, now: new Date("2026-01-31T12:00:00Z") }).text, /Prochaine échéance : 28 février 2026/);
  });

  it("code promo : le reçu dit le montant vraiment encaissé et ne devine pas la prochaine échéance", () => {
    const now = new Date("2026-11-24T10:00:00Z");
    const full = subscriptionConfirmationMail({ site, now, paidCents: 900 });
    assert.match(full.text, /Débité aujourd'hui : 9 €\nProchaine échéance : 24 décembre 2026/);
    const promo = subscriptionConfirmationMail({ site, now, paidCents: 450 });
    assert.match(promo.text, /Débité aujourd'hui : 4,50 €/);
    assert.match(promo.text, /Prochaine échéance : dans Réglages › Compte & abonnement/);
    assert.match(promo.text, /débitée de 4,50 € aujourd'hui \(réduction appliquée\)/);
    assert.doesNotMatch(promo.text, /24 décembre/);
    assert.match(subscriptionConfirmationMail({ site, now, paidCents: 0 }).text, /Débité aujourd'hui : 0 €/);
  });

  it("prochain débit : même jour, ramené au dernier jour d'un mois plus court", () => {
    const day = (iso: string, i: "monthly" | "yearly") => nextCharge(new Date(iso), i).toISOString().slice(0, 10);
    assert.equal(day("2026-11-24T08:00:00Z", "monthly"), "2026-12-24");
    assert.equal(day("2026-12-15T08:00:00Z", "monthly"), "2027-01-15");
    assert.equal(day("2027-01-31T08:00:00Z", "monthly"), "2027-02-28");
    assert.equal(day("2028-02-29T08:00:00Z", "yearly"), "2029-02-28");
  });
});

describe("quand le paiement est proposé aux comptes", () => {
  const base = { signupOpen: true, allowTestBilling: false };

  it("clé de test : fermé dès que les inscriptions sont ouvertes (la carte 4242 donnerait le Pro à tous)", () => {
    assert.match(billingClosedReason({ ...base, key: "sk_test_x" }) ?? "", /clé Stripe de test/);
    assert.match(billingClosedReason({ ...base, key: "rk_test_x" }) ?? "", /clé Stripe de test/);
    // Inscriptions fermées (seul le propriétaire entre) ou banc d'essai déclaré : ouvert.
    assert.equal(billingClosedReason({ ...base, key: "sk_test_x", signupOpen: false }), null);
    assert.equal(billingClosedReason({ ...base, key: "sk_test_x", allowTestBilling: true }), null);
  });

  it("clé live : ouvert, même tant que le SIRET et le médiateur sont en cours (décision de Ben, 09/10)", () => {
    assert.equal(billingClosedReason({ ...base, key: "rk_live_x" }), null);
    assert.equal(billingClosedReason({ ...base, key: "sk_live_x", signupOpen: false }), null);
  });

  it("sans clé : fermé", () => {
    assert.equal(billingClosedReason({ ...base, key: "" }), "Stripe non configuré");
  });
});

describe("webhook Stripe : montants de l'abonnement (admin v2, migration 245)", () => {
  const base = subEvent.data.object;
  const item = (over: object = {}) => ({
    current_period_end: 1_801_000_000,
    quantity: 1,
    price: { product: "kairo_pro", unit_amount: 900, recurring: { interval: "month", interval_count: 1 } },
    ...over,
  });
  const ev = (obj: object) =>
    applyStripeEvent({ ...subEvent, data: { object: { ...base, status: "active", start_date: 1_790_000_000, ended_at: null, ...obj } } } as unknown as Stripe.Event);

  it("mensuel sans remise : montant, rythme, début, remise connue et vide", () => {
    const up = ev({ items: { data: [item()] }, discounts: [] });
    assert.deepEqual(up?.amounts, {
      amount_cents: 900,
      interval: "month",
      gift: false,
      started_at: new Date(1_790_000_000 * 1000).toISOString(),
      ended_at: null,
      percent_off: null,
      amount_off_cents: null,
      discount_end: null,
    });
    assert.equal(up?.discountPending, false);
  });

  it("annuel offert par l'admin, remise de 100 % lue dans l'objet : tout est repris", () => {
    const up = ev({
      metadata: { ...base.metadata, gift: "admin" },
      items: { data: [item({ price: { product: "kairo_pro", unit_amount: 7900, recurring: { interval: "year", interval_count: 1 } } })] },
      discounts: [{ id: "di_1", object: "discount", end: 1_795_000_000, source: { type: "coupon", coupon: { id: "c1", percent_off: 100, amount_off: null } } }],
      ended_at: 1_799_000_000,
    });
    assert.equal(up?.amounts?.amount_cents, 7900);
    assert.equal(up?.amounts?.interval, "year");
    assert.equal(up?.amounts?.gift, true);
    assert.equal(up?.amounts?.percent_off, 100);
    assert.equal(up?.amounts?.discount_end, new Date(1_795_000_000 * 1000).toISOString());
    assert.equal(up?.amounts?.ended_at, new Date(1_799_000_000 * 1000).toISOString());
  });

  it("remise donnée par son seul identifiant (cas du webhook) : remise à relire, rien d'écrit sur elle", () => {
    const up = ev({ items: { data: [item()] }, discounts: ["di_1"] });
    assert.equal(up?.discountPending, true);
    assert.equal(up?.amounts?.amount_cents, 900);
    assert.equal(up?.amounts && "percent_off" in up.amounts, false);
  });

  it("facture et session de paiement : aucun montant (la ligne garde les siens)", () => {
    const inv = applyStripeEvent({
      id: "evt_inv", object: "event", type: "invoice.paid",
      data: { object: { customer: "cus_123", parent: { subscription_details: { subscription: "sub_123", metadata: { app: "kairo", user_id: "u-1" } } }, lines: { data: [] } } },
    } as unknown as Stripe.Event);
    assert.equal(inv?.amounts, null);
  });
});

describe("webhook Stripe : arguments de billing_apply_v3", () => {
  it("les montants partent en p_amounts, tout le reste comme la v2", async () => {
    const { billingApplyArgs } = await import("../billing");
    const { body, header } = signed(subEvent);
    const up = applyStripeEvent(stripe.webhooks.constructEvent(body, header, SECRET))!;
    const args = billingApplyArgs(up, "s3cret");
    assert.equal(args.p_secret, "s3cret");
    assert.equal(args.p_event_id, "evt_sub_1");
    assert.equal(args.p_status, "trialing");
    assert.equal(args.p_cancel_at_period_end, true);
    assert.deepEqual(args.p_amounts, up.amounts);
    assert.deepEqual(Object.keys(args).filter((k) => k !== "p_amounts").sort(), [
      "p_cancel_at", "p_cancel_at_period_end", "p_customer", "p_event_id", "p_event_type", "p_limits",
      "p_period_end", "p_plan", "p_secret", "p_status", "p_subscription", "p_trial_end", "p_user_id",
    ]);
  });
});
