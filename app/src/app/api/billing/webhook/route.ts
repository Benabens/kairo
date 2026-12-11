/**
 * POST /api/billing/webhook — signature Stripe vérifiée (corps brut), événements
 * checkout.session.completed, customer.subscription.created/updated/deleted,
 * invoice.paid, invoice.payment_failed — ceux de Kairo seulement (le compte Stripe sert
 * d'autres produits : lib/billing.ts) ; idempotent (billing_event) via la RPC
 * `billing_apply_v3` (jeton BILLING_RPC_SECRET, jamais la service-role sur Vercel), qui recopie aussi les
 * montants de l'abonnement et écrit les mouvements du MRR (245) ; repli v2 / v1 avant la migration.
 * Sans STRIPE_WEBHOOK_SECRET / BILLING_RPC_SECRET : 503, rien n'est appliqué.
 * À la première application d'un checkout réussi : e-mail de confirmation de
 * commande (lib/billing-mail.ts), si Resend est configuré. Puis, une fois par événement : reçu
 * de renouvellement, paiement refusé, résiliation enregistrée, abonnement terminé
 * (lib/account-mail.ts, `billingMailFor`). Un e-mail raté ne fait jamais rejouer Stripe.
 */
import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { accountMail, billingMailFor, type BillingMail } from "@/lib/account-mail";
import { applyStripeEvent, billingApplyArgs, subscriptionAmounts, type SubscriptionAmounts } from "@/lib/billing";
import { sendMail, subscriptionConfirmationMail } from "@/lib/billing-mail";
import { constructWebhookEvent, stripe, webhookEnabled } from "@/lib/billing-server";
import { isBillingInterval } from "@/lib/plans";
import { siteUrl } from "@/lib/site-url";

export const runtime = "nodejs";

function anonClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Supabase non configuré.");
  return createClient(url, key, { auth: { persistSession: false } });
}

/** Destinataire : l'adresse portée par l'événement, sinon celle du client Stripe (lue une fois). */
async function sendBillingMail(m: BillingMail): Promise<boolean> {
  try {
    let to = m.to;
    if (!to && m.customerId) {
      const customer = await stripe().customers.retrieve(m.customerId);
      to = "deleted" in customer && customer.deleted ? null : (customer.email ?? null);
    }
    return to ? await sendMail(to, accountMail(m.kind, m.values)) : false;
  } catch {
    return false;
  }
}

/**
 * Montants d'un abonnement dont la remise n'est connue que par son identifiant : relus chez Stripe, en
 * LECTURE seule (abonnement avec ses remises dépliées, puis le coupon s'il ne l'est pas). Échec → les
 * montants de l'événement, sans clés de remise : la ligne garde la sienne (rattrapée au prochain événement).
 */
async function amountsWithDiscount(subscriptionId: string, fallback: SubscriptionAmounts | null): Promise<SubscriptionAmounts | null> {
  try {
    // Délai court : Stripe attend la réponse du webhook, et l'abonnement s'applique sans la remise.
    const sub = await stripe().subscriptions.retrieve(subscriptionId, { expand: ["discounts"] }, { timeout: 5000 });
    const discount = sub.discounts?.[0];
    if (discount && typeof discount !== "string" && typeof discount.source?.coupon === "string") {
      discount.source.coupon = await stripe().coupons.retrieve(discount.source.coupon, {}, { timeout: 5000 });
    }
    const read = subscriptionAmounts(sub);
    return read.pending ? fallback : read.amounts;
  } catch {
    return fallback;
  }
}

let lastSignatureAlert = 0;

/** Échec du webhook → issue Sentry (kairo-app) groupée par cause ; ni compte ni montant. */
function stripeAlert(message: string, cause: string, level: "warning" | "error", eventType?: string): void {
  Sentry.withScope((scope) => {
    scope.setTag("side", "billing");
    if (eventType) scope.setTag("stripe_event", eventType);
    scope.setFingerprint(["stripe-webhook", cause]);
    Sentry.captureMessage(message, level);
  });
}

