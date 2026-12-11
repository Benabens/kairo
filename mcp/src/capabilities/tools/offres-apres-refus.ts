import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { summaryLine } from "../../kairo/format.js";
import { REPOSTULER_MIN_SCORE, readRecandidatures } from "../../kairo/recandidature.js";
import { opportunitySummary } from "../../kairo/schemas.js";

export default defineTool({
  name: "offres_apres_refus",
  aliases: ["recandidater"],
  title: "List open offers at companies that turned me down",
  description:
    "Liste, pour les entreprises qui ont REFUSÉ la personne (candidature « Refusé »), leurs AUTRES offres ouvertes, pas encore " +
    `suivies, notées ${REPOSTULER_MIN_SCORE}+ pour elle (« Repostuler » de l'app), avec le délai de recandidature qu'elle a noté. ` +
    "Lecture seule, rien n'est envoyé : pour les ajouter à la Wishlist, `recandidater_wishlist`.",
  input: z.object({
    entreprise: z.string().max(200).optional().describe("Une entreprise (nom ou alias du Réseau) ; toutes celles qui ont refusé sinon."),
    note_min: z.number().int().min(1).max(100).optional().describe(`Note Kairo minimale des offres (défaut ${REPOSTULER_MIN_SCORE}).`),
    limite: z
      .number()
      .int()
      .min(1)
      .max(50)
      .optional()
      .describe(
        "Entreprises au plus (défaut 10), les plus récemment refusées d'abord ; sans `entreprise`, seulement celles qui ont une offre.",
      ),
    offres_par_entreprise: z.number().int().min(1).max(10).optional().describe("Offres au plus par entreprise (défaut 3)."),
  }),
  output: z.object({
    entreprises: z.array(
      z.object({
        entreprise: z.string(),
        refus: z.array(z.object({ candidature_id: z.string(), titre: z.string(), refuse_le: z.string().nullable() })),
        delai: z
          .object({
            mois: z.number().int(),
            note: z.string().nullable(),
            possible_des: z.string().nullable(),
            trop_tot: z.boolean().describe("Le délai noté par la personne n'est pas écoulé : à lui dire, jamais un blocage."),
          })
          .nullable()
          .describe("Délai noté par la personne ; null = aucun délai connu (ne pas en inventer)."),
        offres: z.array(opportunitySummary),
      }),
    ),
    limite_atteinte: z
      .boolean()
      .describe("D'autres entreprises qui ont refusé ont aussi des offres : relancer avec `limite` plus grand ou `entreprise`."),
    autres_refus: z
      .array(z.string())
      .describe("Rempli seulement quand le nom demandé ne correspond à aucune entreprise qui a refusé : leurs noms exacts."),
  }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },

  async run(ctx, input) {
    const rows = await readRecandidatures(ctx.db, ctx.clock.today(), {
      entreprise: input.entreprise,
      noteMin: input.note_min,
      limiteOffres: input.offres_par_entreprise ?? 3,
      maxEntreprises: input.limite ?? 10,
      avecOffresSeulement: !input.entreprise,
    });
    // Nom tapé court (« Squarepoint » pour « Squarepoint Capital ») : jamais une ressemblance, mais
    // les noms exacts des entreprises qui ont refusé, pour que le modèle relance avec le bon.
    const autres =
      rows.length === 0 && input.entreprise
        ? (await readRecandidatures(ctx.db, ctx.clock.today(), { limiteOffres: 0 })).map((e) => e.entreprise)
        : [];
    return { entreprises: rows.map(({ cles: _cles, ...e }) => e), limite_atteinte: rows.limiteAtteinte === true, autres_refus: autres };
  },

  render(out) {
    if (out.entreprises.length === 0) {
      return out.autres_refus.length > 0
        ? `Aucune entreprise de ce nom exact parmi celles qui t'ont refusé. Entreprises qui t'ont refusé : ${out.autres_refus.join(", ")} ` +
            "(relance `offres_apres_refus` avec le nom exact si c'est l'une d'elles)."
        : "Aucune offre à proposer chez les entreprises qui t'ont refusé (ou aucune candidature au statut « Refusé »).";
    }
    const suite = out.limite_atteinte
      ? "\n\n(D'autres entreprises qui t'ont refusé ont aussi des offres : relance avec `limite` plus grand ou une `entreprise`.)"
      : "";
    return out.entreprises
      .map((e) => {
        const refus = e.refus.map((r) => `${r.titre}${r.refuse_le ? ` (${r.refuse_le})` : ""}`).join(" ; ");
        const delai = e.delai
          ? e.delai.trop_tot
            ? `Délai noté : ${e.delai.mois} mois — recandidature possible dès le ${e.delai.possible_des} (trop tôt, à signaler, pas bloquant).`
            : `Délai noté : ${e.delai.mois} mois — écoulé.`
          : "Aucun délai de recandidature noté.";
        const offres = e.offres.length
          ? e.offres.map((o) => `  - ${summaryLine(o)}`).join("\n")
          : "  (aucune offre ouverte qui correspond)";
        return `## ${e.entreprise}\nRefus : ${refus}\n${delai}\n${offres}`;
      })
      .join("\n\n")
      .concat(suite);
  },
});
