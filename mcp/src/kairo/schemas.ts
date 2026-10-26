/**
 * Schémas Zod du domaine, partagés par plusieurs capacités (sortie des outils, ressources).
 * Ce fichier n'est PAS une capacité : il vit hors de `capabilities/` et n'est édité que pour un
 * fait du domaine (une colonne de plus), jamais pour brancher un outil.
 */
import { z } from "zod";

export const PAYS_DESCRIPTION =
  "Filtre sur le lieu : pays (FR/EN/code ISO, ex. Suisse, Switzerland, CH) ou ville, insensible à la casse et aux accents.";

/** Résumé d'une offre, commun aux listes (meilleures offres, échéances, recherche). Miroir de `format.summaryOf`. */
export const opportunitySummary = z.object({
  id: z.string().describe("Identifiant de l'offre (à passer à l'outil `offre`)."),
  titre: z.string(),
  entreprise: z.string(),
  lieu: z.string(),
  teletravail: z.boolean(),
  type: z.string().describe("Type d'offre, en français (Stage, Emploi, Bourse…)."),
  score: z.number().nullable().describe("Note du compte (0-100), telle que calculée par Kairo ; null = pas encore notée."),
  raison_score: z.string(),
  echeance: z.string().nullable().describe("Date limite de candidature AAAA-MM-JJ, ou null."),
  lien: z.string(),
});
