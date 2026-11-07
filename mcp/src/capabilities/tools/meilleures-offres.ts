import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { queueExtra, readQueue, withQueueStanding } from "../../kairo/file.js";
import { summaryLine, summaryOf } from "../../kairo/format.js";
import { KIND_VALUES, resolveKind } from "../../kairo/labels.js";
import { bestOpportunities } from "../../kairo/queries.js";
import { opportunitySummary, PAYS_DESCRIPTION, queueFields } from "../../kairo/schemas.js";

export default defineTool({
  name: "meilleures_offres",
  title: "Meilleures offres",
  description:
    "Les offres les mieux notées du compte connecté, triées par note (filtres : type, pays, entreprise, score minimum, limite) : la même file que l'Inbox et l'outil `inbox` " +
    "(offres vivantes sans candidature ; adresse directe du formulaire, « compte requis », candidatures déjà parties dans la firme, règle sourcée). Pour paginer, utilise `inbox`.",
  input: z.object({
    type: z
      .string()
      .optional()
      .describe(`Filtre par type d'offre (FR ou EN) : ${KIND_VALUES.join(", ")}, ou leurs noms français (stage, emploi, bourse…).`),
    pays: z.string().optional().describe(PAYS_DESCRIPTION),
    entreprise: z.string().optional().describe("Filtre texte sur le nom de l'entreprise (insensible à la casse)."),
    score_min: z
      .number()
      .int()
      .min(0)
      .max(100)
      .optional()
      .describe("Score minimum (0-100). Par défaut 1 : écarte les offres jamais notées ou écartées par les règles."),
    limite: z
      .number()
      .int()
      .min(1)
      .max(100)
      .optional()
      .describe("Nombre d'offres au plus (défaut 20, max 100). Mets le nombre demandé : « top 5 » → 5, « la meilleure » → 1."),
    inclure_ignorees: z.boolean().optional().describe("Défaut false : écarte les offres mises de côté. true : les inclut."),
  }),
  output: z.object({ offres: z.array(opportunitySummary.extend(queueFields.partial().shape)), total_renvoye: z.number().int() }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },

  async run(ctx, input) {
    let kind: string | undefined;
    if (input.type) {
      const resolved = resolveKind(input.type);
      if (!resolved) {
        throw new KairoError(
          "entree_invalide",
          `Type d'offre inconnu : « ${input.type} » (attendu : ${KIND_VALUES.join(", ")}, ou leur nom français).`,
        );
      }
      kind = resolved;
    }
    const filters = { kind, pays: input.pays, entreprise: input.entreprise, scoreMin: input.score_min ?? 1, limite: input.limite ?? 20 };
    // La file de l'Inbox (199) ; une base qui ne l'a pas encore : la lecture d'avant.
    const page = await readQueue(ctx.db, { ...filters, inclureDejaCandidate: true });
    if (input.inclure_ignorees) {
      const rows = await bestOpportunities(ctx.db, { ...filters, inclureIgnorees: true, excludeTracked: true });
      const offres = page.disponible ? await withQueueStanding(ctx.db, rows) : rows.map(summaryOf);
      return { offres, total_renvoye: offres.length };
    }
    if (page.disponible) return { offres: page.items, total_renvoye: page.items.length };
    const offres = (
      await bestOpportunities(ctx.db, { ...filters, inclureIgnorees: input.inclure_ignorees ?? false, excludeTracked: true })
    ).map(summaryOf);
    return { offres, total_renvoye: offres.length };
  },

  render(out) {
    if (out.offres.length === 0) return "Aucune offre ne correspond à ces filtres.";
    return out.offres
      .map((o, i) => `${i + 1}. ${summaryLine(o, "apply_url" in o ? queueExtra(o as Parameters<typeof queueExtra>[0]) : undefined)}`)
      .join("\n");
  },
});
