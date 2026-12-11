/**
 * Rattrapage, UNE fois après la migration 245 : les montants des abonnements Kairo (prix, rythme, remise,
 * offert, début, fin) lus chez Stripe et posés sur `subscription`, plus un mouvement « nouveau » daté du
 * début de l'abonnement pour chaque compte qui paie et n'en a encore aucun (`admin_backfill_subscription`).
 *
 *   cd app && cp ../scripts/admin/backfill-subscription.mts .backfill.mts
 *   bwsr all -- npx tsx .backfill.mts            # essai : rien d'écrit
 *   bwsr all -- npx tsx .backfill.mts --apply    # écrit en base
 *   rm .backfill.mts
 * (lancé depuis app/ : `stripe`, `@supabase/supabase-js` et ./src/lib sont relatifs à ce dossier)
 *
 * Stripe en LECTURE seule (liste des abonnements, coupons) : aucune écriture côté Stripe. Base : la RPC
 * `admin_backfill_subscription` (service_role), qui n'écrit que si la ligne du compte porte CET abonnement.
 * Variables : STRIPE_SECRET_KEY, SUPABASE_URL (ou NEXT_PUBLIC_SUPABASE_URL), SUPABASE_SERVICE_ROLE_KEY.
 * À lancer par l'orchestrateur juste après l'application de la 245 (décision qui lui revient).
 */
import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";
import { STRIPE_APP_TAG, subscriptionAmounts } from "./src/lib/billing.ts";
import { STRIPE_PRODUCT_ID } from "./src/lib/plans.ts";

const apply = process.argv.includes("--apply");
const key = process.env.STRIPE_SECRET_KEY ?? "";
const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const service = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
if (!key || !url || !service) {
  console.error("STRIPE_SECRET_KEY, SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont requis (bwsr all -- …).");
  process.exit(2);
}

const stripe = new Stripe(key);
const sb = createClient(url, service, { auth: { persistSession: false } });

type Ref = string | { id: string } | null | undefined;
const idOf = (ref: Ref): string | null => (!ref ? null : typeof ref === "string" ? ref : ref.id);
const sellsKairo = (sub: Stripe.Subscription): boolean =>
  sub.metadata?.app === STRIPE_APP_TAG || (sub.items?.data ?? []).some((i) => idOf(i.price?.product as Ref) === STRIPE_PRODUCT_ID);

// Le compte de chaque client Stripe, tel que le webhook l'a écrit (repli quand l'abonnement ne porte pas user_id).
const { data: rows, error } = await sb.from("subscription").select("user_id, stripe_customer_id, stripe_subscription_id");
if (error) throw new Error(`lecture de subscription : ${error.message}`);
const byCustomer = new Map((rows ?? []).filter((r) => r.stripe_customer_id).map((r) => [r.stripe_customer_id as string, r.user_id as string]));
const bySubscription = new Map((rows ?? []).filter((r) => r.stripe_subscription_id).map((r) => [r.stripe_subscription_id as string, r.user_id as string]));

const coupons = new Map<string, Stripe.Coupon | null>();
const tally: Record<string, number> = {};
for await (const sub of stripe.subscriptions.list({ status: "all", limit: 100, expand: ["data.discounts"] })) {
  if (!sellsKairo(sub)) continue;
  const discount = sub.discounts?.[0];
  if (discount && typeof discount !== "string" && typeof discount.source?.coupon === "string") {
    const id = discount.source.coupon;
    if (!coupons.has(id)) coupons.set(id, await stripe.coupons.retrieve(id).catch(() => null));
    const coupon = coupons.get(id);
    if (coupon) discount.source.coupon = coupon;
  }
  const { amounts, pending } = subscriptionAmounts(sub);
  const user = bySubscription.get(sub.id) ?? sub.metadata?.user_id ?? byCustomer.get(idOf(sub.customer as Ref) ?? "") ?? null;
  // Seul l'abonnement que porte la ligne du compte est posé : la RPC refuse les autres (« mismatch »).
  let outcome = !user ? "no_account" : pending ? "discount_unknown" : "would_update";
  if (user && apply) {
    const { data, error: rpcError } = await sb.rpc("admin_backfill_subscription", { p_user: user, p_subscription: sub.id, p_amounts: amounts });
    if (rpcError) throw new Error(`admin_backfill_subscription (${sub.id}) : ${rpcError.message}`);
    outcome = String(data);
  }
  tally[outcome] = (tally[outcome] ?? 0) + 1;
  console.log(JSON.stringify({ subscription: sub.id, status: sub.status, amount_cents: amounts.amount_cents, interval: amounts.interval, outcome }));
}
console.log(JSON.stringify({ mode: apply ? "apply" : "dry-run", ...tally }));
