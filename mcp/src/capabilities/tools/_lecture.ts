/**
 * Schémas de sortie partagés par les outils de lecture de la phase 5b (entretiens, leviers…) —
 * fichier privé du dossier (`_*.ts` : jamais chargé comme capacité).
 */
import { z } from "zod";

export const entretienResume = z.object({
  id: z.string().describe("Identifiant de l'entretien (pour l'outil `entretien`)."),
  entreprise: z.string(),
  poste: z.string().nullable(),
  intitule: z.string().nullable(),
  type: z.string().describe("Test en ligne, entretien technique, comportemental, étude de cas, dernier tour…"),
  date: z.string().describe("AAAA-MM-JJ"),
  plateforme: z.string().nullable(),
  langage: z.string().nullable(),
  duree_minutes: z.number().int().nullable(),
  resultat: z.string().describe("en attente, réussi, refus, sans nouvelles, annulé — noté par la personne."),
  retenu: z.string().nullable().describe("« Ce que j'en retiens », écrit par la personne."),
  exercices: z.number().int().describe("Nombre d'exercices notés."),
  candidature_id: z.string().nullable(),
});
