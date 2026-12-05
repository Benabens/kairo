/**
 * Mise en place de Stripe pour Kairo — produit, prix, portail client, webhook.
 * Idempotent : relancé, il ne recrée rien et recale ce qui a dérivé (prix,
 * quotas en metadata, événements du webhook). Même code en sandbox et en live :
 * le mode est celui de la clé. Lancé par scripts/setup-stripe-live.sh, jamais
 * par l'app. Aucune clé ne passe ici : le client Stripe est fourni par l'appelant.
 */
import type Stripe from "stripe";
import { HANDLED_EVENTS } from "./billing";
import { LEGAL_PATHS_EN } from "./legal";
import { LIMITS, LOOKUP_KEYS, PRICES, SPEND_CAP_USD_PER_MONTH, STRIPE_PRODUCT_ID } from "./plans";

/** Étiquette de la configuration de portail de Kairo (le compte Stripe sert aussi Cortex). */
export const PORTAL_APP_TAG = "kairo";
/** Les deux prix du plan Pro (décision de Ben, 09/10/2026) : chacun sous sa lookup_key. */
export const PRO_PRICES = [
  { key: LOOKUP_KEYS.monthly, amount: PRICES.monthlyEur * 100, interval: "month", per: "mois", nickname: `Pro mensuel ${PRICES.monthlyEur} €` },
  { key: LOOKUP_KEYS.yearly, amount: PRICES.yearlyEur * 100, interval: "year", per: "an", nickname: `Pro annuel ${PRICES.yearlyEur} €` },
] as const;
type ProPrice = (typeof PRO_PRICES)[number];
const PRODUCT_NAME = "Kairo Pro";
const PRODUCT_DESCRIPTION =
  "Kairo Pro : les offres de stage notées par l'IA pour ton profil, ton pipeline, tes relances et ton réseau. Mensuel ou annuel, sans engagement.";

export interface SetupOptions {
  /** Adresse publique de l'app, sans barre finale (https://app.kairocareer.app). */
  site: string;
  /** Lectures seules : dit ce qui serait fait. */
  dryRun: boolean;
  /** Supprime et recrée le webhook (seule façon d'obtenir un nouveau secret de signature). */
  rotateWebhook: boolean;
  /** Version d'API épinglée sur le webhook : celle du SDK, dont le code lit la forme des événements. */
  apiVersion: string;
}

export interface SetupStep {
  what: "produit" | "prix" | "ancien prix" | "portail" | "webhook";
  action: "créé" | "mis à jour" | "inchangé" | "désactivé" | "à créer" | "à mettre à jour" | "à désactiver" | "attention";
  detail: string;
}

export interface SetupReport {
  steps: SetupStep[];
  /** Secret de signature, seulement quand le webhook vient d'être créé. Jamais affiché. */
  webhookSecret: string | null;
}

export function productMetadata(): Record<string, string> {
  return {
    llm_scores_per_day: String(LIMITS.llm_scores_per_day),
    deadline_extractions_per_day: String(LIMITS.deadline_extractions_per_day),
    apply_dossiers_per_month: String(LIMITS.apply_dossiers_per_month),
    api_spend_cap_usd_per_month: String(SPEND_CAP_USD_PER_MONTH),
  };
}

export function portalParams(site: string) {
  return {
    business_profile: {
      headline: "Kairo Pro — carte, factures, résiliation",
      privacy_policy_url: `${site}${LEGAL_PATHS_EN.privacy}`,
      terms_of_service_url: `${site}${LEGAL_PATHS_EN.cgv}`,
    },
    default_return_url: `${site}/reglages`,
    features: {
      customer_update: { enabled: false },
      invoice_history: { enabled: true },
      payment_method_update: { enabled: true },
      // Résiliation en ligne, sans motif obligatoire, effet à la fin de la période payée (CGV § 5).
      subscription_cancel: { enabled: true, mode: "at_period_end" as const },
      subscription_update: { enabled: false },
    },
    metadata: { app: PORTAL_APP_TAG },
  };
}

function isMissing(err: unknown): boolean {
  const e = err as { code?: string; statusCode?: number };
  return e?.code === "resource_missing" || e?.statusCode === 404;
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && [...a].sort().join() === [...b].sort().join();
}

function priceMatches(p: Stripe.Price, want: ProPrice): boolean {
  return (
    p.unit_amount === want.amount &&
    p.currency === "eur" &&
    p.recurring?.interval === want.interval &&
    p.recurring.interval_count === 1
  );
}

