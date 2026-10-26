import { defineResource } from "../../core/capability.js";
import { KAIRO_ICONS, MARKDOWN, RESOURCE_URI, readWeek, weekMarkdown } from "../../kairo/ressources.js";

export default defineResource({
  uri: RESOURCE_URI.semaine,
  name: "semaine",
  title: "Ta semaine",
  description:
    "Vue de la semaine du compte Kairo : actions en retard, rendez-vous et échéances des 7 prochains jours, offres dont la candidature ferme, " +
    "candidatures en cours, candidatures terminées cette semaine.",
  mimeType: MARKDOWN,
  icons: KAIRO_ICONS,
  annotations: { audience: ["assistant", "user"], priority: 0.9 },
  // Bouge dès qu'une carte change de colonne : 1 min.
  cache: { ttlMs: 60_000, scope: "private" },

  async read(ctx) {
    const week = await readWeek(ctx.db, ctx.log, ctx.clock.today());
    return [{ uri: RESOURCE_URI.semaine, mimeType: MARKDOWN, text: weekMarkdown(week) }];
  },
});
