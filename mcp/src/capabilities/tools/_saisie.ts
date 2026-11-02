/**
 * Aide commune aux outils de saisie dans la page Entretiens (`ajouter_entretien`,
 * `ajouter_exercices`, `ajouter_reponse`, `mettre_a_jour_entretien`) — fichier privé du dossier
 * (`_*.ts` : jamais chargé comme capacité).
 */
import { z } from "zod";
import { KIND_LABELS, OUTCOME_LABELS } from "../../kairo/saisie.js";
import { inline } from "../../kairo/tiers.js";

/** Les mots de la personne pour une valeur absente : jamais « inconnu » inventé. */
export const RIEN_INVENTE =
  "Ne remplis QUE ce que la personne a donné (message, fichier, collage, captures décrites) : un champ absent reste absent, " +
  "jamais déduit ni complété.";

export const CAPTURES_HORS_MCP =
  "Une capture d'écran (image PNG / JPEG / WebP que la personne a fournie) s'ajoute avec `ajouter_capture` ; elle n'est jamais " +
  "relue ni renvoyée par le MCP (elle se regarde dans l'app).";

/** « Susquehanna — Test en ligne du 2026-10-29 ». */
export function interviewLabel(i: { company: string; kind: string; held_on: string; title?: string | null }): string {
  const kind = KIND_LABELS[i.kind as keyof typeof KIND_LABELS] ?? "Entretien";
  return `${inline(i.company, 120)} — ${kind} du ${i.held_on}${i.title ? ` (${inline(i.title, 120)})` : ""}`;
}

export const outcomeLabel = (o: string): string => (OUTCOME_LABELS[o as keyof typeof OUTCOME_LABELS] ?? o).toLowerCase();

export const entretienSaisi = z.object({
  id: z.string().describe("Identifiant de l'entretien (pour `ajouter_exercices`, `mettre_a_jour_entretien`, `rattacher_entretien`)."),
  entreprise: z.string(),
  type: z.string(),
  date: z.string().describe("AAAA-MM-JJ"),
  intitule: z.string().nullable(),
});

export function entretienSaisiOf(i: { id: string; company: string; kind: string; held_on: string; title: string | null }) {
  return {
    id: i.id,
    entreprise: inline(i.company, 200),
    type: KIND_LABELS[i.kind as keyof typeof KIND_LABELS] ?? "Autre",
    date: i.held_on,
    intitule: i.title ? inline(i.title, 200) : null,
  };
}

/** Nombre de lignes d'un texte (code d'une réponse) — pour le dire sans le montrer. */
export const lineCount = (s: string): number => s.replace(/\n+$/, "").split("\n").length;