export async function setupStripe(s: Stripe, o: SetupOptions): Promise<SetupReport> {
  if (!/^https:\/\/[^/]+$/.test(o.site)) throw new Error(`Adresse du site invalide : « ${o.site} » (attendu https://domaine, sans barre finale).`);
  const steps: SetupStep[] = [];
  const say = (what: SetupStep["what"], done: SetupStep["action"], planned: SetupStep["action"], detail: string) =>
    steps.push({ what, action: o.dryRun ? planned : done, detail });

  // --- Produit -----------------------------------------------------------------
  const current = (await s.prices.list({ lookup_keys: [LOOKUP_KEYS.monthly], active: true, limit: 1 })).data[0] ?? null;
  const currentProduct = current ? (typeof current.product === "string" ? current.product : current.product.id) : null;
  const productId = currentProduct ?? STRIPE_PRODUCT_ID;
  let product: Stripe.Product | null = null;
  try {
    const found = await s.products.retrieve(productId);
    product = "deleted" in found && found.deleted ? null : (found as Stripe.Product);
  } catch (err) {
    if (!isMissing(err)) throw err;
  }
  const metadata = productMetadata();
  if (!product) {
    if (!o.dryRun) {
      product = await s.products.create({ id: STRIPE_PRODUCT_ID, name: PRODUCT_NAME, description: PRODUCT_DESCRIPTION, metadata, url: o.site });
    }
    say("produit", "créé", "à créer", `${STRIPE_PRODUCT_ID} « ${PRODUCT_NAME} »`);
  } else {
    const drift = product.name !== PRODUCT_NAME || !product.active || Object.entries(metadata).some(([k, v]) => product?.metadata?.[k] !== v);
    if (drift) {
      if (!o.dryRun) await s.products.update(product.id, { name: PRODUCT_NAME, description: PRODUCT_DESCRIPTION, metadata, active: true });
      say("produit", "mis à jour", "à mettre à jour", `${product.id} (nom, quotas en metadata)`);
    } else {
      steps.push({ what: "produit", action: "inchangé", detail: product.id });
    }
  }

  // --- Prix : mensuel et annuel, chacun sous sa lookup_key ; un ancien montant est désactivé ---
  for (const want of PRO_PRICES) {
    const existing = want.key === LOOKUP_KEYS.monthly
      ? current
      : ((await s.prices.list({ lookup_keys: [want.key], active: true, limit: 1 })).data[0] ?? null);
    const wanted = `${want.amount} eur / ${want.per}, lookup_key ${want.key}`;
    if (existing && priceMatches(existing, want)) {
      steps.push({ what: "prix", action: "inchangé", detail: `${existing.id} (${wanted})` });
      continue;
    }
    let created: Stripe.Price | null = null;
    if (!o.dryRun) {
      created = await s.prices.create({
        product: product?.id ?? STRIPE_PRODUCT_ID,
        currency: "eur",
        unit_amount: want.amount,
        recurring: { interval: want.interval },
        lookup_key: want.key,
        transfer_lookup_key: true,
        nickname: want.nickname,
      });
      // Le mensuel reste le prix affiché par défaut du produit.
      if (want.key === LOOKUP_KEYS.monthly) await s.products.update(created.product as string, { default_price: created.id });
    }
    say("prix", "créé", "à créer", `${created?.id ?? "nouveau prix"} (${wanted})`);
    if (existing) {
      if (!o.dryRun) await s.prices.update(existing.id, { active: false });
      say("ancien prix", "désactivé", "à désactiver", `${existing.id} (${existing.unit_amount} ${existing.currency}) — les abonnements déjà ouverts dessus continuent`);
    }
  }

  // --- Portail client : configuration propre à Kairo ----------------------------
  const configs = (await s.billingPortal.configurations.list({ limit: 100 })).data;
  const portal = configs.find((c) => c.active && c.metadata?.app === PORTAL_APP_TAG) ?? null;
  if (!o.dryRun) {
    if (portal) await s.billingPortal.configurations.update(portal.id, portalParams(o.site));
    else await s.billingPortal.configurations.create(portalParams(o.site));
  }
  say("portail", portal ? "mis à jour" : "créé", portal ? "à mettre à jour" : "à créer", `${portal?.id ?? "configuration"} (metadata app=${PORTAL_APP_TAG}, résiliation en fin de période)`);

  // --- Webhook ------------------------------------------------------------------
  const url = `${o.site}/api/billing/webhook`;
  const events = [...HANDLED_EVENTS] as Stripe.WebhookEndpointCreateParams.EnabledEvent[];
  const endpoints = (await s.webhookEndpoints.list({ limit: 100 })).data;
  let endpoint = endpoints.find((w) => w.url === url) ?? null;
  let webhookSecret: string | null = null;
  if (endpoint && o.rotateWebhook) {
    if (!o.dryRun) await s.webhookEndpoints.del(endpoint.id);
    say("webhook", "désactivé", "à désactiver", `${endpoint.id} supprimé (rotation du secret)`);
    endpoint = null;
  }
  if (!endpoint) {
    if (!o.dryRun) {
      const made = await s.webhookEndpoints.create({
        url,
        enabled_events: events,
        api_version: o.apiVersion as Stripe.WebhookEndpointCreateParams.ApiVersion,
        description: "Kairo — abonnements (app/src/app/api/billing/webhook)",
      });
      webhookSecret = made.secret ?? null;
    }
    say("webhook", "créé", "à créer", `${url} (${events.length} événements, API ${o.apiVersion})`);
  } else {
    if (endpoint.status !== "enabled" || !sameSet(endpoint.enabled_events, events)) {
      if (!o.dryRun) await s.webhookEndpoints.update(endpoint.id, { enabled_events: events, disabled: false });
      say("webhook", "mis à jour", "à mettre à jour", `${endpoint.id} (événements recalés, endpoint actif)`);
    } else {
      steps.push({ what: "webhook", action: "inchangé", detail: `${endpoint.id} → ${url} — secret de signature inchangé` });
    }
    if (endpoint.api_version !== o.apiVersion) {
      steps.push({
        what: "webhook",
        action: "attention",
        detail: `${endpoint.id} est en API ${endpoint.api_version ?? "par défaut du compte"}, le code attend ${o.apiVersion} : relancer avec --rotate-webhook`,
      });
    }
  }
  return { steps, webhookSecret };
}

/** Configuration de portail de Kairo, ou null (Stripe prend alors celle par défaut du compte). */
export async function findPortalConfiguration(s: Stripe): Promise<string | null> {
  const list = await s.billingPortal.configurations.list({ active: true, limit: 100 });
  return list.data.find((c) => c.metadata?.app === PORTAL_APP_TAG)?.id ?? null;
}
