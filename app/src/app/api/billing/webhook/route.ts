/**
 * POST /api/billing/webhook — signature Stripe vérifiée (corps brut), événements
 * checkout.session.completed, customer.subscription.created/updated/deleted,
 * invoice.paid, invoice.payment_failed ; idempotent (billing_event) via la RPC
 * `billing_apply` (jeton BILLING_RPC_SECRET, jamais la service-role sur Vercel).
 * Sans STRIPE_WEBHOOK_SECRET / BILLING_RPC_SECRET : 503, rien n'est appliqué.
 * À la première application d'un checkout réussi : e-mail de confirmation de
 * commande (lib/billing-mail.ts), si Resend est configuré.
 */
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { applyStripeEvent } from "@/lib/billing";
import { sendMail, subscriptionConfirmationMail } from "@/lib/billing-mail";
import { constructWebhookEvent, webhookEnabled } from "@/lib/billing-server";
import { siteUrl } from "@/lib/site-url";

export const runtime = "nodejs";

function anonClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Supabase non configuré.");
  return createClient(url, key, { auth: { persistSession: false } });
}

export async function POST(request: Request): Promise<NextResponse> {
  if (!webhookEnabled()) return NextResponse.json({ error: "webhook désactivé" }, { status: 503 });
  const signature = request.headers.get("stripe-signature") ?? "";
  const raw = await request.text();
  let event;
  try {
    event = constructWebhookEvent(raw, signature);
  } catch (err) {
    return NextResponse.json({ error: `signature invalide : ${err instanceof Error ? err.message : err}` }, { status: 400 });
  }
  const update = applyStripeEvent(event);
  if (!update) return NextResponse.json({ received: true, ignored: event.type });

  const secret = process.env.BILLING_RPC_SECRET ?? "";
  const sb = anonClient();
  let userId = update.userId;
  if (!userId && update.email) {
    const { data } = await sb.rpc("billing_user_id", { p_secret: secret, p_email: update.email });
    userId = (data as string | null) ?? null;
  }
  const { data, error } = await sb.rpc("billing_apply", {
    p_secret: secret,
    p_event_id: update.eventId,
    p_event_type: update.eventType,
    p_user_id: userId,
    p_customer: update.customerId,
    p_subscription: update.subscriptionId,
    p_plan: update.plan,
    p_status: update.status,
    p_period_end: update.currentPeriodEnd,
    p_trial_end: update.trialEnd,
    p_limits: update.limits,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  // `applied` n'est vrai qu'une fois par événement (billing_event) : un seul e-mail, même si Stripe rejoue.
  let mailed = false;
  if (data === true && event.type === "checkout.session.completed" && update.email) {
    const trial = event.data.object.metadata?.trial === "1";
    mailed = await sendMail(update.email, subscriptionConfirmationMail({ site: siteUrl(), trial }));
  }
  return NextResponse.json({ received: true, applied: data === true, type: event.type, user: userId, mailed });
}
