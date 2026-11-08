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

/**
 * Ce que la file à candidater (migration 199, `kairo/file.ts`) ajoute à une offre : l'adresse directe
 * du formulaire, la plateforme, « compte requis », les candidatures déjà parties dans la firme, et la
 * règle de la firme — seulement avec sa phrase source. Partagé par `inbox` et `meilleures_offres`.
 */
export const queueFields = z.object({
  video_requise: z.boolean().describe("Un champ vidéo obligatoire a été réellement relevé dans le dossier."),
  non_eligible: z.object({ phrase: z.string() }).nullable().describe("Verdict de la même RPC et sa phrase ; null sinon."),
  apply_url: z
    .string()
    .nullable()
    .describe("Adresse DIRECTE du formulaire (jamais LinkedIn/Indeed quand une copie directe est connue) ; null : à trouver."),
  ats: z.string().nullable().describe("Plateforme de candidature (greenhouse, workday, oracle…) ; null : inconnue."),
  compte_requis: z
    .boolean()
    .describe("La plateforme demande un compte candidat (Workday, Oracle, iCIMS, Taleo, Eightfold) — une info, jamais un filtre."),
  deja_candidate_entreprise: z
    .object({ nb: z.number().int(), date: z.string().nullable(), statut: z.string(), dernier_poste: z.string() })
    .nullable()
    .describe("Candidatures déjà parties dans la même firme (nom + alias explicites) : nombre, date et statut de la dernière."),
  drapeau: z
    .object({
      type: z.enum(["interdit", "limite_atteinte", "attendre"]),
      texte: z.string(),
      phrase_source: z.string().nullable(),
      source_url: z.string().nullable(),
      jusqu_au: z.string().nullable(),
    })
    .nullable()
    .describe("Règle de la firme qui s'applique, TOUJOURS avec sa phrase source ; null : aucune règle connue, l'offre est candidatable."),
});
