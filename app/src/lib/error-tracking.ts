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
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const TOKEN =
  /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*|\b(?:sk|rk|pk|whsec|re|ghp|gho|github_pat|sk-ant|sb_secret|sb_publishable)[-_][\w-]{12,}|\bya29\.[\w-]{12,}|\b1\/\/[\w-]{12,}|\bAIza[\w-]{20,}|[Bb]earer\s+[\w.~+/-]{12,}/g;
const PG_ROW = /Failing row contains[^\n]*|Key \(.*?\)=\(.*?\)|DETAIL:[\s\S]*/g;

/** Efface d'un texte d'erreur adresses e-mail, jetons et valeurs recopiées par Postgres
 * (mêmes règles que `scraper/ops_sentry.py` et `mcp/src/observability/error-tracking.ts`). */
export function scrubText(text: string): string {
  return text.replace(PG_ROW, "[valeurs]").replace(TOKEN, "[jeton]").replace(EMAIL, "[e-mail]");
}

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
  if (typeof event.message === "string") event.message = scrubText(event.message);
  for (const exc of event.exception?.values ?? []) {
    if (typeof exc.value === "string") exc.value = scrubText(exc.value);
  }
  event.breadcrumbs = event.breadcrumbs?.map(({ timestamp, category, level, type }) => ({ timestamp, category, level, type }));
  return event;
}

/** SHA git du déploiement : celui de Vercel (déploiement par Git), sinon celui que pose deploy.sh. */
export function releaseSha(): string | undefined {
  return process.env.VERCEL_GIT_COMMIT_SHA || process.env.KAIRO_RELEASE || undefined;
}

export function sentryOptions() {
  const dsn = sentryDsn();
  return {
    dsn,
    enabled: Boolean(dsn) && process.env.NODE_ENV === "production",
    environment: process.env.VERCEL_ENV ?? "development",
    release: releaseSha(),
    // Erreurs seulement : ni traces de performance, ni profils, ni rejeu de session.
    tracesSampleRate: 0,
    sendDefaultPii: false,
    // Sans cela, un captureMessage porte une pile synthétique et l'issue (donc l'objet de
    // l'e-mail) prend le nom de la fonction minifiée du haut de pile (« N.with ») au lieu du message.
    attachStacktrace: false,
    beforeSend: scrubEvent,
  };
}
