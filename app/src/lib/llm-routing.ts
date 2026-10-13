/**
 * Routage LLM côté app — même règle que scraper/scoring/routing.py :
 * le propriétaire (ALLOWED_EMAIL) → « claude-cli » (abonnement, jamais facturé),
 * tout autre utilisateur → « sdk » (crédits API). L'app N'APPELLE JAMAIS un LLM
 * (Vercel n'a ni CLI ni clé) : elle enfile un `llm_job`, consommé par le worker
 * du backend correspondant (Mac de Ben pour claude-cli, serveur pour sdk).
 */
export type { LlmJobKind } from "./types";
/** Les deux backends d'IA ; un job sans IA (`rerank`) porte `none` et ne passe pas par ici. */
export type LlmBackend = "claude-cli" | "sdk";

export function backendFor(userEmail: string | null | undefined, ownerEmail: string): LlmBackend {
  const owner = ownerEmail.trim().toLowerCase();
  const email = (userEmail ?? "").trim().toLowerCase();
  return owner !== "" && email === owner ? "claude-cli" : "sdk";
}
