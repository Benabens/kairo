/**
 * « Candidater » côté client : empreinte du dossier (même algorithme que
 * scraper/apply/planner.py `dossier_hash`, revérifiée par apply_runner.py avant
 * tout envoi) et petites aides d'affichage. Aucune donnée sensible ne transite ici.
 */
import type { Application, Dossier, DossierField, Opportunity } from "./types";

/** Une offre Greenhouse (seul ATS de la phase 1). */
export function isGreenhouse(opp: Pick<Opportunity, "source" | "url">): boolean {
  return opp.source.startsWith("ats:greenhouse:") || /greenhouse\.io/i.test(opp.url);
}

/** sha256 des paires (clé, valeur) triées, hors champs sensibles et cachés — 24 hex. */
export async function dossierHash(d: Dossier): Promise<string> {
  const pairs = d.fields
    .filter((f) => f.kind !== "sensitive" && f.kind !== "hidden")
    .map((f): [string, DossierField["value"]] => [f.key, f.value])
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  // json.dumps(separators=(",", ":"), ensure_ascii=False) ≡ JSON.stringify compact.
  const raw = JSON.stringify(pairs);
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 24);
}

export const APPLY_STATUS_LABELS: Record<NonNullable<Application["applyStatus"]>, string> = {
  queued: "En file — à préparer (apply_plan.py)",
  drafted: "Brouillon — des champs requis manquent",
  ready: "Prêt à relire",
  approved: "Validé — prêt pour l'exécuteur local",
  submitting: "Envoi en cours",
  submitted: "Envoyée",
  failed: "Échec",
  needs_human: "Intervention nécessaire",
};

export const FLAG_LABELS: Record<NonNullable<DossierField["flag"]>, string> = {
  a_remplir: "à remplir par Ben",
  a_valider: "brouillon à valider",
  attestation: "attestation — à cocher toi-même",
  sensitive: "sensible — depuis le profil local à l'envoi",
  optionnel: "optionnel, vide",
};

/** Champs réellement visibles dans la relecture (les cachés ne disent rien à Ben). */
export function reviewFields(d: Dossier): DossierField[] {
  return d.fields.filter((f) => f.kind !== "hidden");
}
