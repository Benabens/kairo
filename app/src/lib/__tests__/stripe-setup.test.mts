/**
 * Mise en place de Stripe — tests SANS réseau, contre un faux compte en mémoire :
 * compte vide (live), sandbox encore à 12 € + annuel, relance idempotente, essai à blanc.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type Stripe from "stripe";

const { setupStripe, findPortalConfiguration, portalParams, productMetadata } = await import("../stripe-setup");
const { HANDLED_EVENTS } = await import("../billing");

type Row = Record<string, unknown> & { id: string };

function fakeStripe(seed: { products?: Row[]; prices?: Row[]; portals?: Row[]; webhooks?: Row[] } = {}) {
  const db = { products: seed.products ?? [], prices: seed.prices ?? [], portals: seed.portals ?? [], webhooks: seed.webhooks ?? [] };
  const writes: string[] = [];
  let n = 0;
  const missing = () => Object.assign(new Error("No such resource"), { code: "resource_missing", statusCode: 404 });
  const patch = (rows: Row[], id: string, p: object, label: string) => {
    const row = rows.find((r) => r.id === id);
    if (!row) throw missing();
    writes.push(`${label}.update ${id}`);
    return Object.assign(row, p);
  };
  const api = {
    products: {
      retrieve: async (id: string) => db.products.find((p) => p.id === id) ?? Promise.reject(missing()),
      create: async (p: Row) => { writes.push(`products.create ${p.id}`); const row = { active: true, ...p }; db.products.push(row); return row; },
      update: async (id: string, p: object) => patch(db.products, id, p, "products"),
    },
    prices: {
      list: async (q: { lookup_keys: string[] }) => ({ data: db.prices.filter((p) => p.active && q.lookup_keys.includes(p.lookup_key as string)) }),
      create: async (p: Record<string, unknown>) => {
        const row: Row = { ...p, id: `price_new_${++n}`, active: true, recurring: { ...(p.recurring as object), interval_count: 1 } };
        if (p.transfer_lookup_key) for (const old of db.prices) if (old.lookup_key === p.lookup_key) old.lookup_key = null;
        writes.push(`prices.create ${row.id}`);
        db.prices.push(row);
        return row;
      },
      update: async (id: string, p: object) => patch(db.prices, id, p, "prices"),
    },
    billingPortal: {
      configurations: {
        list: async () => ({ data: db.portals }),
        create: async (p: object) => { const row: Row = { ...p, id: `bpc_new_${++n}`, active: true }; writes.push(`portal.create ${row.id}`); db.portals.push(row); return row; },
        update: async (id: string, p: object) => patch(db.portals, id, p, "portal"),
      },
    },
    webhookEndpoints: {
      list: async () => ({ data: db.webhooks }),
      create: async (p: object) => { const row: Row = { ...p, id: `we_new_${++n}`, status: "enabled" }; writes.push(`webhooks.create ${row.id}`); db.webhooks.push(row); return { ...row, secret: "whsec_fake" }; },
      update: async (id: string, p: object) => patch(db.webhooks, id, p, "webhooks"),
      del: async (id: string) => { writes.push(`webhooks.del ${id}`); db.webhooks.splice(db.webhooks.findIndex((w) => w.id === id), 1); return { id, deleted: true }; },
    },
  };
  return { stripe: api as unknown as Stripe, db, writes };
}

const SITE = "https://kairocareer.app";
const OPTS = { site: SITE, dryRun: false, rotateWebhook: false, apiVersion: "2026-08-26.dahlia" };
const sandbox = () => ({
  products: [{ id: "prod_Sandbox1", name: "kairo_pro", active: true, metadata: { llm_scores_per_day: "100" } }],
  prices: [
    { id: "price_m12", product: "prod_Sandbox1", active: true, lookup_key: "kairo_pro_monthly", unit_amount: 1200, currency: "eur", recurring: { interval: "month", interval_count: 1 } },
    { id: "price_y96", product: "prod_Sandbox1", active: true, lookup_key: "kairo_pro_yearly", unit_amount: 9600, currency: "eur", recurring: { interval: "year", interval_count: 1 } },
  ],
  portals: [{ id: "bpc_cortex", active: true, is_default: true, metadata: {} }],
  webhooks: [{ id: "we_cortex", url: "https://cortex.example/api/stripe/webhook", status: "enabled", enabled_events: ["invoice.paid"], api_version: null }],
});

describe("mise en place de Stripe", () => {
  it("compte vide : crée produit kairo_pro, prix 900 eur mensuel et 7 900 eur annuel, portail Kairo, webhook épinglé à l'API du SDK", async () => {
    const f = fakeStripe();
    const r = await setupStripe(f.stripe, OPTS);
    assert.deepEqual(r.steps.map((s) => `${s.what}:${s.action}`), ["produit:créé", "prix:créé", "prix:créé", "portail:créé", "webhook:créé"]);
    assert.equal(r.webhookSecret, "whsec_fake");
    assert.deepEqual(f.db.products.map((p) => [p.id, p.name, p.default_price]), [["kairo_pro", "Kairo Pro", "price_new_1"]]);
    assert.deepEqual(f.db.products[0].metadata, productMetadata());
    const price = f.db.prices[0];
    assert.deepEqual([price.unit_amount, price.currency, price.lookup_key, (price.recurring as { interval: string }).interval], [900, "eur", "kairo_pro_monthly", "month"]);
    const yearly = f.db.prices[1];
    assert.deepEqual([yearly.unit_amount, yearly.currency, yearly.lookup_key, (yearly.recurring as { interval: string }).interval], [7900, "eur", "kairo_pro_yearly", "year"]);
    const hook = f.db.webhooks[0];
    assert.equal(hook.url, `${SITE}/api/billing/webhook`);
    assert.deepEqual(hook.enabled_events, [...HANDLED_EVENTS]);
    assert.equal(hook.api_version, OPTS.apiVersion);
    assert.equal(await findPortalConfiguration(f.stripe), f.db.portals[0].id);
  });

  it("relancé : rien n'est recréé, le secret du webhook n'est pas renvoyé", async () => {
    const f = fakeStripe();
    await setupStripe(f.stripe, OPTS);
    f.writes.length = 0;
    const r = await setupStripe(f.stripe, OPTS);
    assert.deepEqual(r.steps.map((s) => `${s.what}:${s.action}`), ["produit:inchangé", "prix:inchangé", "prix:inchangé", "portail:mis à jour", "webhook:inchangé"]);
    assert.equal(r.webhookSecret, null);
    assert.deepEqual(f.writes.filter((w) => !w.startsWith("portal.update")), []);
    assert.equal(f.db.prices.length, 2);
  });

  it("sandbox à 12 € + annuel à 96 € : nouveaux prix à 9 € et 79 € sous les mêmes lookup_keys, anciens prix désactivés, Cortex intact", async () => {
    const f = fakeStripe(sandbox());
    const r = await setupStripe(f.stripe, OPTS);
    assert.deepEqual(r.steps.map((s) => `${s.what}:${s.action}`), [
      "produit:mis à jour", "prix:créé", "ancien prix:désactivé", "prix:créé", "ancien prix:désactivé", "portail:créé", "webhook:créé",
    ]);
    const active = f.db.prices.filter((p) => p.active);
    assert.deepEqual(active.map((p) => [p.product, p.unit_amount, p.lookup_key]), [["prod_Sandbox1", 900, "kairo_pro_monthly"], ["prod_Sandbox1", 7900, "kairo_pro_yearly"]]);
    assert.equal(f.db.products.length, 1, "pas de produit en double");
    assert.equal(f.db.products[0].default_price, active[0].id);
    assert.deepEqual(f.db.portals.find((p) => p.id === "bpc_cortex"), sandbox().portals[0], "portail de Cortex non modifié");
    assert.deepEqual(f.db.webhooks.find((w) => w.id === "we_cortex"), sandbox().webhooks[0], "webhook de Cortex non modifié");
    assert.equal(await findPortalConfiguration(f.stripe), f.db.portals[1].id);
  });

  it("--dry-run : aucune écriture, dit ce qui serait fait", async () => {
    const f = fakeStripe(sandbox());
    const r = await setupStripe(f.stripe, { ...OPTS, dryRun: true });
    assert.deepEqual(f.writes, []);
    assert.deepEqual(f.db, sandbox());
    assert.equal(r.webhookSecret, null);
    assert.deepEqual(r.steps.map((s) => s.action), ["à mettre à jour", "à créer", "à désactiver", "à créer", "à désactiver", "à créer", "à créer"]);
  });

  it("webhook existant : événements recalés ; version d'API différente signalée ; --rotate-webhook redonne un secret", async () => {
    const stale = { id: "we_old", url: `${SITE}/api/billing/webhook`, status: "enabled", enabled_events: ["invoice.paid"], api_version: "2025-03-31.basil" };
    const f = fakeStripe({ webhooks: [{ ...stale }] });
    const r = await setupStripe(f.stripe, OPTS);
    assert.deepEqual(f.db.webhooks[0].enabled_events, [...HANDLED_EVENTS]);
    assert.equal(r.webhookSecret, null);
    assert.ok(r.steps.some((s) => s.what === "webhook" && s.action === "attention" && s.detail.includes("--rotate-webhook")));
    const rotated = await setupStripe(f.stripe, { ...OPTS, rotateWebhook: true });
    assert.equal(rotated.webhookSecret, "whsec_fake");
    assert.deepEqual(f.db.webhooks.map((w) => [w.id === "we_old", w.api_version]), [[false, OPTS.apiVersion]]);
  });

  it("refuse une adresse de site invalide ; portail : résiliation en fin de période, liens légaux", async () => {
    await assert.rejects(setupStripe(fakeStripe().stripe, { ...OPTS, site: "kairocareer.app/" }), /Adresse du site invalide/);
    const p = portalParams(SITE);
    assert.deepEqual([p.features.subscription_cancel.enabled, p.features.subscription_cancel.mode], [true, "at_period_end"]);
    assert.equal(p.business_profile.terms_of_service_url, `${SITE}/legal/cgv`);
    assert.equal(p.business_profile.privacy_policy_url, `${SITE}/legal/confidentialite`);
    assert.equal(p.default_return_url, `${SITE}/reglages`);
  });
});
