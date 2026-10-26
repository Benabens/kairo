import { z } from "zod";
import type { ResourceContents } from "../../core/capability.js";
import { definePrompt } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import {
  applicationMarkdown,
  type CompanyHistory,
  companyMarkdown,
  completeCompanies,
  completePostes,
  foldText,
  KAIRO_ICONS,
  offerMarkdown,
  RESOURCE_URI,
  readApplicationSheet,
  readCompanyHistory,
  readOffer,
} from "../../kairo/ressources.js";
import { searchWords } from "../../kairo/search-words.js";
import { inline } from "../../kairo/tiers.js";
import { embedded, markdownResource, profileResource, REGLES_KAIRO, text } from "./_commun.js";

/** Candidatures (et leurs offres) jointes au plus : assez pour citer, pas de quoi noyer le contexte. */
const JOINTES = 2;
const ENDED = new Set(["rejected", "ghosted", "offer"]);

export default definePrompt({
  name: "preparer_entretien",
  title: "Préparer un entretien",
  description:
    "Plan de préparation d'un entretien chez une entreprise : historique du compte chez elle, candidature et offre concernées, " +
    "rendez-vous notés, profil de recherche — cités depuis Kairo, rien d'inventé sur la personne.",
  icons: KAIRO_ICONS,
  args: z.object({
    entreprise: z.string().min(1).max(200).describe("Nom de l'entreprise (complétion : celles que tu suis dans Kairo)."),
    poste: z.string().max(300).optional().describe("Intitulé du poste, ou quelques mots (facultatif)."),
  }),
  complete: {
    entreprise: (ctx, value) => completeCompanies(ctx.db, ctx.log, value),
    poste: (ctx, value, context) => completePostes(ctx.db, context.entreprise, value),
  },

  async get(ctx, args) {
    const entreprise = args.entreprise.trim();
    const poste = args.poste?.trim() || null;
    let history: CompanyHistory | null = null;
    try {
      history = await readCompanyHistory(ctx.db, ctx.log, encodeURIComponent(entreprise), ctx.clock.today());
    } catch (err) {
      if (!(err instanceof KairoError && err.code === "introuvable")) throw err;
    }

    const attachments: ResourceContents[] = [];
    if (history) {
      attachments.push(markdownResource(RESOURCE_URI.entreprise(history.name), companyMarkdown(history)));
      const words = poste ? searchWords(poste) : [];
      const matching = history.applications.filter((a) => {
        const title = foldText(a.opportunity?.title ?? "");
        return words.every((w) => title.includes(foldText(w)));
      });
      // Sans poste : la candidature en cours la plus récente ; avec : celles dont l'intitulé contient ses mots.
      const chosen = (poste ? matching : matching.filter((a) => !ENDED.has(a.status))).slice(0, JOINTES);
      for (const a of chosen) {
        attachments.push(
          markdownResource(RESOURCE_URI.candidature(a.id), applicationMarkdown(await readApplicationSheet(ctx.db, ctx.log, a.id))),
        );
        try {
          const o = await readOffer(ctx.db, a.opportunity_id);
          attachments.push(markdownResource(RESOURCE_URI.offre(o.id), offerMarkdown(o)));
        } catch (err) {
          if (!(err instanceof KairoError && err.code === "introuvable")) throw err;
        }
      }
    }
    attachments.push(await profileResource(ctx));

    // Nom tiers (catalogue) ou saisi : une ligne, bornée, jamais une « phrase » de plus dans la consigne (audit S4).
    const nom = inline(history?.name ?? entreprise, 120);
    const consigne = [
      `Aide-moi à préparer mon entretien chez ${nom}${poste ? ` pour le poste « ${inline(poste, 160)} »` : ""}.`,
      history
        ? "Les ressources jointes disent ce que Kairo sait de mon historique chez eux, de la candidature, de l'offre et de mon profil."
        : `Kairo ne connaît aucune candidature, offre ni cible chez « ${nom} » pour mon compte : pars de ce que je te dirai, et du profil joint.`,
      "",
      "Produis, dans cet ordre :",
      "1. Ce qui est déjà acquis : étape atteinte, prochains rendez-vous (date, type, plateforme) — cités tels quels.",
      "2. Les tours probables et ce que chacun évalue, d'après l'annonce jointe (cite les exigences). Ce qui vient de ta",
      "   connaissance générale de l'entreprise est marqué « à vérifier », jamais présenté comme un fait de Kairo.",
      "3. Les questions probables, avec pour chacune l'élément de mon profil à mettre en avant — ou « [à compléter : … ] »",
      "   quand il te manque une expérience précise (ne l'invente pas).",
      "4. Trois questions à poser à l'interlocuteur, propres à cette offre.",
      "5. Un plan de révision court (jours restants avant le prochain rendez-vous s'il est connu).",
      "",
      REGLES_KAIRO,
    ].join("\n");
    return {
      description: `Préparer l'entretien — ${nom}${poste ? `, ${poste}` : ""}`,
      messages: [text(consigne), ...attachments.map(embedded)],
    };
  },
});
