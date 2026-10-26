import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { addActivity, assertWriteAccess, candidatureForOffer, createCandidature, offerBrief, stableUuid } from "../../kairo/ecritures.js";
import { candidatureRef, confirmer, offerLabel, refuseExpired, stepLabel, uuidArg } from "./_ecriture.js";

export default defineTool({
  name: "ajouter_wishlist",
  title: "Ajouter à la Wishlist",
  description:
    "Ajoute une offre au Pipeline du compte, dans la colonne « Repéré » (Wishlist), comme le bouton « Suivre » de " +
    "l'app. Demande d'abord la confirmation de la personne. Sans effet si l'offre est déjà suivie. " +
    "N'envoie aucune candidature.",
  input: z.object({
    offre_id: uuidArg("offre_id").describe("Identifiant de l'offre (rendu par `meilleures_offres`, `chercher`, `echeances`)."),
  }),
  output: z.object({
    statut: z.enum(["ajoutee", "deja_suivie", "refusee"]).describe("refusee = la personne n'a pas confirmé : rien n'a été écrit."),
    candidature: candidatureRef.nullable(),
    message: z.string(),
  }),
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },

  async run(ctx, { offre_id }) {
    const offer = await offerBrief(ctx.db, offre_id);
    if (!offer) throw new KairoError("introuvable", "Offre introuvable pour ce compte.");
    const ref = (id: string, status: string) => ({
      id,
      etape: stepLabel(status),
      offre: { id: offer.id, titre: offer.title, entreprise: offer.company },
    });
    const existing = await candidatureForOffer(ctx.db, offre_id);
    if (existing) {
      return {
        statut: "deja_suivie" as const,
        candidature: ref(existing.id, existing.status),
        message: `Déjà dans ton Pipeline (${stepLabel(existing.status)}).`,
      };
    }
    refuseExpired(offer);
    await assertWriteAccess(ctx.db);

    const decision = await confirmer(ctx, `Ajouter « ${offerLabel(offer)} » à ta Wishlist Kairo (colonne Repéré) ?`);
    if (decision === "refuse") return { statut: "refusee" as const, candidature: null, message: "Rien n'a été ajouté." };

    // Id stable par (compte, offre) : un rejeu de la confirmation retombe sur la même candidature.
    const saved = await createCandidature(ctx.db, {
      id: stableUuid(ctx.user.userId, "ajouter_wishlist", offre_id),
      opportunityId: offre_id,
      status: "saved",
    });
    if (saved.created) {
      const score = offer.score === null ? "pas encore notée" : `note ${offer.score}`;
      await addActivity(ctx.db, {
        id: stableUuid(ctx.user.userId, "ajouter_wishlist:activity", saved.id),
        applicationId: saved.id,
        type: "status_change",
        content: `Ajouté à la Wishlist depuis un assistant (MCP) (${score}).`,
      });
    }
    ctx.log.info("écriture", { action: "ajouter_wishlist", created: saved.created });
    return {
      statut: saved.created ? ("ajoutee" as const) : ("deja_suivie" as const),
      candidature: ref(saved.id, saved.status),
      message: saved.created ? "Ajoutée à ta Wishlist." : `Déjà dans ton Pipeline (${stepLabel(saved.status)}).`,
    };
  },

  render(out) {
    const o = out.candidature?.offre;
    const id = out.candidature ? ` · candidature ${out.candidature.id}` : "";
    return `${o ? `${out.message} — ${o.entreprise} — ${o.titre}` : out.message}${id}`;
  },
});
