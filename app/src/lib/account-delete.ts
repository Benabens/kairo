/**
 * Suppression d'un compte — partie PURE, dépendances injectées (testée sans réseau) :
 * `deleteAccount` enchaîne résiliation Stripe, client Stripe, fichiers, données (RPC 209 ou 236)
 * puis l'e-mail « compte supprimé ». Le câblage serveur (session, Stripe, RPC) vit dans
 * `account-delete-server.ts`, utilisé par `/api/account/delete` et par la page admin.
 */
import type { Mail } from "./billing-mail";
import { accountMail, ACCOUNT_DELETED_COMMENT, todayFrench } from "./account-mail";
import { CONTACT_EMAIL } from "./legal";

/** Tous les compartiments rangés `<compte>/…` (050, 142, 179, 222). La base refuse d'effacer leurs
 * objets en SQL (déclencheur `protect_objects_delete`) : ils partent par l'API Storage. */
export const ACCOUNT_BUCKETS = ["apply-documents", "apply-captures", "cv-adapted", "interview-files", "skill-post-images"] as const;

const PAGE = 1000;

interface StorageEntry {
  name: string;
  /** null pour un dossier (préfixe), renseigné pour un fichier. */
  id: string | null;
}

export interface StorageBucket {
  list(
    prefix: string,
    options: { limit: number; offset: number },
  ): Promise<{ data: StorageEntry[] | null; error: { message: string } | null }>;
}

/** Chemins de tous les fichiers sous `prefix`, sous-dossiers compris (`interview-files` et
 * `apply-captures` rangent par `<compte>/<id>/…`), page par page. */
export async function listFilesUnder(bucket: StorageBucket, prefix: string): Promise<string[]> {
  const files: string[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await bucket.list(prefix, { limit: PAGE, offset });
    if (error) throw new Error(`liste de ${prefix} : ${error.message}`);
    const entries = data ?? [];
    for (const entry of entries) {
      const path = `${prefix}/${entry.name}`;
      if (entry.id === null) files.push(...(await listFilesUnder(bucket, path)));
      else files.push(path);
    }
    if (entries.length < PAGE) return files;
  }
}

export interface StripeSubscriptions {
  retrieve(id: string): Promise<{ status: string }>;
  cancel(id: string, params?: { cancellation_details?: { comment?: string } }): Promise<unknown>;
}

/** Statuts Stripe sans facturation à venir : rien à résilier. */
export const ENDED_STATUSES: ReadonlySet<string> = new Set(["canceled", "incomplete_expired"]);

/** Résilie l'abonnement s'il court encore. Un abonnement déjà terminé ou inconnu de Stripe
 * (`resource_missing`) ne bloque pas la suppression du compte. */
export async function cancelIfRunning(subscriptions: StripeSubscriptions, id: string): Promise<"canceled" | "already-ended"> {
  let status: string;
  try {
    ({ status } = await subscriptions.retrieve(id));
  } catch (err) {
    if ((err as { code?: string }).code === "resource_missing") return "already-ended";
    throw err;
  }
  if (ENDED_STATUSES.has(status)) return "already-ended";
  // Le commentaire dit au webhook que c'est la suppression du compte : pas d'e-mail « terminé ».
  await subscriptions.cancel(id, { cancellation_details: { comment: ACCOUNT_DELETED_COMMENT } });
  return "canceled";
}

export interface StripeCustomers {
  del(id: string): Promise<unknown>;
}

/** Supprime le client Stripe du compte : ses moyens de paiement enregistrés partent avec lui
 * (CGU § 2, confidentialité § 7 : rien ne reste après la suppression). Les factures déjà émises
 * restent chez Stripe (obligation comptable). Un client déjà absent ne bloque pas. */
export async function deleteCustomerIfAny(customers: StripeCustomers, id: string | null): Promise<"deleted" | "none"> {
  if (!id) return "none";
  try {
    await customers.del(id);
    return "deleted";
  } catch (err) {
    if ((err as { code?: string }).code === "resource_missing") return "none";
    throw err;
  }
}

