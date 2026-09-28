/**
 * GET /api/billing/diag — diagnostic Stripe (mode TEST), PROPRIÉTAIRE seulement.
 * Vérifie, sans jamais exposer une clé, que la clé restreinte a les permissions
 * nécessaires : lecture des prix (lookup_keys), Customers, Checkout Sessions
 * (création d'une session d'essai jamais complétée), Billing Portal
 * (configuration), Subscriptions (lecture). Renvoie une ligne par capacité
 * avec ok / erreur Stripe (message seul). Aucune écriture durable.
 */
import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { billingEnabled, isLiveKey, stripe, webhookEnabled } from "@/lib/billing-server";
import { billingIdentity } from "@/lib/billing-session";
import { LOOKUP_KEYS } from "@/lib/plans";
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
    keyKind: (process.env.STRIPE_SECRET_KEY ?? "").startsWith("rk_") ? "restricted" : (process.env.STRIPE_SECRET_KEY ?? "").startsWith("sk_") ? "secret" : "none",
  };
  if (!base.stripeEnabled) return NextResponse.json({ ...base, checks: [] });
  if (base.live) return NextResponse.json({ ...base, error: "clé LIVE détectée — diagnostic refusé (mode test seulement)" }, { status: 400 });

  const s = stripe();
  const origin = new URL(request.url).origin;
  const checks: Check[] = [];
  let priceId: string | null = null;
  checks.push(
    await probe("prices.list (lookup_keys kairo_pro_monthly / kairo_pro_yearly)", async () => {
      const r = await s.prices.list({ lookup_keys: [LOOKUP_KEYS.monthly, LOOKUP_KEYS.yearly], active: true });
      priceId = r.data.find((p) => p.lookup_key === LOOKUP_KEYS.monthly)?.id ?? null;
      return `${r.data.length} prix : ${r.data.map((p) => `${p.lookup_key}=${p.unit_amount}${p.currency}`).join(", ")}`;
    }),
  );
  checks.push(await probe("customers.list (lecture)", async () => `${(await s.customers.list({ limit: 1 })).data.length} lu(s)`));
  checks.push(await probe("subscriptions.list (lecture)", async () => `${(await s.subscriptions.list({ limit: 1 })).data.length} lu(s)`));
  checks.push(
    await probe("checkout.sessions.create (mode subscription, essai 7 j — session jamais complétée)", async () => {
      if (!priceId) throw new Error("prix kairo_pro_monthly introuvable");
      const session = await s.checkout.sessions.create({
        mode: "subscription",
        line_items: [{ price: priceId, quantity: 1 }],
        customer_email: "diag-kairo@example.com",
        subscription_data: { trial_period_days: 7 },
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
