import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { INTERVIEW_KINDS, INTERVIEW_OUTCOMES, interviewLine, listInterviews } from "../../kairo/entretiens.js";
import { idTag } from "../../kairo/format.js";
import { PAS_ENCORE } from "../../kairo/lecture.js";
import { entretienResume } from "./_lecture.js";

export default defineTool({
  name: "entretiens",
  title: "Entretiens et tests passés",
  description:
    "Historique des entretiens et tests en ligne PASSÉS que la personne a notés dans Kairo (page Entretiens) : entreprise, type, " +
    "date, plateforme, résultat, ce qu'elle en retient, nombre d'exercices. Pas pour les rendez-vous À VENIR (les " +
    "candidatures à l'étape Entretien sont dans `suivi`) ; pour le détail des exercices d'un entretien, `entretien`.",
  input: z.object({
    entreprise: z.string().max(200).optional().describe("Nom de l'entreprise (égalité de nom normalisé)."),
    resultat: z
      .enum(INTERVIEW_OUTCOMES)
      .optional()
      .describe("pending = en attente, passed = réussi, rejected = refus, no_news, cancelled."),
    type: z.enum(INTERVIEW_KINDS).optional().describe("online_test = test en ligne / OA, technical, behavioral, case_study, final_round…"),
    depuis: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional()
      .describe("Seulement depuis cette date (AAAA-MM-JJ)."),
    limite: z.number().int().min(1).max(100).optional().describe("Nombre au plus (défaut 30)."),
  }),
  output: z.object({
    disponible: z.boolean().describe("false = la page Entretiens n'est pas encore ouverte sur ce compte."),
    entretiens: z.array(entretienResume),
    entreprises_notees: z
      .array(z.string())
      .describe("Rempli seulement quand le filtre entreprise ne trouve rien : les entreprises notées, nom exact."),
  }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },

  async run(ctx, input) {
    const rows = await listInterviews(ctx.db, { ...input, limite: input.limite ?? 30 });
    if (rows === null) return { disponible: false, entretiens: [], entreprises_notees: [] };
    const autres =
      rows.length === 0 && input.entreprise
        ? [...new Set(((await listInterviews(ctx.db, { limite: 100 })) ?? []).map((e) => e.entreprise))]
        : [];
    return { disponible: true, entretiens: rows, entreprises_notees: autres };
  },

  render(out) {
    if (!out.disponible) return PAS_ENCORE("Les entretiens");
    if (out.entretiens.length === 0) {
      return out.entreprises_notees.length > 0
        ? `Aucun entretien noté sous ce nom exact. Entreprises notées : ${out.entreprises_notees.join(", ")}.`
        : "Aucun entretien ni test noté dans Kairo pour ces filtres.";
    }
    return out.entretiens.map((e, i) => `${i + 1}. ${interviewLine(e)}${idTag(e.id)}`).join("\n");
  },
});
