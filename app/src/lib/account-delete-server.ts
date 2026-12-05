import "server-only";
/**
 * Suppression d'un compte — câblage serveur de `deleteAccount` (lib/account-delete.ts).
 * Deux entrées, une seule procédure :
 *  - `deleteOwnAccount(sb)` : la personne, depuis Réglages (route `/api/account/delete`) ;
 *  - `deleteAccountAsOwner(sb, userId)` : le propriétaire, depuis la page admin, à la demande de la
 *    personne (migration 240 : fenêtre de 15 minutes pour CE compte, jamais le compte propriétaire).
 * Jamais de service-role : la session appelante + le jeton serveur BILLING_RPC_SECRET (que les RPC
 * exigent, et qu'aucun navigateur n'a).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { deleteAccount, type DeleteDeps, type DeleteOutcome, type DeleteTarget } from "./account-delete";
import { sendMail } from "./billing-mail";
import { billingEnabled, stripe } from "./billing-server";
import { billingIdentity, subscriptionOf } from "./billing-session";
import { CONTACT_EMAIL } from "./legal";

const refused = (status: number, message: string): DeleteOutcome => ({ ok: false, step: "begin", status, message });

function deps(sb: SupabaseClient, eraseData: () => Promise<void>, begin?: () => Promise<void>): DeleteDeps {
  return {
    stripe: billingEnabled() ? { subscriptions: stripe().subscriptions, customers: stripe().customers } : null,
    bucket: (name) => sb.storage.from(name),
    begin,
    eraseData,
    sendMail,
  };
}

const rpcOrThrow = async (sb: SupabaseClient, fn: string, args: Record<string, unknown>) => {
  const { data, error } = await sb.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as unknown;
};

/** La personne connectée supprime son compte. Le propriétaire est refusé (la RPC refuse aussi). */
export async function deleteOwnAccount(sb: SupabaseClient): Promise<DeleteOutcome> {
  const secret = process.env.BILLING_RPC_SECRET;
  // Sans le jeton, la RPC refuserait APRÈS la résiliation et l'effacement des fichiers.
  if (!secret) return refused(503, `La suppression est indisponible pour l'instant. Écris à ${CONTACT_EMAIL}.`);
  const me = await billingIdentity(sb);
  if (!me) return refused(401, "Ta session a expiré : reconnecte-toi, puis recommence.");
  if (me.owner) return refused(403, "Le compte propriétaire ne se supprime pas ici.");
  let sub;
  try {
    sub = await subscriptionOf(sb, me.userId, { strict: true });
  } catch {
    return refused(500, `Ton abonnement n'a pas pu être lu. Réessaie dans un moment, ou écris à ${CONTACT_EMAIL}.`);
  }
  const target: DeleteTarget = {
    userId: me.userId,
    email: me.email,
    stripeSubscriptionId: sub.stripeSubscriptionId,
    stripeCustomerId: sub.stripeCustomerId,
    subscriptionStatus: sub.status,
  };
  const out = await deleteAccount(target, deps(sb, () => rpcOrThrow(sb, "kairo_delete_own_account", { p_secret: secret }).then(() => {})));
  // Le compte n'existe plus : on efface aussi la session de ce navigateur, sinon le jeton encore
  // valide renvoie vers /abonnement « Connecté avec … » au lieu de la page de connexion.
  if (out.ok) await sb.auth.signOut({ scope: "local" }).catch(() => {});
  return out;
}

interface BeginInfo {
  email: string | null;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  status: string;
}

/**
 * Le propriétaire supprime le compte `userId` (page admin), à la demande écrite de la personne.
 * La session doit être celle du propriétaire : les RPC 240 le vérifient en base. Même procédure et
 * même e-mail de confirmation que la suppression par soi-même ; journal : `account_deletion`.
 */
export async function deleteAccountAsOwner(sb: SupabaseClient, userId: string): Promise<DeleteOutcome> {
  const secret = process.env.BILLING_RPC_SECRET;
  if (!secret) return refused(503, "La suppression est indisponible : BILLING_RPC_SECRET manque.");
  let info: BeginInfo;
  try {
    info = (await rpcOrThrow(sb, "kairo_owner_delete_begin", { p_user: userId, p_secret: secret })) as BeginInfo;
  } catch (err) {
    return refused(403, `La suppression n'a pas pu commencer : ${err instanceof Error ? err.message : "erreur"}.`);
  }
  const target: DeleteTarget = {
    userId,
    email: info.email,
    stripeSubscriptionId: info.stripe_subscription_id,
    stripeCustomerId: info.stripe_customer_id,
    subscriptionStatus: info.status,
  };
  return deleteAccount(target, deps(sb, () => rpcOrThrow(sb, "kairo_delete_account_as_owner", { p_user: userId, p_secret: secret }).then(() => {})));
}
