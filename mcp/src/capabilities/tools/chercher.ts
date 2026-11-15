import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { summaryLine, summaryOf } from "../../kairo/format.js";
import { searchOpportunities } from "../../kairo/queries.js";
import { opportunitySummary, PAYS_DESCRIPTION } from "../../kairo/schemas.js";

export default defineTool({
  name: "chercher",
  title: "Recherche libre",
  description:
    "Recherche texte libre sur les offres du compte (titre, entreprise), retirées et écartées comprises, triées par note. " +
    "Pour la file des prochaines offres à candidater, `inbox` (elle exclut les offres déjà suivies ou retirées).",
  input: z.object({
    texte: z.string().min(2).max(200).describe("Texte libre — chaque mot doit apparaître dans le titre ou l'entreprise."),
    pays: z.string().max(100).optional().describe(PAYS_DESCRIPTION),
    limite: z.number().int().min(1).max(100).optional().describe("Nombre de résultats au plus (défaut 20, max 100)."),
  }),
  output: z.object({ resultats: z.array(opportunitySummary), total_renvoye: z.number().int() }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },

  async run(ctx, input) {
    const rows = await searchOpportunities(ctx.db, input.texte, input.limite ?? 20, input.pays);
    const resultats = rows.map(summaryOf);
    return { resultats, total_renvoye: resultats.length };
  },

  render(out) {
    if (out.resultats.length === 0) return "Aucun résultat.";
    return out.resultats.map((o, i) => `${i + 1}. ${summaryLine(o)}`).join("\n");
  },
});
