import "server-only";
import { NextResponse } from "next/server";
import { ACCOUNT_BUCKETS, cancelIfRunning, deleteCustomerIfAny, ENDED_STATUSES, listFilesUnder } from "@/lib/account-delete";
import { billingIdentity, subscriptionOf } from "@/lib/billing-session";
import { billingEnabled, stripe } from "@/lib/billing-server";
import { CONTACT_EMAIL } from "@/lib/legal";
import { createServerSupabase } from "@/lib/supabase-server";

const failed = (what: string, status = 500) =>
  NextResponse.json({ error: `${what} Écris à ${CONTACT_EMAIL}.` }, { status });

/** Suppression définitive : secret et opérations privilégiées restent exclusivement au serveur.
 * Ordre : abonnement résilié, puis fichiers, puis données et compte (RPC 209, qui exige le jeton
 * serveur BILLING_RPC_SECRET et refuse s'il reste un fichier). Un échec arrête tout avant la RPC :
 * le compte reste ouvert et la suppression peut être relancée. */
export async function POST(request: Request): Promise<Response> {
  const body = (await request.json().catch(() => null)) as { confirmation?: unknown } | null;
  if (body?.confirmation !== "SUPPRIMER") return NextResponse.json({ error: "Confirmation incorrecte." }, { status: 400 });

  // Sans le jeton, la RPC refuserait APRÈS la résiliation et l'effacement des fichiers.
  const secret = process.env.BILLING_RPC_SECRET;
  if (!secret) return failed("La suppression est indisponible.", 503);

  const sb = await createServerSupabase();
  const me = await billingIdentity(sb);
  if (!me) return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  // Le compte propriétaire porte le CRM de Ben : jamais effacé par ce bouton (la RPC refuse aussi).
  if (me.owner) return NextResponse.json({ error: "Le compte propriétaire ne se supprime pas ici." }, { status: 403 });

  let sub;
  try {
    sub = await subscriptionOf(sb, me.userId, { strict: true });
  } catch {
    return failed("Ton abonnement n'a pas pu être lu.");
  }
  if (sub.stripeSubscriptionId && billingEnabled()) {
    try {
      await cancelIfRunning(stripe().subscriptions, sub.stripeSubscriptionId);
    } catch {
      return failed("Ton abonnement n'a pas pu être résilié.", 502);
    }
  } else if (sub.stripeSubscriptionId && !ENDED_STATUSES.has(sub.status)) {
    // Stripe injoignable d'ici : on ne supprime pas un compte dont l'abonnement court peut-être.
    return failed("La résiliation est indisponible.", 503);
  }
  if (sub.stripeCustomerId && billingEnabled()) {
    // La carte enregistrée part avec le client Stripe ; les factures émises restent (comptabilité).
    try {
      await deleteCustomerIfAny(stripe().customers, sub.stripeCustomerId);
    } catch {
      return failed("Ton moyen de paiement n'a pas pu être effacé chez Stripe.", 502);
    }
  }

  for (const bucketName of ACCOUNT_BUCKETS) {
    const bucket = sb.storage.from(bucketName);
    try {
      const paths = await listFilesUnder(bucket, me.userId);
      for (let i = 0; i < paths.length; i += 1000) {
        const { error } = await bucket.remove(paths.slice(i, i + 1000));
        if (error) throw new Error(error.message);
      }
    } catch {
      return failed("Les fichiers n'ont pas pu être effacés.");
    }
  }
  const { error: dataError } = await sb.rpc("kairo_delete_own_account", { p_secret: secret });
  if (dataError) return failed("Les données n'ont pas pu être effacées.");
  // Le compte n'existe plus : on efface aussi la session de ce navigateur, sinon le jeton encore
  // valide renvoie vers /abonnement « Connecté avec … » au lieu de la page de connexion.
  await sb.auth.signOut({ scope: "local" }).catch(() => {});
  return NextResponse.json({ ok: true });
}
