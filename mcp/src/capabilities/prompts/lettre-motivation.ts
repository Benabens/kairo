import { z } from "zod";
import { definePrompt } from "../../core/capability.js";
import { bestOpportunities, searchOpportunities } from "../../kairo/queries.js";
import { COMPLETION_MAX, KAIRO_ICONS, offerMarkdown, RESOURCE_URI } from "../../kairo/ressources.js";
import { inline } from "../../kairo/tiers.js";
import { ambiguityText, embedded, markdownResource, offerArgLabel, profileResource, REGLES_KAIRO, resolveOffer, text } from "./_commun.js";

const LANGUES: Record<string, string> = { fr: "français", en: "anglais", de: "allemand", it: "italien", es: "espagnol" };

export default definePrompt({
  name: "lettre_motivation",
  title: "Lettre de motivation",
  description:
    "Brouillon de lettre de motivation pour une offre du compte, appuyé sur la fiche de l'offre et le profil de recherche Kairo " +
    "(sans rien inventer sur la personne : les manques sont signalés).",
  icons: KAIRO_ICONS,
  args: z.object({
    offre: z.string().min(1).max(300).describe("L'offre : « Entreprise — Intitulé » (complétion), quelques mots, ou son identifiant."),
    langue: z.string().max(20).optional().describe("Langue de la lettre (fr, en, de…). Par défaut : celle de l'annonce."),
  }),
  complete: {
    async offre(ctx, value) {
      // Saisie vide : les mieux notées ; sinon chaque mot dans le titre ou l'entreprise (règle du ⌘K).
      const rows = value.trim()
        ? await searchOpportunities(ctx.db, value, COMPLETION_MAX)
        : await bestOpportunities(ctx.db, { scoreMin: 0, limite: COMPLETION_MAX });
      return [...new Set(rows.map(offerArgLabel))];
    },
    langue: async (_ctx, value) => Object.keys(LANGUES).filter((l) => l.startsWith(value.trim().toLowerCase())),
  },

  async get(ctx, args) {
    const choice = await resolveOffer(ctx, args.offre);
    const langue = args.langue?.trim() ? (LANGUES[args.langue.trim().toLowerCase()] ?? args.langue.trim()) : null;
    if ("ambiguous" in choice) {
      return {
        description: "Lettre de motivation — offre à préciser",
        messages: [text(ambiguityText(choice.ambiguous, "d'écrire la lettre"))],
      };
    }
    const o = choice.offer;
    const consigne = [
      `Rédige un brouillon de lettre de motivation pour l'offre « ${inline(o.title)} » chez ${inline(o.company)} (fiche jointe).`,
      `Langue : ${langue ?? "celle de l'annonce (français si l'annonce n'a pas de texte)"}.`,
      "Appuie chaque argument sur un élément CITÉ : une exigence ou une phrase de l'annonce, et un élément du profil joint ou de ce",
      "que la personne t'a dit. Pas de formule creuse, pas de chiffre qui ne figure dans aucune source.",
      "Là où il faut une expérience ou un projet de la personne que tu n'as pas, écris « [à compléter : … ] » et liste ces manques",
      "à la fin, sous forme de questions courtes. Pas de bloc de coordonnées : la personne ajoute les siennes.",
      o.expired_at ? "Attention : l'annonce est marquée retirée dans Kairo — signale-le avant d'écrire." : "",
      "",
      REGLES_KAIRO,
    ]
      .filter((l) => l !== "")
      .join("\n");
    return {
      description: `Lettre de motivation — ${o.company}, ${o.title}`,
      messages: [
        text(consigne),
        embedded(markdownResource(RESOURCE_URI.offre(o.id), offerMarkdown(o))),
        embedded(await profileResource(ctx)),
      ],
    };
  },
});
