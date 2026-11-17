/**
 * Suppression d'un compte (route `/api/account/delete`) : les deux étapes qui ne passent pas
 * par la RPC `kairo_delete_own_account` (migration 209). Dépendances injectées pour être
 * testées sans réseau.
 */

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
  cancel(id: string): Promise<unknown>;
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
  await subscriptions.cancel(id);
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
