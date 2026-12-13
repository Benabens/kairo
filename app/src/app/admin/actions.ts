"use server";

/**
 * Actions de l'administration. Chacune : client du propriétaire (sinon refus), identifiants
 * vérifiés, RPC gardée en base (migration 241) qui journalise. Les mois offerts passent par Stripe
 * puis s'inscrivent au journal ; le webhook recopie ensuite l'abonnement en base. La suppression d'un
 * compte est la procédure du chantier compte-legal (`deleteAccountAsOwner`, migration 240).
 */
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { confirmationMatches, type DeleteStep } from "@/lib/account-delete";
import { deleteAccountAsOwner } from "@/lib/account-delete-server";
import { giftMonths, REPLAY_MESSAGES } from "@/lib/admin/admin-core";
import { SWITCHES, type Health } from "@/lib/admin/health";
import { REPLAY_MAX, type PaletteAccount } from "@/lib/admin/palette";
import { loadFailures, ownerClient, searchAccounts } from "@/lib/admin/server";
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

function refreshAccount(): void {
  revalidatePath("/admin");
  revalidatePath("/admin/comptes");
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

/** Rejouer plusieurs travaux (une cause, ou tous les échecs) : la même RPC que pour un seul, qui
 *  journalise chaque reprise ; dix à la fois, `REPLAY_MAX` au plus (l'aperçu dit la même coupe). */
export async function replayJobsAction(jobIds: string[]): Promise<ActionResult> {
  const ids = [...new Set(jobIds)].filter((id) => UUID.test(id)).slice(0, REPLAY_MAX);
  if (ids.length === 0) return { ok: false, message: "Aucun travail à rejouer." };
  const sb = await ownerClient();
  if (!sb) return REFUSED;
  const counts: Record<string, number> = {};
  for (let i = 0; i < ids.length; i += 10) {
    const batch = await Promise.all(ids.slice(i, i + 10).map((id) => sb.rpc("admin_job_replay", { p_job: id })));
    for (const r of batch) {
      const key = r.error ? "error" : String(r.data);
      counts[key] = (counts[key] ?? 0) + 1;
    }
  }
  if (counts.error) logEvent("warn", "admin.replay_many_failed", { n: counts.error });
  revalidatePath("/admin/sante");
  const n = counts.requeued ?? 0;
  const done = (counts.not_replayable ?? 0) + (counts.not_found ?? 0);
  const rest = [
    counts.no_access ? `${counts.no_access} sans accès` : null,
    counts.already_open ? `${counts.already_open} déjà en file` : null,
    done ? `${done} terminé${done > 1 ? "s" : ""} ou disparu${done > 1 ? "s" : ""}` : null,
    counts.error ? `${counts.error} en erreur` : null,
  ].filter(Boolean);
  const head = n === 0 ? "Aucun travail remis en file" : `${n} ${n > 1 ? "travaux remis" : "travail remis"} en file`;
  return { ok: n > 0, message: `${head}${rest.length ? ` ; ${rest.join(", ")}` : ""}.` };
}

/** Coupe ou rallume un interrupteur (`admin_switch_set`, 248, qui journalise). */
export async function setSwitchAction(name: string, enabled: boolean): Promise<ActionResult> {
  if (!SWITCHES.some((s) => s.name === name) || typeof enabled !== "boolean") return FAILED;
  const sb = await ownerClient();
  if (!sb) return REFUSED;
  const { error } = await sb.rpc("admin_switch_set", { p_name: name, p_enabled: enabled });
  if (error) {
    logEvent("warn", "admin.switch_failed", { code: error.code });
    return error.code === "PGRST202" ? { ok: false, message: "La base ne sait pas encore couper un interrupteur d’ici." } : FAILED;
  }
  revalidatePath("/admin/sante");
  return { ok: true, message: enabled ? "Rallumé. Effet en une minute au plus." : "Coupé. Effet en une minute au plus." };
}

/** Support › Trouver un compte : les comptes qui répondent à la saisie (un appel, 8 au plus) ; `null` si la
 *  recherche a échoué, pour que la page le dise au lieu d'afficher « aucun compte ». */
export async function findAccountsAction(query: string): Promise<PaletteAccount[] | null> {
  if (typeof query !== "string") return [];
  const sb = await ownerClient();
  if (!sb) return [];
  try {
    return await searchAccounts(sb, query);
  } catch {
    logEvent("warn", "admin.search_failed", {});
    return null;
  }
}

/** Palette : la même recherche ; un échec s'y lit comme une liste vide. */
export async function searchAccountsAction(query: string): Promise<PaletteAccount[]> {
  return (await findAccountsAction(query)) ?? [];
}

/** Palette : les échecs par cause, lus au moment de « Rejouer les échecs ». */
export async function failuresAction(): Promise<Health["failed"] | null> {
  const sb = await ownerClient();
  if (!sb) return null;
  try {
    return await loadFailures(sb);
  } catch {
    return null;
  }
}

export async function blockAccountAction(userId: string, reason: string): Promise<ActionResult> {
  if (!UUID.test(userId)) return FAILED;
  const sb = await ownerClient();
  if (!sb) return REFUSED;
  const { data, error } = await sb.rpc("admin_account_block", { p_user: userId, p_reason: (typeof reason === "string" ? reason.trim().slice(0, 200) : "") || null });
  if (error) {
    logEvent("warn", "admin.block_failed", { code: error.code });
    return FAILED;
  }
  refreshAccount();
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
  refreshAccount();
  return data === "unblocked" ? { ok: true, message: "Accès rendu." } : { ok: true, message: "Ce compte n’était pas suspendu." };
}

export async function giftMonthsAction(userId: string, rawMonths: number): Promise<ActionResult> {
  const months = giftMonths(rawMonths);
  if (!UUID.test(userId) || !months) return FAILED;
  const sb = await ownerClient();
  if (!sb) return REFUSED;
  if (!billingEnabled()) return { ok: false, message: "Stripe n’est pas configuré ici." };
  const { data, error } = await sb.rpc("admin_account", { p_user: userId });
  const card = data as { account?: { email: string | null; is_owner: boolean; stripe_customer_id: string | null } } | null;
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
      },
      months,
    );
  } catch (err) {
    logEvent("warn", "admin.gift_failed", { error: err instanceof Error ? err.name : typeof err });
    return { ok: false, message: "Stripe a refusé l’opération : rien n’a changé." };
  }
  const until = result.until ? new Date(result.until * 1000).toISOString() : null;
  // Stripe a déjà dit oui : le journal suit (un second essai), et s'il manque, l'écran le dit.
  const record = () =>
    sb.rpc("admin_audit_record", { p_action: "gift_months", p_user: userId, p_detail: { months, mode: result.mode, ...(until ? { until } : {}) } });
  let logged = await record();
  if (logged.error) logged = await record();
  if (logged.error) logEvent("error", "admin.gift_audit_failed", { code: logged.error.code });
  refreshAccount();
  const end = until ? ` jusqu’au ${new Date(until).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}` : "";
  const how = result.mode === "extend" ? "la prochaine échéance est repoussée d’autant" : "abonnement offert, il s’arrête seul à son terme";
  const unlogged = logged.error ? " Le journal n’a pas pu l’inscrire : note-le à la main." : "";
  return { ok: true, message: `${months} mois offert${months > 1 ? "s" : ""}${end} : ${how}. Stripe met l’accès à jour dans la minute.${unlogged}` };
}

