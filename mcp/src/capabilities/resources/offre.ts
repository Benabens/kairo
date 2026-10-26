import { z } from "zod";
import { defineResourceTemplate } from "../../core/capability.js";
import { bestOpportunities } from "../../kairo/queries.js";
import { completeOfferIds, KAIRO_ICONS, MARKDOWN, offerLine, offerMarkdown, RESOURCE_URI, readOffer } from "../../kairo/ressources.js";

/** Offres publiées dans `resources/list` : les mieux notées, ouvertes (≤ 50, § 13 C). */
const LISTED = 20;

export default defineResourceTemplate({
  uriTemplate: "kairo://offres/{id}",
  name: "offre",
  title: "Fiche d'une offre",
  description:
    "Fiche Markdown d'une offre du compte (même lecture que l'outil `offre`) : note Kairo et sa raison, échéance, lieu, statut, " +
    "éligibilité lue en base, texte de l'annonce (contenu tiers). `id` = identifiant de l'offre.",
  mimeType: MARKDOWN,
  icons: KAIRO_ICONS,
  annotations: { audience: ["assistant", "user"], priority: 0.6 },
  variables: z.object({ id: z.uuid().describe("Identifiant de l'offre.") }),
  // Note recalculée la nuit, offres mortes vérifiées par passes : 5 min suffit (brief § 13 C).
  cache: { ttlMs: 5 * 60_000, scope: "private" },
  complete: {
    id: (ctx, value) => completeOfferIds(ctx.db, value),
  },

  async list(ctx) {
    const rows = await bestOpportunities(ctx.db, { scoreMin: 0, limite: LISTED });
    return rows.map((o) => ({
      uri: RESOURCE_URI.offre(o.id),
      name: offerLine(o),
      title: offerLine(o),
      description: `Note ${o.score ?? "—"}${o.deadline ? ` · échéance ${o.deadline}` : ""}`,
    }));
  },

  async read(ctx, vars, uri) {
    const row = await readOffer(ctx.db, vars.id);
    return [{ uri, mimeType: MARKDOWN, text: offerMarkdown(row) }];
  },
});
