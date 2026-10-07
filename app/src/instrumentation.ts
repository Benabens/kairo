/**
 * Démarrage du serveur : branche le suivi des erreurs (lib/error-tracking.ts) et
 * journalise chaque erreur de requête non rattrapée, que Sentry soit configuré ou non.
 */
import * as Sentry from "@sentry/nextjs";
import type { Instrumentation } from "next";
import { sentryOptions } from "@/lib/error-tracking";
import { errorSummary, logEvent } from "@/lib/log";

export function register(): void {
  Sentry.init(sentryOptions());
}

export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  logEvent("error", "request.error", {
    path: request.path.split("?")[0],
    method: request.method,
    route: context.routePath,
    kind: context.routeType,
    digest: (error as { digest?: string }).digest,
    error: errorSummary(error),
  });
  Sentry.captureRequestError(error, request, context);
};
