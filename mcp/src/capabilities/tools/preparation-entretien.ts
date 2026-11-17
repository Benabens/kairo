import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { ajoutsMarkdown, preparationMarkdown, prepCompanyNames, readPreparation, readPrepEntries, slugKey } from "../../kairo/prep.js";
import { RESOURCE_URI } from "../../kairo/ressources.js";
import { inline } from "../../kairo/tiers.js";

const fiabilite = z.enum(["officiel", "retours de candidats"]);
const fait = z.object({
  texte: z.string(),
  fiabilite,
  sources: z.array(z.object({ libelle: z.string(), url: z.string(), lu_le: z.string(), citation: z.string().nullable() })),
});

export default defineTool({
  name: "preparation_entretien",
  title: "Préparation d'entretien par entreprise",
  description:
    "Fiche de préparation du catalogue Kairo pour une entreprise : son processus tour par tour (test en ligne, entretiens…), " +
    "chaque tour et chaque fait marqué « officiel » (source officielle datée) ou « retours de candidats » (non officiel), les " +
    "exercices d'entraînement, les ressources, le plan suggéré — et, pour le compte, les tours déjà passés et son plan. " +
    "Les tours non officiels ne doivent jamais être présentés comme confirmés. `mes_ajouts` = ce que la personne (ou son IA, " +
    "outil `noter_preparation`) a ajouté elle-même, privé, avec sa propre fiabilité : jamais présenté comme le catalogue de Kairo.",
  input: z.object({
    entreprise: z.string().min(1).max(200).describe("Nom de l'entreprise (ex. Millennium, Jane Street, Optiver)."),
    tour: z.string().max(100).optional().describe("Mots du tour voulu (ex. « test en ligne », « superday ») ; tous sinon."),
  }),
  output: z.object({
    couverte: z.boolean().describe("false = le catalogue n'a pas de fiche pour cette entreprise."),
    entreprises_couvertes: z.array(z.string()).describe("Rempli seulement quand l'entreprise n'est pas couverte."),
    entreprise: z.string(),
    cle: z.string().describe("Clé de l'entreprise dans le catalogue."),
    categorie: z.object({ nom: z.string(), definition: z.string() }).nullable(),
    fiche_propre: z.boolean(),
    resume: z.string().nullable(),
    periode: fait.nullable(),
    bon_a_savoir: z.array(fait),
    tours: z.array(
      z.object({
        cle: z.string(),
        titre: z.string(),
        type: z.string(),
        fiabilite: fiabilite.describe("Fiabilité de l'existence du tour lui-même."),
        resume: z.string(),
        optionnel: z.boolean(),
        faits_officiels: z.array(fait),
        retours_candidats: z.array(fait),
        passe_le: z.string().nullable().describe("Date d'un entretien du compte rattaché à ce tour, sinon null."),
        exercices: z.array(z.string()),
      }),
    ),
    ressources: z.array(z.object({ titre: z.string(), url: z.string(), fiabilite, note: z.string().nullable() })),
    exercices: z.array(
      z.object({
        cle: z.string(),
        titre: z.string(),
        difficulte: z.string(),
        resume: z.string(),
        consigne: z.string(),
        regles: z.array(z.string()),
        signature: z.string(),
        temps_limite_minutes: z.number().int(),
      }),
    ),
    plan_suggere: z.array(z.object({ texte: z.string(), par_semaine: z.number().int() })),
    mon_plan: z
      .object({ rappel_le: z.string().nullable(), lignes: z.array(z.object({ texte: z.string(), par_semaine: z.number().int() })) })
      .nullable(),
    ressource: z.string().nullable(),
    mes_ajouts: z
      .array(
        z.object({
          id: z.string(),
          tour: z.string(),
          cle_tour: z.string(),
          type: z.string(),
          resume: z.string(),
          fiabilite,
          source: z
            .object({ libelle: z.string().nullable(), url: z.string(), lu_le: z.string().nullable(), citation: z.string().nullable() })
            .nullable(),
          tour_du_catalogue: z.boolean().describe("true = complète un tour de la fiche ; false = un tour que la fiche n'a pas."),
          ajoute_le: z.string(),
        }),
      )
      .describe("Ajouts privés du compte pour cette entreprise (221), à part du catalogue."),
  }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },

  async run(ctx, { entreprise, tour }) {
    const p = await readPreparation(ctx.db, entreprise, tour);
    if (!p) {
      return {
        couverte: false,
        entreprises_couvertes: prepCompanyNames(),
        entreprise: inline(entreprise, 120),
        cle: "",
        categorie: null,
        fiche_propre: false,
        resume: null,
        periode: null,
        bon_a_savoir: [],
        tours: [],
        ressources: [],
        exercices: [],
        plan_suggere: [],
        mon_plan: null,
        ressource: null,
        mes_ajouts: await readPrepEntries(ctx.db, slugKey(entreprise)),
      };
    }
    return { couverte: true, entreprises_couvertes: [], ...p, ressource: RESOURCE_URI.preparation(p.entreprise) };
  },

  render(out) {
    if (!out.couverte) {
      const head =
        `Le catalogue de préparation de Kairo n'a pas de fiche pour « ${out.entreprise} ». Entreprises couvertes : ` +
        `${out.entreprises_couvertes.join(", ")}. Ne présente aucun processus de recrutement comme venant de Kairo ; ` +
        "l'outil `entretiens` dit ce que la personne a déjà noté chez cette entreprise.";
      return out.mes_ajouts.length ? [head, "", ...ajoutsMarkdown(out.mes_ajouts)].join("\n").trimEnd() : head;
    }
    return preparationMarkdown({ ...out, categorie: out.categorie ?? { nom: "", definition: "" } });
  },
});
