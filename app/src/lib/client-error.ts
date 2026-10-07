/**
 * Erreur survenue dans le navigateur → `/api/client-error` (suivi côté serveur).
 * Envoi « au mieux » : jamais d'exception, jamais d'attente, rien de plus que le nom,
 * le message, la page (sans paramètres) et l'identifiant d'erreur de Next.
 */
export interface ClientErrorReport {
  name: string;
  message: string;
  path: string;
  digest?: string;
}

const cut = (value: unknown, max: number): string => String(value ?? "").slice(0, max);

/** Normalise un rapport reçu (ou construit) : chaînes bornées, chemin sans recherche. */
export function normalizeClientError(input: unknown): ClientErrorReport | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Record<string, unknown>;
  const message = cut(raw.message, 300).trim();
  if (!message) return null;
  const path = cut(raw.path, 200).split(/[?#]/)[0];
  const digest = cut(raw.digest, 40);
  return {
    name: cut(raw.name, 80) || "Error",
    message,
    path: path.startsWith("/") ? path : "/",
    ...(digest ? { digest } : {}),
  };
}

export function reportClientError(error: Error & { digest?: string }): void {
  try {
    const body = JSON.stringify(
      normalizeClientError({ name: error.name, message: error.message, path: window.location.pathname, digest: error.digest }),
    );
    if (body === "null") return;
    void fetch("/api/client-error", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // Signaler une erreur ne doit jamais en produire une autre.
  }
}
