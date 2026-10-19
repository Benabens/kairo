/**
 * GET /api/billing/diag — diagnostic Stripe, PROPRIÉTAIRE seulement.
 * Vérifie, sans jamais exposer une clé, que la clé a les permissions
 * nécessaires : lecture des prix (lookup_key), Customers, Subscriptions,
 * Billing Portal (configuration), webhooks ; en mode TEST seulement, création
 * d'une Checkout Session de contrôle jamais complétée. En LIVE : lectures seules,
 * aucune écriture. Renvoie une ligne par capacité avec ok / erreur Stripe.
 */
import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { billingEnabled, checkoutClosedReason, isLiveKey, stripe, webhookEnabled } from "@/lib/billing-server";
import { billingIdentity } from "@/lib/billing-session";
import { sellingBlockers } from "@/lib/legal";
import { paywallEnabled } from "@/lib/paywall";
import { LOOKUP_KEYS, PRICES } from "@/lib/plans";
import { createServerSupabase } from "@/lib/supabase-server";

type Check = { capability: string; ok: boolean; detail: string };

async function probe(capability: string, fn: () => Promise<string>): Promise<Check> {
  try {
    return { capability, ok: true, detail: await fn() };
  } catch (err) {
    const e = err as Stripe.errors.StripeError & { code?: string; type?: string };
    return { capability, ok: false, detail: `${e.type ?? "error"}${e.code ? ` (${e.code})` : ""} : ${e.message ?? String(err)}` };
  }
}

export async function GET(request: Request): Promise<NextResponse> {
  const sb = await createServerSupabase();
  const me = await billingIdentity(sb);
  if (!me) return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  if (!me.owner) return NextResponse.json({ error: "Réservé au propriétaire." }, { status: 403 });
  const base = {
    stripeEnabled: billingEnabled(),
    webhookEnabled: webhookEnabled(),
    live: isLiveKey(),
    // Pourquoi le paiement est fermé aux comptes, ou null s'il est ouvert.
    checkoutClosed: checkoutClosedReason(),
    // Mentions encore à publier (SIRET, médiateur) : pour mémoire, elles ne ferment pas la vente.
    legalPending: sellingBlockers(),
    keyKind: (process.env.STRIPE_SECRET_KEY ?? "").startsWith("rk_") ? "restricted" : (process.env.STRIPE_SECRET_KEY ?? "").startsWith("sk_") ? "secret" : "none",
    // Paywall (docs/BILLING.md § Paywall) : `KAIRO_PAYWALL` côté app, et s'il peut l'être sans
    // enfermer personne — clé live et paiement ouvert. Le drapeau de la base se lit en SQL.
    paywall: { app: paywallEnabled(), ready: isLiveKey() && checkoutClosedReason() === null },
  };
  if (!base.stripeEnabled) return NextResponse.json({ ...base, checks: [] });
  const s = stripe();
  const origin = new URL(request.url).origin;
  const checks: Check[] = [];
  let priceId: string | null = null;
  checks.push(
    await probe(`prices.list (lookup_key ${LOOKUP_KEYS.monthly}, attendu ${PRICES.monthlyEur * 100} eur)`, async () => {
      const r = await s.prices.list({ lookup_keys: [LOOKUP_KEYS.monthly], active: true });
      const price = r.data.find((p) => p.lookup_key === LOOKUP_KEYS.monthly);
      priceId = price?.id ?? null;
      if (!price) throw new Error("prix introuvable — lancer scripts/setup-stripe-live.sh");
      if (price.unit_amount !== PRICES.monthlyEur * 100 || price.currency !== "eur") {
        throw new Error(`prix ${price.unit_amount} ${price.currency}, attendu ${PRICES.monthlyEur * 100} eur`);
      }
      return `${r.data.length} prix : ${r.data.map((p) => `${p.lookup_key}=${p.unit_amount}${p.currency}`).join(", ")}`;
    }),
  );
  checks.push(
    await probe(`prices.list (lookup_key ${LOOKUP_KEYS.yearly}, attendu ${PRICES.yearlyEur * 100} eur par an)`, async () => {
      const r = await s.prices.list({ lookup_keys: [LOOKUP_KEYS.yearly], active: true });
      const price = r.data.find((p) => p.lookup_key === LOOKUP_KEYS.yearly);
      if (!price) throw new Error("prix annuel introuvable — lancer scripts/setup-stripe-live.sh");
      if (price.unit_amount !== PRICES.yearlyEur * 100 || price.currency !== "eur" || price.recurring?.interval !== "year") {
        throw new Error(`prix ${price.unit_amount} ${price.currency} / ${price.recurring?.interval}, attendu ${PRICES.yearlyEur * 100} eur / year`);
      }
      return `${price.lookup_key}=${price.unit_amount}${price.currency} / an`;
    }),
  );
  checks.push(await probe("customers.list (lecture)", async () => `${(await s.customers.list({ limit: 1 })).data.length} lu(s)`));
  checks.push(await probe("subscriptions.list (lecture)", async () => `${(await s.subscriptions.list({ limit: 1 })).data.length} lu(s)`));
  if (!base.live) checks.push(
    await probe("checkout.sessions.create (mode subscription — session jamais complétée)", async () => {
      if (!priceId) throw new Error("prix kairo_pro_monthly introuvable");
      const session = await s.checkout.sessions.create({
        mode: "subscription",
        line_items: [{ price: priceId, quantity: 1 }],
        customer_email: "diag-kairo@example.com",
        success_url: `${origin}/reglages?billing=diag`,
        cancel_url: `${origin}/reglages?billing=diag`,
        expires_at: Math.floor(Date.now() / 1000) + 30 * 60,
      });
      return `session ${session.id} (${session.status}), url ${session.url ? "ok" : "absente"}`;
    }),
  );
  checks.push(await probe("billingPortal.configurations.list (portail client)", async () => `${(await s.billingPortal.configurations.list({ limit: 1 })).data.length} configuration(s)`));
  checks.push(await probe("webhookEndpoints.list (lecture)", async () => (await s.webhookEndpoints.list({ limit: 5 })).data.map((w) => `${w.id} → ${w.url} (${w.status}, ${w.enabled_events.length} évts)`).join(" ; ") || "aucun"));
  return NextResponse.json({ ...base, checks, missing: checks.filter((c) => !c.ok).map((c) => c.capability) });
}
