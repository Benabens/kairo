import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { annulationRef, annulationTexte, enregistrer, Journal } from "../../kairo/annulation.js";
import { addActivity, assertWriteAccess, candidatureForOffer, createCandidature, offerBrief, stableUuid } from "../../kairo/ecritures.js";
import { readRecandidatures } from "../../kairo/recandidature.js";
import { companyKey } from "../../kairo/ressources.js";
import { inline } from "../../kairo/tiers.js";
import { candidatureRef, confirmer, offerLabel, refuseExpired, stepLabel, uuidArg } from "./_ecriture.js";

export default defineTool({
  name: "recandidater_wishlist",
  title: "Recandidater : ajouter à la Wishlist",
  description:
    "Ajoute à la Wishlist (colonne « Repéré ») une ou plusieurs offres d'une entreprise qui a refusé la personne — les ids " +
    "rendus par `offres_apres_refus`. Une seule confirmation pour le lot, qui rappelle le délai de recandidature noté s'il n'est pas " +
    "écoulé. Sans effet sur une offre déjà suivie. N'envoie aucune candidature et ne prépare aucun dossier " +
    "(`preparer_candidature` seulement si la personne le demande). Rend un jeton `annuler` pour tout le lot.",
  input: z.object({
    offre_ids: z
      .array(uuidArg("offre_ids"))
      .min(1)
      .max(10)
      .describe("Identifiants des offres (rendus par `offres_apres_refus`), 10 au plus."),
  }),
  output: z.object({
    statut: z.enum(["ajoutees", "deja_suivies", "refusee"]).describe("refusee = la personne n'a pas confirmé : rien n'a été écrit."),
    ajoutees: z.array(candidatureRef),
    deja_suivies: z.array(candidatureRef),
    message: z.string(),
    annulation: annulationRef,
  }),
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },

  async run(ctx, { offre_ids }) {
    const ids = [...new Set(offre_ids.map((i) => i.toLowerCase()))];
    const refused = await readRecandidatures(ctx.db, ctx.clock.today(), { noteMin: 1, limiteOffres: 0 });
    const offers = [];
    const already = [];
    for (const id of ids) {
      const offer = await offerBrief(ctx.db, id);
      if (!offer) throw new KairoError("introuvable", "Offre introuvable pour ce compte.");
      const company = refused.find((e) => e.cles.includes(companyKey(offer.company)));
      if (!company) {
        throw new KairoError(
          "entree_invalide",
          `« ${offerLabel(offer)} » n'est pas chez une entreprise qui t'a refusé : utilise ajouter_wishlist pour cette offre.`,
        );
      }
      const existing = await candidatureForOffer(ctx.db, id);
      if (existing) {
        already.push({
          id: existing.id,
          etape: stepLabel(existing.status),
          offre: { id: offer.id, titre: offer.title, entreprise: offer.company },
        });
        continue;
      }
      refuseExpired(offer);
      offers.push({ offer, company });
    }
    if (offers.length === 0) {
      return {
        statut: "deja_suivies" as const,
        ajoutees: [],
        deja_suivies: already,
        message: "Toutes ces offres sont déjà dans ton Pipeline.",
        annulation: null,
      };
    }
    await assertWriteAccess(ctx.db);

    const early = [...new Map(offers.filter((o) => o.company.delai?.trop_tot).map((o) => [o.company.entreprise, o.company])).values()];
    const warning = early.length
      ? ` Attention : délai que tu as noté pas encore écoulé chez ${early.map((c) => `${c.entreprise} (possible dès le ${c.delai?.possible_des})`).join(", ")}.`
      : "";
    const list = offers.map((o) => `« ${offerLabel(o.offer)} »`).join(", ");
    const decision = await confirmer(
      ctx,
      `Ajouter à ta Wishlist Kairo (colonne Repéré) : ${list} ?${warning}`,
      offers.map((o) => ({ objet: offerLabel(o.offer), avant: "pas dans ton Pipeline", apres: "Repéré (Wishlist)" })),
    );
    if (decision === "refuse")
      return {
        statut: "refusee" as const,
        ajoutees: [],
        deja_suivies: already,
        message: "Tu n'as pas confirmé : rien n'a été ajouté à ta Wishlist.",
        annulation: null,
      };

    const added = [];
    const journal = new Journal();
    for (const { offer } of offers) {
      const saved = await createCandidature(ctx.db, {
        id: stableUuid(ctx.user.userId, "ajouter_wishlist", offer.id),
        opportunityId: offer.id,
        status: "saved",
      });
      const ref = { id: saved.id, etape: stepLabel(saved.status), offre: { id: offer.id, titre: offer.title, entreprise: offer.company } };
      if (!saved.created) {
        already.push(ref);
        continue;
      }
      const unite = journal.unite(offerLabel(offer), "Repéré (Wishlist)", "pas dans ton Pipeline");
      unite.ajout("application", saved.id, { depuis: saved.updated_at, intacte: true });
      const content = `Ajouté à la Wishlist depuis un assistant (MCP) : recandidature après un refus (${offer.score === null ? "pas encore notée" : `note ${offer.score}`}).`;
      const activityId = stableUuid(ctx.user.userId, "recandidater_wishlist:activity", saved.id);
      if (await addActivity(ctx.db, { id: activityId, applicationId: saved.id, type: "status_change", content })) {
        unite.ajout("activity", activityId, { ecrit: { type: "status_change", content } });
      }
      added.push(ref);
    }
    const annulation = await enregistrer(ctx, "recandidater_wishlist", journal);
    ctx.log.info("écriture", { action: "recandidater_wishlist", created: added.length });
    return {
      statut: added.length > 0 ? ("ajoutees" as const) : ("deja_suivies" as const),
      ajoutees: added,
      deja_suivies: already,
      message:
        added.length > 0
          ? `${added.length} offre${added.length > 1 ? "s" : ""} ajoutée${added.length > 1 ? "s" : ""} à ta Wishlist.`
          : "Déjà dans ton Pipeline.",
      annulation,
    };
  },

  render(out) {
    const line = (c: z.infer<typeof candidatureRef>) =>
      `- ${c.offre ? `${inline(c.offre.entreprise)} — ${inline(c.offre.titre)}` : "(offre)"} — ${c.etape} · candidature ${c.id}`;
    const parts = [`${out.message}${annulationTexte(out.annulation)}`];
    if (out.ajoutees.length) parts.push("Ajoutées :", ...out.ajoutees.map(line));
    if (out.deja_suivies.length) parts.push("Déjà suivies :", ...out.deja_suivies.map(line));
    return parts.join("\n");
  },
});
