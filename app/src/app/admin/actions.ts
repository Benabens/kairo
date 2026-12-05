"use server";

/**
 * Actions de l'administration. Chacune : client du propriétaire (sinon refus), identifiants
 * vérifiés, RPC gardée en base (migration 241) qui journalise. Les mois offerts passent par Stripe
 * puis s'inscrivent au journal ; le webhook recopie ensuite l'abonnement en base.
 */
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { giftMonths, REPLAY_MESSAGES } from "@/lib/admin/admin-core";
import { ownerClient } from "@/lib/admin/server";
import { giftMonthsTo } from "@/lib/admin/stripe-admin";
import { billingEnabled } from "@/lib/billing-server";
import { logEvent } from "@/lib/log";
import { requestIsSecure } from "@/lib/view-as";
import { encodeViewAs, VIEW_AS_MAX_AGE_S, viewAsCookieName } from "@/lib/view-as-core";

export interface ActionResult {
  ok: boolean;
  message: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const REFUSED: ActionResult = { ok: false, message: "Accès réservé." };
const FAILED: ActionResult = { ok: false, message: "L’action n’a pas abouti. Réessaie dans un instant." };

function refreshAccount(userId: string): void {
  revalidatePath("/admin");
  revalidatePath(`/admin/comptes/${userId}`);
}

export async function replayJobAction(jobId: string): Promise<ActionResult> {
  if (!UUID.test(jobId)) return FAILED;
  const sb = await ownerClient();
  if (!sb) return REFUSED;
  const { data, error } = await sb.rpc("admin_job_replay", { p_job: jobId });
  if (error) {
    logEvent("warn", "admin.replay_failed", { code: error.code });
    return FAILED;
  }
  const outcome = String(data);
  // Pas de nouveau rendu : la ligne garde « Remis en file. » sous les yeux (rechargée, elle quitterait
  // la liste des travaux à surveiller sans que rien ne le dise).
  return { ok: outcome === "requeued", message: REPLAY_MESSAGES[outcome] ?? FAILED.message };
}

export async function blockAccountAction(userId: string, reason: string): Promise<ActionResult> {
  if (!UUID.test(userId)) return FAILED;
  const sb = await ownerClient();
  if (!sb) return REFUSED;
  const { data, error } = await sb.rpc("admin_account_block", { p_user: userId, p_reason: reason.trim().slice(0, 200) || null });
  if (error) {
    logEvent("warn", "admin.block_failed", { code: error.code });
    return FAILED;
  }
  refreshAccount(userId);
  if (data === "not_allowed") return { ok: false, message: "Ce compte ne peut pas être suspendu." };
  if (data === "not_found") return { ok: false, message: "Ce compte n’existe plus." };
  return { ok: true, message: "Accès suspendu. Le compte n’entre plus dans Kairo et plus aucune IA ne tourne pour lui." };
}

export async function unblockAccountAction(userId: string): Promise<ActionResult> {
  if (!UUID.test(userId)) return FAILED;
  const sb = await ownerClient();
  if (!sb) return REFUSED;
  const { data, error } = await sb.rpc("admin_account_unblock", { p_user: userId });
  if (error) {
    logEvent("warn", "admin.unblock_failed", { code: error.code });
    return FAILED;
  }
  refreshAccount(userId);
  return data === "unblocked" ? { ok: true, message: "Accès rendu." } : { ok: true, message: "Ce compte n’était pas suspendu." };
}

export async function giftMonthsAction(userId: string, rawMonths: number): Promise<ActionResult> {
  const months = giftMonths(rawMonths);
  if (!UUID.test(userId) || !months) return FAILED;
  const sb = await ownerClient();
  if (!sb) return REFUSED;
  if (!billingEnabled()) return { ok: false, message: "Stripe n’est pas configuré ici." };
  const { data, error } = await sb.rpc("admin_account", { p_user: userId });
  const card = data as { account?: { email: string | null; is_owner: boolean; stripe_customer_id: string | null }; stripe_subscription_id?: string | null } | null;
  if (error || !card?.account) return error ? FAILED : { ok: false, message: "Ce compte n’existe plus." };
  if (card.account.is_owner) return { ok: false, message: "Ton compte n’a pas d’abonnement Kairo." };
  if (!card.account.email) return { ok: false, message: "Ce compte n’a pas d’adresse : Stripe ne peut pas l’enregistrer." };
  let result;
  try {
    result = await giftMonthsTo(
      {
        userId,
        email: card.account.email,
        stripeCustomerId: card.account.stripe_customer_id,
        stripeSubscriptionId: card.stripe_subscription_id ?? null,
      },
      months,
    );
  } catch (err) {
    logEvent("warn", "admin.gift_failed", { error: err instanceof Error ? err.name : typeof err });
    return { ok: false, message: "Stripe a refusé l’opération : rien n’a changé." };
  }
  const until = result.until ? new Date(result.until * 1000).toISOString() : null;
  const logged = await sb.rpc("admin_audit_record", {
    p_action: "gift_months",
    p_user: userId,
    p_detail: { months, mode: result.mode, ...(until ? { until } : {}) },
  });
  if (logged.error) logEvent("warn", "admin.gift_audit_failed", { code: logged.error.code });
  refreshAccount(userId);
  const end = until ? ` jusqu’au ${new Date(until).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}` : "";
  const how =
    result.mode === "coupon"
      ? "les prochaines factures sont à 0 €"
      : result.mode === "extend"
        ? "la prochaine échéance est repoussée d’autant"
        : "abonnement offert sans carte, il s’arrête seul à son terme";
  return { ok: true, message: `${months} mois offert${months > 1 ? "s" : ""}${end} : ${how}. Stripe met l’accès à jour dans la minute.` };
}

/** Ouvre la vue lecture seule et emmène le propriétaire dans l'app, vue par ce compte. */
export async function startViewAsAction(userId: string): Promise<ActionResult> {
  if (!UUID.test(userId)) return FAILED;
  const sb = await ownerClient();
  if (!sb) return REFUSED;
  const { data, error } = await sb.rpc("admin_view_as_start", { p_user: userId });
  if (error) {
    logEvent("warn", "admin.view_as_failed", { code: error.code });
    return { ok: false, message: error.code === "22023" ? "Pas de vue sur ton propre compte." : "Ce compte ne peut pas être ouvert." };
  }
  const secure = await requestIsSecure();
  (await cookies()).set(viewAsCookieName(secure), encodeViewAs({ userId, email: String(data ?? "") }), {
    httpOnly: true,
    secure,
    sameSite: "strict",
    path: "/",
    maxAge: VIEW_AS_MAX_AGE_S,
  });
  redirect("/");
}
