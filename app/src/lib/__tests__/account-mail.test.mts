/**
 * E-mails du compte et de l'abonnement — tests SANS réseau : quel événement Stripe donne quel
 * e-mail (et lesquels n'en donnent aucun), avec quelles valeurs ; rendu HTML + texte sans
 * emplacement oublié. Lancer : `npm test`.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type Stripe from "stripe";

const { billingMailFor, accountMail, ACCOUNT_DELETED_COMMENT } = await import("../account-mail");

const SITE = "https://app.kairocareer.app";
const USER = "0f0e0d0c-0000-4000-8000-000000000001";
const ev = (type: string, object: object, previous?: object) =>
  ({ id: "evt_1", object: "event", type, data: { object, ...(previous ? { previous_attributes: previous } : {}) } }) as unknown as Stripe.Event;

const sub = (over: object = {}) => ({
  id: "sub_1",
  object: "subscription",
  customer: "cus_1",
  status: "active",
  metadata: { app: "kairo", user_id: USER },
  items: { data: [{ current_period_end: 1_767_225_600, price: { product: "kairo_pro", recurring: { interval: "month" } } }] },
  cancel_at_period_end: false,
  cancel_at: null,
  ended_at: null,
  cancellation_details: { comment: null, reason: null },
  ...over,
});

const invoice = (over: object = {}) => ({
  id: "in_1",
  object: "invoice",
  customer: "cus_1",
  customer_email: "ada@example.org",
  billing_reason: "subscription_cycle",
  amount_paid: 900,
  amount_due: 900,
  attempt_count: 1,
  hosted_invoice_url: "https://invoice.stripe.com/i/acct_1/test_x",
  created: 1_764_547_200, // 1er décembre 2025, 00:00 UTC
  status_transitions: { paid_at: 1_764_547_200 },
  parent: { subscription_details: { metadata: { app: "kairo", user_id: USER }, subscription: "sub_1" } },
  lines: { data: [{ period: { end: 1_767_225_600 }, pricing: { price_details: { product: "kairo_pro" } }, price: { recurring: { interval: "month" } } }] },
  ...over,
});

describe("billingMailFor : quel événement Stripe donne quel e-mail", () => {
  it("un renouvellement payé donne le reçu, avec la facture de Stripe et la prochaine échéance", () => {
    const m = billingMailFor(ev("invoice.paid", invoice()), SITE);
    assert.ok(m);
    assert.equal(m.kind, "invoice");
    assert.equal(m.to, "ada@example.org");
    assert.equal(m.values.charged, "9 €");
    assert.equal(m.values.date, "1 décembre 2025");
    assert.equal(m.values.next, "1 janvier 2026");
    assert.equal(m.values.plan, "Kairo Pro, mensuel");
    assert.equal(m.values.invoice_url, "https://invoice.stripe.com/i/acct_1/test_x");
  });

  it("le premier paiement n'en donne pas : le reçu de la commande part déjà à la fin du paiement", () => {
    assert.equal(billingMailFor(ev("invoice.paid", invoice({ billing_reason: "subscription_create" })), SITE), null);
  });

  it("une facture à 0 € (code promo) n'en donne pas", () => {
    assert.equal(billingMailFor(ev("invoice.paid", invoice({ amount_paid: 0 })), SITE), null);
  });

  it("un paiement refusé donne UN e-mail, au premier essai, avec le lien de mise à jour de la carte", () => {
    const m = billingMailFor(ev("invoice.payment_failed", invoice()), SITE);
    assert.ok(m);
    assert.equal(m.kind, "paymentFailed");
    assert.equal(m.values.charged, "9 €");
    assert.equal(m.values.card_url, `${SITE}/abonnement/carte`);
    assert.equal(billingMailFor(ev("invoice.payment_failed", invoice({ attempt_count: 2 })), SITE), null);
  });

  it("une résiliation programmée donne l'e-mail « s'arrête le … », une seule fois", () => {
    const m = billingMailFor(ev("customer.subscription.updated", sub({ cancel_at_period_end: true }), { cancel_at_period_end: false }), SITE);
    assert.ok(m);
    assert.equal(m.kind, "cancelScheduled");
    assert.equal(m.to, null); // l'adresse se lit sur le client Stripe
    assert.equal(m.customerId, "cus_1");
    assert.equal(m.values.end, "1 janvier 2026");
    assert.equal(m.values.manage_url, `${SITE}/reglages#abonnement`);
    // Une autre mise à jour pendant que la résiliation court : rien de nouveau.
    assert.equal(billingMailFor(ev("customer.subscription.updated", sub({ cancel_at_period_end: true }), { items: {} }), SITE), null);
  });

  it("une date de fin posée par Stripe (cancel_at) vaut résiliation programmée, à cette date", () => {
    const m = billingMailFor(ev("customer.subscription.updated", sub({ cancel_at: 1_769_904_000 }), { cancel_at: null }), SITE);
    assert.equal(m?.kind, "cancelScheduled");
    assert.equal(m?.values.end, "1 février 2026");
  });

  it("résilier, reprendre, résilier encore : deux e-mails de résiliation, aucun pour la reprise", () => {
    // Les trois événements réels du test en prod du 08/12 (portail Stripe, puis « Reprendre » dans Kairo).
    const end = 1_797_012_925;
    const first = billingMailFor(ev("customer.subscription.updated", sub({ cancel_at: end }), { cancel_at: null }), SITE);
    const resumed = billingMailFor(ev("customer.subscription.updated", sub({ cancel_at: null }), { cancel_at: end }), SITE);
    const again = billingMailFor(ev("customer.subscription.updated", sub({ cancel_at: end }), { cancel_at: null }), SITE);
    assert.equal(first?.kind, "cancelScheduled");
    assert.equal(resumed, null);
    assert.equal(again?.kind, "cancelScheduled");
  });

  it("reprendre l'abonnement n'envoie rien", () => {
    assert.equal(billingMailFor(ev("customer.subscription.updated", sub(), { cancel_at_period_end: true }), SITE), null);
  });

  it("la fin de l'abonnement donne « terminé », sauf quand c'est la suppression du compte qui l'arrête", () => {
    const m = billingMailFor(ev("customer.subscription.deleted", sub({ status: "canceled", ended_at: 1_767_225_600 })), SITE);
    assert.equal(m?.kind, "ended");
    assert.equal(m?.values.end, "1 janvier 2026");
    assert.equal(m?.values.subscribe_url, `${SITE}/abonnement`);
    const deleted = sub({ status: "canceled", ended_at: 1_767_225_600, cancellation_details: { comment: ACCOUNT_DELETED_COMMENT } });
    assert.equal(billingMailFor(ev("customer.subscription.deleted", deleted), SITE), null);
  });

  it("le paiement de la commande (checkout) n'en donne pas ici : il a son reçu", () => {
    assert.equal(billingMailFor(ev("checkout.session.completed", { metadata: { app: "kairo" }, status: "complete" }), SITE), null);
  });
});

describe("accountMail : rendu", () => {
  it("chaque e-mail a un objet, un HTML et un texte sans emplacement oublié", () => {
    const values = {
      app_url: SITE, charged: "9 €", date: "1 décembre 2025", next: "1 janvier 2026", plan: "Kairo Pro, mensuel",
      invoice_url: "https://invoice.stripe.com/x", card_url: `${SITE}/abonnement/carte`, end: "1 janvier 2026",
      manage_url: `${SITE}/reglages#abonnement`, subscribe_url: `${SITE}/abonnement`,
    };
    for (const kind of ["welcome", "invoice", "paymentFailed", "cancelScheduled", "ended", "deleted"] as const) {
      const mail = accountMail(kind, values);
      assert.ok(mail.subject.length > 5, kind);
      assert.doesNotMatch(mail.subject + mail.text + (mail.html ?? ""), /\{\{/, kind);
      assert.match(mail.html ?? "", /<html/, kind);
    }
  });

  it("le compte supprimé : aucun bouton, l'adresse de contact dans le pied", () => {
    const mail = accountMail("deleted", { date: "5 décembre 2026" });
    assert.doesNotMatch(mail.html ?? "", /class="btn"/);
    assert.match(mail.text, /ben@kairocareer\.app/);
    assert.match(mail.text, /5 décembre 2026/);
  });

  it("le reçu de renouvellement porte la mention de TVA et l'éditeur, jamais une adresse postale personnelle", () => {
    const mail = accountMail("invoice", { charged: "9 €", date: "1 décembre 2025", next: "1 janvier 2026", plan: "Kairo Pro, mensuel", invoice_url: "https://x" });
    assert.match(mail.text, /293 B/);
    assert.match(mail.text, /Benabens/);
    assert.doesNotMatch(mail.text + mail.html, /Strasbourg|67\d{3}/);
  });
});
