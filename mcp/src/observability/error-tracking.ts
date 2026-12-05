/**
 * Suivi des erreurs du serveur HTTP (`kairo-mcp`, Railway) : Sentry, projet `kairo-mcp` (UE).
 * Sans `SENTRY_DSN`, tout est inerte (stdio de Ben, tests, CI).
 *
 * Ce qui part : chaque ligne `error` du journal (message + champs scalaires, déjà sans contenu
 * par la règle du logger) et les exceptions non rattrapées. Ce qui ne part jamais : requête,
 * en-têtes, jeton, compte, arguments d'outil, variables locales, lignes de source ; les adresses
 * e-mail, jetons et paramètres d'URL sont effacés de tout texte (docs/OBSERVABILITY.md).
 *
 * Pas d'OpenTelemetry de Sentry (`skipOpenTelemetrySetup`) ni d'intégration par défaut : le
 * serveur a ses propres traces (`tracing.ts`), Sentry ne sert qu'aux erreurs.
 */
import * as Sentry from "@sentry/node";
import type { LogFields, LogSink } from "./logger.js";

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const TOKEN =
  /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*|\b(?:sk|rk|pk|whsec|re|ghp|gho|github_pat|sk-ant)[-_][\w-]{12,}|[Bb]earer\s+[\w.~+/-]{12,}/g;
const QUERY = /(https?:\/\/[^\s?#"']+)\?[^\s"']*/g;

let ready = false;

/** Efface d'un texte les adresses e-mail, les jetons et les paramètres d'URL. */
export function scrubText(text: string): string {
  return text.replace(QUERY, "$1").replace(TOKEN, "[jeton]").replace(EMAIL, "[e-mail]");
}

/** Retire d'un événement tout ce qui peut porter une donnée personnelle. */
export function scrubEvent<E extends Sentry.ErrorEvent>(event: E): E {
  delete event.request;
  delete event.user;
  delete event.extra;
  delete event.server_name;
  delete event.modules;
  if (event.contexts) {
    const { runtime, os } = event.contexts;
    event.contexts = { ...(runtime ? { runtime } : {}), ...(os ? { os } : {}) };
  }
  if (typeof event.message === "string") event.message = scrubText(event.message);
  for (const exc of event.exception?.values ?? []) {
    if (typeof exc.value === "string") exc.value = scrubText(exc.value);
    for (const frame of exc.stacktrace?.frames ?? []) {
      delete frame.vars;
      delete frame.pre_context;
      delete frame.context_line;
      delete frame.post_context;
    }
  }
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs.map(({ timestamp, category, level, type }) => ({
      timestamp,
      category,
      level,
      type,
    }));
  }
  if (event.tags) {
    event.tags = Object.fromEntries(Object.entries(event.tags).map(([k, v]) => [k, typeof v === "string" ? scrubText(v) : v]));
  }
  return event;
}

export function initErrorTracking(
  service: string,
  env: NodeJS.ProcessEnv = process.env,
  testing: Pick<Sentry.NodeOptions, "transport"> = {},
): boolean {
  const dsn = env.SENTRY_DSN?.trim();
  if (!dsn) return false;
  Sentry.init({
    dsn,
    environment: env.RAILWAY_ENVIRONMENT_NAME || "production",
    release: env.RAILWAY_GIT_COMMIT_SHA || undefined,
    serverName: service,
    sendDefaultPii: false,
    tracesSampleRate: 0,
    skipOpenTelemetrySetup: true,
    defaultIntegrations: false,
    integrations: [
      Sentry.onUncaughtExceptionIntegration(),
      Sentry.onUnhandledRejectionIntegration({ mode: "warn" }),
      Sentry.linkedErrorsIntegration(),
      Sentry.dedupeIntegration(),
    ],
    maxBreadcrumbs: 0,
    beforeSend: scrubEvent,
    ...testing,
  });
  Sentry.setTag("service", service);
  ready = true;
  return true;
}

/** Une ligne `error` du journal → un événement Sentry groupé par message (pas par valeur). */
export function reportLogLine(line: string): void {
  if (!ready) return;
  let parsed: { level?: string; msg?: string } & LogFields;
  try {
    parsed = JSON.parse(line);
  } catch {
    return;
  }
  if (parsed.level !== "error" || typeof parsed.msg !== "string") return;
  const { msg, level: _level, ts: _ts, ...fields } = parsed;
  Sentry.withScope((scope) => {
    scope.setFingerprint(["log", msg]);
    for (const [key, value] of Object.entries(fields)) {
      if (value !== null && value !== undefined) scope.setTag(key, scrubText(String(value)).slice(0, 200));
    }
    Sentry.captureMessage(scrubText(msg), "error");
  });
}

/** Le sink du journal HTTP : stderr comme avant, et les erreurs vers Sentry. */
export function teeSink(write: LogSink = (line) => process.stderr.write(`${line}\n`)): LogSink {
  return (line) => {
    write(line);
    reportLogLine(line);
  };
}

export function captureFatal(err: unknown): void {
  if (ready) Sentry.captureException(err);
}

export async function flushErrors(timeoutMs = 2000): Promise<void> {
  if (ready) await Sentry.flush(timeoutMs);
}

/** Pour les tests : remet le module à l'état initial. */
export async function closeErrorTracking(): Promise<void> {
  if (ready) await Sentry.close(1000);
  ready = false;
}
