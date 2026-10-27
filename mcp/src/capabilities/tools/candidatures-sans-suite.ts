import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { FOLLOW_UP_DAYS, readSansSuite } from "../../kairo/courrier.js";

export default defineTool({
  name: "candidatures_sans_suite",
  title: "Candidatures sans suite",
  description:
    "Candidatures envoyées (ou relancées, ou avec une réponse) qui n'ont plus de nouvelles depuis N jours — par défaut les " +
    `${FOLLOW_UP_DAYS} jours de la règle de relance de Kairo —, la plus ancienne d'abord, avec la date à partir de laquelle relancer. ` +
    "Kairo ne relance personne : c'est la personne qui écrit.",
  input: z.object({
    jours: z.number().int().min(1).max(365).optional().describe(`Jours sans nouvelles au moins (défaut ${FOLLOW_UP_DAYS}).`),
  }),
  output: z.object({
    seuil_jours: z.number().int(),
    candidatures: z.array(
      z.object({
        candidature_id: z.string(),
        entreprise: z.string(),
        titre: z.string(),
        statut: z.string(),
        envoyee_le: z.string().nullable(),
        dernier_signe_le: z.string().describe("Dernière étape datée, dernier contact ou envoi."),
        jours_sans_nouvelles: z.number().int(),
        relancer_depuis_le: z.string(),
        offre_id: z.string().nullable(),
      }),
    ),
  }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },

  async run(ctx, { jours }) {
    const seuil = jours ?? FOLLOW_UP_DAYS;
    return { seuil_jours: seuil, candidatures: await readSansSuite(ctx.db, ctx.clock.today(), seuil) };
  },

  render(out) {
    if (out.candidatures.length === 0) return `Aucune candidature sans nouvelles depuis ${out.seuil_jours} jours ou plus.`;
    return out.candidatures
      .map(
        (c, i) =>
          `${i + 1}. ${c.entreprise} — ${c.titre} — ${c.statut}${c.envoyee_le ? `, envoyée le ${c.envoyee_le}` : ""} — ` +
          `${c.jours_sans_nouvelles} jours sans nouvelles (dernier signe le ${c.dernier_signe_le}, relance possible depuis le ${c.relancer_depuis_le})` +
          ` · candidature ${c.candidature_id}${c.offre_id ? ` · offre ${c.offre_id}` : ""}`,
      )
      .join("\n");
  },
});