export async function POST(request: Request): Promise<NextResponse> {
  if (!webhookEnabled()) return NextResponse.json({ error: "webhook désactivé" }, { status: 503 });
  const signature = request.headers.get("stripe-signature") ?? "";
  const raw = await request.text();
  let event;
  try {
    event = constructWebhookEvent(raw, signature);
  } catch (err) {
    // Secret de signature désaccordé (rotation, mauvais mode) : Stripe rejoue puis abandonne.
    // N'importe qui peut poster ici : une alerte par heure et par instance au plus (quota Sentry),
    // et seulement si une signature Stripe est là (la sonde de deploy.sh et les robots n'en ont pas).
    if (signature && Date.now() - lastSignatureAlert >= 3_600_000) {
      lastSignatureAlert = Date.now();
      stripeAlert("Webhook Stripe : signature refusée", "signature", "warning");
    }
    return NextResponse.json({ error: `signature invalide : ${err instanceof Error ? err.message : err}` }, { status: 400 });
  }
  const update = applyStripeEvent(event);
  if (!update) return NextResponse.json({ received: true, ignored: event.type });

  const secret = process.env.BILLING_RPC_SECRET ?? "";
  const sb = anonClient();
  // Le compte est celui que Kairo a écrit chez Stripe en ouvrant le paiement. Pas de repli
  // par adresse e-mail : payer AUTRE CHOSE avec l'adresse d'un compte ne donne pas Kairo Pro.
  const userId = update.userId;
  // Remise connue par son seul identifiant (le webhook ne déplie rien) : relue chez Stripe, en lecture.
  if (update.discountPending && update.subscriptionId) update.amounts = await amountsWithDiscount(update.subscriptionId, update.amounts);
  const { p_amounts: amounts, ...v2Args } = billingApplyArgs(update, secret);
  const v3 = await sb.rpc("billing_apply_v3", { ...v2Args, p_amounts: amounts });
  const missing = (r: { error: { code?: string; message: string } | null }) =>
    !!r.error && /PGRST202|function .*not found/i.test(`${r.error.code ?? ""} ${r.error.message}`);
  // Déploiement sans fenêtre cassée : avant la migration 245, la v2 (208), puis avant la 208, la v1.
  const v2 = missing(v3) ? await sb.rpc("billing_apply_v2", v2Args) : v3;
  const legacy = missing(v2)
    ? await sb.rpc("billing_apply", {
        p_secret: secret, p_event_id: update.eventId, p_event_type: update.eventType,
        p_user_id: userId, p_customer: update.customerId, p_subscription: update.subscriptionId,
        p_plan: update.plan, p_status: update.status, p_period_end: update.currentPeriodEnd,
        p_trial_end: update.trialEnd, p_limits: update.limits,
      })
    : v2;
  const { data, error } = legacy;
  // Compte supprimé (route /api/account/delete) : la résiliation qu'elle a demandée revient ici
  // sans compte à mettre à jour. Rien à appliquer ; un 500 ferait rejouer Stripe pendant 3 jours.
  if (error?.code === "23503") return NextResponse.json({ received: true, applied: false, type: event.type, user: userId, reason: "compte supprimé" });
  if (error) {
    // L'abonnement payé n'est pas appliqué : Stripe rejoue pendant 3 jours, Ben doit le savoir.
    stripeAlert(`Webhook Stripe : abonnement non appliqué (${error.code ?? "sans code"})`, "rpc", "error", event.type);
    await Sentry.flush(2000);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  // `applied` n'est vrai qu'une fois par événement (billing_event) : un seul e-mail, même si Stripe rejoue.
  let mailed = false;
  if (data === true && event.type === "checkout.session.completed" && update.email) {
    const session = event.data.object;
    const chosen = session.metadata?.interval;
    mailed = await sendMail(
      update.email,
      subscriptionConfirmationMail({ site: siteUrl(), interval: isBillingInterval(chosen) ? chosen : "monthly", paidCents: session.amount_total }),
    );
  }
  const billingMail = data === true ? billingMailFor(event, siteUrl()) : null;
  if (billingMail) mailed = await sendBillingMail(billingMail);
  return NextResponse.json({ received: true, applied: data === true, type: event.type, user: userId, mailed });
}
