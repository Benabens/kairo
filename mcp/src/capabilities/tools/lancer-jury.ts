import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { findOffers, readJury, readOffer, startJury } from "../../kairo/cv.js";
import { assertWriteAccess } from "../../kairo/ecritures.js";
import { inline } from "../../kairo/tiers.js";
import { offerArg } from "./_cv.js";
import { confirmer } from "./_ecriture.js";

export default defineTool({
  name: "lancer_jury",
  title: "Mon CV : lancer le jury",
  description:
    "Lance le jury de trois lecteurs (Filtre ATS, Recruteur 10 secondes, Manager technique) sur le CV de base de la personne : sans " +
    "offre (contre ses cibles : intitulé recherché, mots-clés, entreprises rêve et cible), ou contre UNE offre — par `offre_id`, ou " +
    "par `recherche` (entreprise ou intitulé : d'abord ses candidatures suivies, puis le catalogue ; si plusieurs offres répondent, " +
    "la liste est rendue et rien n'est lancé). Une passe compte une fiche de son quota du mois ; relancer efface les décisions du jury " +
    "précédent. Demande la confirmation avant de lancer. Le résultat arrive en une à deux minutes : `resultat_jury`.",
  input: z.object({
    offre_id: offerArg,
    recherche: z.string().trim().min(2).max(120).optional().describe("À défaut d'`offre_id` : l'entreprise ou l'intitulé de l'offre."),
  }),
  output: z.object({
    statut: z.enum(["lance", "refusee", "plusieurs_offres"]),
    perimetre: z.string(),
    offre: z.object({ id: z.string(), titre: z.string(), entreprise: z.string() }).nullable(),
    offres_possibles: z.array(z.object({ id: z.string(), titre: z.string(), entreprise: z.string() })),
    message: z.string(),
  }),
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },

  async run(ctx, input) {
    let offerId = input.offre_id ?? null;
    if (!offerId && input.recherche) {
      const found = await findOffers(ctx.db, input.recherche);
      if (found.length === 0)
        throw new KairoError(
          "introuvable",
          `Aucune offre ne répond à « ${inline(input.recherche, 80)} » : essaie le nom de l'entreprise, ou passe \`offre_id\`.`,
        );
      if (found.length > 1) {
        const list = found.slice(0, 10).map((o) => ({ id: o.id, titre: inline(o.title, 200), entreprise: inline(o.company, 120) }));
        return {
          statut: "plusieurs_offres" as const,
          perimetre: "",
          offre: null,
          offres_possibles: list,
          message: `Plusieurs offres répondent à « ${inline(input.recherche, 80)} » : demande à la personne laquelle, puis rappelle avec son \`offre_id\`.`,
        };
      }
      offerId = found[0].id;
    }
    const offer = offerId ? await readOffer(ctx.db, offerId) : null;
    if (offerId && !offer) throw new KairoError("introuvable", "Cette offre n'est pas visible sur ton compte.");
    const perimetre = offer ? `${inline(offer.title)} · ${inline(offer.company)}` : "Tes cibles";
    const shown = offer ? { id: offer.id, titre: inline(offer.title, 200), entreprise: inline(offer.company, 120) } : null;
    const previous = await readJury(ctx.db, offerId).catch(() => null);
    await assertWriteAccess(ctx.db);
    const relaunch =
      previous && Object.keys(previous.adaptation.decisions).length ? " Les décisions du jury précédent seront effacées." : "";
    const question = `Lancer le jury sur ton CV (${offer ? `offre : ${perimetre}` : "sans offre, contre tes cibles"}) ? Une passe compte une fiche de ton quota du mois.${relaunch}`;
    if ((await confirmer(ctx, question)) === "refuse") {
      return {
        statut: "refusee" as const,
        perimetre,
        offre: shown,
        offres_possibles: [],
        message: "Tu n'as pas confirmé : le jury n'est pas lancé.",
      };
    }
    await startJury(ctx.db, offerId);
    ctx.log.info("écriture", { action: "lancer_jury", offre: Boolean(offerId) });
    return {
      statut: "lance" as const,
      perimetre,
      offre: shown,
      offres_possibles: [],
      message: `Jury lancé (${perimetre}). Il lit ton CV en une à deux minutes : relis le résultat avec \`resultat_jury\`${offerId ? ` (offre_id ${offerId})` : ""}.`,
    };
  },

  render(out) {
    if (out.statut === "plusieurs_offres")
      return [out.message, ...out.offres_possibles.map((o) => `- ${o.titre} · ${o.entreprise} (offre_id ${o.id})`)].join("\n");
    return out.message;
  },
});
