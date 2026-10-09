/**
 * Suivi des erreurs — Sentry, côté SERVEUR uniquement (région UE).
 *
 * Choix (docs/OBSERVABILITY.md) : les journaux Vercel ne gardent rien assez longtemps
 * et n'alertent pas ; Sentry gratuit regroupe, garde 30 jours et envoie un e-mail.
 * Le navigateur ne charge PAS le SDK (poids, CSP inchangée, aucun traceur tiers côté
 * visiteur) : une erreur d'écran est postée à `/api/client-error`, qui la relaie d'ici.
 *
 * Sans `SENTRY_DSN`, tout est inerte : seules les lignes du journal structuré sortent.
 * Rien de personnel ne part : ni cookies, ni en-têtes, ni corps, ni paramètres d'URL,
 * ni e-mail — un compte n'est qu'un `userId`. Les réponses d'un dossier ne transitent
 * jamais par ici.
 */
import type { ErrorEvent } from "@sentry/nextjs";

export function sentryDsn(): string | undefined {
  return process.env.SENTRY_DSN?.trim() || undefined;
}

/** Retire d'un événement tout ce qui peut porter une donnée personnelle. */
export function scrubEvent(event: ErrorEvent): ErrorEvent {
  if (event.request) {
    const url = event.request.url?.split(/[?#]/)[0];
    event.request = { method: event.request.method, ...(url ? { url } : {}) };
  }
  if (event.user) event.user = event.user.id ? { id: event.user.id } : undefined;
  // Le SDK recopie le chemin COMPLET de la requête dans ce contexte (captureRequestError) :
  // sans cela `/capture?text=…` ou `/auth/confirm?token_hash=…` partiraient tels quels.
  const next = event.contexts?.nextjs;
  if (next && typeof next.request_path === "string") next.request_path = next.request_path.split(/[?#]/)[0];
  if (event.transaction) event.transaction = event.transaction.split(/[?#]/)[0];
  delete event.extra;
  delete event.server_name;
  event.breadcrumbs = event.breadcrumbs?.map(({ timestamp, category, level, type }) => ({ timestamp, category, level, type }));
  return event;
}

export function sentryOptions() {
  const dsn = sentryDsn();
  return {
    dsn,
    enabled: Boolean(dsn) && process.env.NODE_ENV === "production",
    environment: process.env.VERCEL_ENV ?? "development",
    release: process.env.VERCEL_GIT_COMMIT_SHA,
    // Erreurs seulement : ni traces de performance, ni profils, ni rejeu de session.
    tracesSampleRate: 0,
    sendDefaultPii: false,
    beforeSend: scrubEvent,
  };
}