/** La personne retape l'adresse de son compte (casse et espaces autour ignorés). */
export function confirmationMatches(typed: unknown, accountEmail: string | null | undefined): boolean {
  const norm = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
  const email = norm(accountEmail);
  return email.length > 0 && norm(typed) === email;
}

export interface DeleteTarget {
  userId: string;
  /** Adresse du compte, lue AVANT la suppression : l'e-mail de confirmation y part. */
  email: string | null;
  stripeSubscriptionId: string | null;
  stripeCustomerId: string | null;
  subscriptionStatus: string;
}

export interface DeleteDeps {
  /** null : Stripe n'est pas configuré ici (clé absente). */
  stripe: { subscriptions: StripeSubscriptions; customers: StripeCustomers } | null;
  bucket(name: string): StorageBucket & { remove(paths: string[]): Promise<{ error: { message: string } | null }> };
  /** Avant tout : la suppression par le propriétaire ouvre sa fenêtre (236) ; rien pour soi-même. */
  begin?(): Promise<void>;
  /** Données et compte (RPC 209 ou 236) ; lève en cas d'échec. */
  eraseData(): Promise<void>;
  sendMail(to: string, mail: Mail): Promise<boolean>;
  now?: Date;
}

export type DeleteStep = "begin" | "subscription" | "customer" | "files" | "data";
export type DeleteOutcome = { ok: true; mailed: boolean } | { ok: false; step: DeleteStep; status: number; message: string };

const failed = (step: DeleteStep, what: string, status = 500): DeleteOutcome => ({
  ok: false,
  step,
  status,
  message: `${what} Rien n'a été effacé de ton compte ; réessaie dans un moment, ou écris à ${CONTACT_EMAIL}.`,
});

/**
 * Suppression définitive. Ordre : abonnement résilié, client Stripe (et sa carte) supprimé,
 * fichiers effacés, puis données et compte (la RPC refuse s'il reste un fichier). Un échec arrête
 * tout avant la RPC : le compte reste ouvert et la suppression peut être relancée. L'e-mail part
 * après, à l'adresse lue avant ; un e-mail raté ne fait pas échouer la suppression.
 */
export async function deleteAccount(target: DeleteTarget, deps: DeleteDeps): Promise<DeleteOutcome> {
  if (deps.begin) {
    try {
      await deps.begin();
    } catch {
      return failed("begin", "La suppression n'a pas pu commencer.");
    }
  }
  if (target.stripeSubscriptionId && deps.stripe) {
    try {
      await cancelIfRunning(deps.stripe.subscriptions, target.stripeSubscriptionId);
    } catch {
      return failed("subscription", "Ton abonnement n'a pas pu être résilié.", 502);
    }
  } else if (target.stripeSubscriptionId && !ENDED_STATUSES.has(target.subscriptionStatus)) {
    // Stripe injoignable d'ici : on ne supprime pas un compte dont l'abonnement court peut-être.
    return failed("subscription", "La résiliation est indisponible pour l'instant.", 503);
  }
  if (target.stripeCustomerId && deps.stripe) {
    try {
      await deleteCustomerIfAny(deps.stripe.customers, target.stripeCustomerId);
    } catch {
      return failed("customer", "Ton moyen de paiement n'a pas pu être effacé.", 502);
    }
  }
  for (const name of ACCOUNT_BUCKETS) {
    const bucket = deps.bucket(name);
    try {
      const paths = await listFilesUnder(bucket, target.userId);
      for (let i = 0; i < paths.length; i += PAGE) {
        const { error } = await bucket.remove(paths.slice(i, i + PAGE));
        if (error) throw new Error(error.message);
      }
    } catch {
      return failed("files", "Tes fichiers n'ont pas pu être effacés.");
    }
  }
  try {
    await deps.eraseData();
  } catch {
    return failed("data", "Tes données n'ont pas pu être effacées.");
  }
  const mailed = target.email
    ? await deps.sendMail(target.email, accountMail("deleted", { date: todayFrench(deps.now) })).catch(() => false)
    : false;
  return { ok: true, mailed };
}
