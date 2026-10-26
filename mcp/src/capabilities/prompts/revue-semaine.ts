import { z } from "zod";
import { definePrompt } from "../../core/capability.js";
import { KAIRO_ICONS, RESOURCE_URI, readWeek, weekMarkdown } from "../../kairo/ressources.js";
import { embedded, markdownResource, REGLES_KAIRO, text } from "./_commun.js";

export default definePrompt({
  name: "revue_semaine",
  title: "Revue de la semaine",
  description:
    "Revue hebdomadaire de la recherche : actions en retard, rendez-vous et échéances des 7 jours, offres qui ferment, Pipeline — " +
    "lus dans Kairo, puis trois priorités et les relances à faire.",
  icons: KAIRO_ICONS,
  args: z.object({}),

  async get(ctx) {
    const week = await readWeek(ctx.db, ctx.log, ctx.clock.today());
    const consigne = [
      `Fais ma revue de la semaine (du ${week.today} au ${week.until}) à partir de la ressource jointe, lue à l'instant dans Kairo.`,
      "",
      "1. En trois lignes : où j'en suis (candidatures en cours, ce qui a bougé, ce qui s'est terminé).",
      "2. Mes trois priorités de la semaine, chacune reliée à une ligne de la ressource (retard, rendez-vous, échéance).",
      "3. Les relances à envisager : candidatures envoyées sans contact récent — avec la date citée, sans en inventer.",
      "4. Les offres qui ferment bientôt et ne sont pas encore dans le Pipeline : à regarder ou à laisser, selon leur note Kairo",
      "   (citée telle quelle).",
      "Ne propose aucun message de relance complet sans que je le demande.",
      "",
      REGLES_KAIRO,
    ].join("\n");
    return {
      description: `Revue de la semaine — ${week.today}`,
      messages: [text(consigne), embedded(markdownResource(RESOURCE_URI.semaine, weekMarkdown(week)))],
    };
  },
});
