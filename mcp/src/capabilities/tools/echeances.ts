import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { daysBetween, summaryLine, summaryOf } from "../../kairo/format.js";
import { upcomingDeadlines } from "../../kairo/queries.js";
import { opportunitySummary, PAYS_DESCRIPTION } from "../../kairo/schemas.js";

const echeanceItem = opportunitySummary.extend({
  echeance: z.string().describe("Date limite de candidature AAAA-MM-JJ."),
  jours_restants: z.number().int().describe("Jours calendaires d'ici l'échéance (0 = aujourd'hui)."),
});

export default defineTool({
  name: "echeances",
  title: "Échéances à venir",
  description:
    "Offres du compte dont la date limite de candidature tombe dans les N prochains jours, triées par échéance. Offres retirées exclues. " +
    "Seulement les dates limites d'offres : pas les entretiens ni les tests à venir.",
  input: z.object({
    jours: z
      .number()
      .int()
      .min(1)
      .max(365)
      .optional()
      .describe("Fenêtre en jours à partir d'aujourd'hui (défaut 14) : « cette semaine » → 7, « le mois qui vient » → 30."),
    pays: z.string().optional().describe(PAYS_DESCRIPTION),
    limite: z.number().int().min(1).max(100).optional().describe("Nombre d'offres au plus (défaut 50, max 100)."),
  }),
  output: z.object({ echeances: z.array(echeanceItem), total_renvoye: z.number().int() }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },

  async run(ctx, input) {
    const today = ctx.clock.today();
    const rows = await upcomingDeadlines(ctx.db, { jours: input.jours ?? 14, limite: input.limite ?? 50, today, pays: input.pays });
    const echeances = rows.map((row) => {
      // `deadline` n'est jamais null ici (filtré en base).
      const deadline = row.deadline as string;
      return { ...summaryOf(row), echeance: deadline, jours_restants: daysBetween(today, deadline) };
    });
    return { echeances, total_renvoye: echeances.length };
  },

  render(out) {
    if (out.echeances.length === 0) return "Aucune échéance dans la fenêtre demandée.";
    return out.echeances.map((o, i) => `${i + 1}. ${summaryLine(o, `J-${o.jours_restants}`)}`).join("\n");
  },
});