const DELETE_STOPPED_AT: Record<DeleteStep, string> = {
  begin: "avant de commencer",
  subscription: "à la résiliation chez Stripe",
  customer: "à la suppression du client chez Stripe",
  files: "à l’effacement des fichiers",
  data: "à l’effacement des données",
};

/**
 * Supprime un compte, à la demande écrite de la personne : la procédure de Réglages (résiliation,
 * fichiers, données, e-mail de confirmation), lancée par le propriétaire. L'adresse retapée est
 * revérifiée ici. Journal : la demande AVANT (le compte existe encore), l'arrêt s'il y en a un ; la fin
 * est dans `account_deletion` (240).
 */
export async function deleteAccountAction(userId: string, typedEmail: string): Promise<ActionResult> {
  if (!UUID.test(userId)) return FAILED;
  const sb = await ownerClient();
  if (!sb) return REFUSED;
  const { data, error } = await sb.rpc("admin_account", { p_user: userId });
  const card = data as { account?: { email: string | null; is_owner: boolean } } | null;
  if (error || !card?.account) return error ? FAILED : { ok: false, message: "Ce compte n’existe plus." };
  if (card.account.is_owner) return { ok: false, message: "Ton compte ne se supprime pas ici." };
  if (!confirmationMatches(typedEmail, card.account.email)) return { ok: false, message: "L’adresse tapée n’est pas celle de ce compte." };
  const started = await sb.rpc("admin_audit_record", { p_action: "account_delete", p_user: userId, p_detail: { result: "started" } });
  if (started.error) {
    logEvent("warn", "admin.delete_audit_failed", { code: started.error.code });
    return FAILED;
  }
  const out = await deleteAccountAsOwner(sb, userId);
  if (!out.ok) {
    logEvent("warn", "admin.delete_failed", { step: out.step, status: out.status });
    await sb.rpc("admin_audit_record", { p_action: "account_delete", p_user: userId, p_detail: { result: "failed", step: out.step } });
    refreshAccount();
    return { ok: false, message: `La suppression s’est arrêtée ${DELETE_STOPPED_AT[out.step]} : le compte existe toujours. Réessaie dans un moment.` };
  }
  revalidatePath("/admin");
  revalidatePath("/admin/comptes");
  return {
    ok: true,
    message: out.mailed ? "Compte supprimé. La personne a reçu l’e-mail de confirmation." : "Compte supprimé. L’e-mail de confirmation n’est pas parti : préviens la personne.",
  };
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
