import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { annulationRef, annulationTexte, enregistrer, Journal } from "../../kairo/annulation.js";
import { assertWriteAccess, candidatureForOffer, createCandidature, offerBrief, stableUuid } from "../../kairo/ecritures.js";
import { candidatureRef, confirmer, offerLabel, stepLabel, uuidArg } from "./_ecriture.js";

export default defineTool({
  name: "mettre_de_cote",
  title: "Mettre une offre de côté",
  description:
    "Écarte une offre du compte (elle sort de l'Inbox, comme le bouton « Ignorer » de l'app ; « Remettre dans l'Inbox » " +
    "l'annule depuis l'app). Seulement pour une offre pas encore suivie : une candidature du Pipeline se déplace avec " +
    "`changer_etape`. Demande d'abord la confirmation de la personne. Rend un jeton `annuler`.",
  input: z.object({
    offre_id: uuidArg("offre_id").describe("Identifiant de l'offre (rendu par `meilleures_offres`, `chercher`, `echeances`)."),
  }),
  output: z.object({
    statut: z.enum(["mise_de_cote", "deja_de_cote", "refusee"]).describe("refusee = la personne n'a pas confirmé : rien n'a été écrit."),
    candidature: candidatureRef.nullable(),
    message: z.string(),
    annulation: annulationRef,
  }),
  // Ne fait que créer une ligne « ignorée » pour une offre sans candidature : n'écrase rien.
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
    if (existing?.status === "ignored") {
      return {
        statut: "deja_de_cote" as const,
        candidature: ref(existing.id, existing.status),
        message: "Déjà mise de côté.",
        annulation: null,
      };
    }
    if (existing) {
      // Retirer une carte du Pipeline par ce biais la ferait disparaître sans trace : refusé, on oriente.
      throw new KairoError(
        "conflit",
        `Cette offre est déjà dans ton Pipeline (${stepLabel(existing.status)}) : pour la sortir, utilise changer_etape (Refusé, Sans nouvelles…).`,
      );
    }
    await assertWriteAccess(ctx.db);

    const label = offerLabel(offer);
    const decision = await confirmer(ctx, `Mettre « ${label} » de côté ? Elle sortira de ton Inbox.`, [
      { objet: label, avant: "dans ton Inbox", apres: "mise de côté" },
    ]);
    if (decision === "refuse") return { statut: "refusee" as const, candidature: null, message: "Rien n'a changé.", annulation: null };

    const saved = await createCandidature(ctx.db, {
      id: stableUuid(ctx.user.userId, "mettre_de_cote", offre_id),
      opportunityId: offre_id,
      status: "ignored",
    });
    const journal = new Journal();
    // Annuler = « Remettre dans l'Inbox » de l'app (la ligne « ignorée » part), si elle n'a pas bougé depuis.
    if (saved.created) journal.unite(label, "mise de côté", "dans ton Inbox").ajout("application", saved.id, { depuis: saved.updated_at });
    const annulation = await enregistrer(ctx, "mettre_de_cote", journal);
    ctx.log.info("écriture", { action: "mettre_de_cote", created: saved.created });
    if (!saved.created && saved.status !== "ignored") {
      // Une autre session l'a suivie entre la lecture et l'écriture : la sienne reste canonique.
      return {
        statut: "deja_de_cote" as const,
        candidature: ref(saved.id, saved.status),
        message: `Suivie entre-temps (${stepLabel(saved.status)}) : rien n'a été mis de côté.`,
        annulation: null,
      };
    }
    return {
      statut: saved.created ? ("mise_de_cote" as const) : ("deja_de_cote" as const),
      candidature: ref(saved.id, saved.status),
      message: saved.created ? "Mise de côté : elle ne remontera plus dans ton Inbox." : "Déjà mise de côté.",
      annulation,
    };
  },

  render(out) {
    const o = out.candidature?.offre;
    return `${o ? `${out.message} — ${o.entreprise} — ${o.titre}` : out.message}${annulationTexte(out.annulation)}`;
  },
});
