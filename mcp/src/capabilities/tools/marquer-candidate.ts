import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { annulationRef, annulationTexte, enregistrer, Journal } from "../../kairo/annulation.js";
import { assertWriteAccess, candidatureForOffer, createCandidature, isOwner, offerBrief, stableUuid } from "../../kairo/ecritures.js";
import { linkApplicationById, planManualStepFor, writeLink } from "../../kairo/rattachement.js";
import { confirmer, offerLabel, uuidArg } from "./_ecriture.js";

export default defineTool({
  name: "marquer_candidate",
  title: "Marquer une offre comme candidatée",
  description: "Crée la carte si besoin et la passe directement en Candidaté, en une confirmation. La date peut être passée.",
  input: z.object({
    offre_id: uuidArg("offre_id"),
    date: z.iso.date().optional().describe("Date de candidature AAAA-MM-JJ ; défaut : aujourd'hui."),
    source: z.string().trim().max(120).optional().describe("Origine factuelle indiquée par la personne (facultatif)."),
  }),
  output: z.object({
    statut: z.enum(["candidatee", "deja_candidatee", "refusee"]),
    candidature_id: z.string(),
    date: z.string(),
    message: z.string(),
    annulation: annulationRef,
  }),
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  async run(ctx, input) {
    const offer = await offerBrief(ctx.db, input.offre_id);
    if (!offer) throw new KairoError("introuvable", "Offre introuvable pour ce compte.");
    const day = input.date ?? ctx.clock.today();
    let app = await candidatureForOffer(ctx.db, input.offre_id);
    if (app?.status === "applied" && app.applied_at === day)
      return {
        statut: "deja_candidatee" as const,
        candidature_id: app.id,
        date: day,
        message: "Déjà marquée Candidaté à cette date.",
        annulation: null,
      };
    await assertWriteAccess(ctx.db);
    const label = offerLabel(offer);
    if (
      (await confirmer(ctx, `Marquer « ${label} » Candidaté le ${day} ?`, [
        { objet: label, avant: app ? app.status : "Hors Pipeline", apres: `Candidaté · ${day}` },
      ])) === "refuse"
    )
      return { statut: "refusee" as const, candidature_id: app?.id ?? "", date: day, message: "Rien n'a changé.", annulation: null };
    const journal = new Journal();
    const unite = journal.unite(label, "Candidaté", app?.status ?? "Hors Pipeline");
    if (!app) {
      const id = stableUuid(ctx.user.userId, "marquer_candidate", input.offre_id);
      const made = await createCandidature(ctx.db, { id, opportunityId: input.offre_id, status: "saved" });
      if (made.created) unite.ajout("application", made.id, { intacte: true });
      app = await candidatureForOffer(ctx.db, input.offre_id);
    }
    if (!app) throw new KairoError("indisponible", "La candidature créée n'a pas pu être relue.");
    const linked = await linkApplicationById(ctx.db, app.id);
    const plan = await planManualStepFor(ctx.db, {
      userId: ctx.user.userId,
      app: linked,
      step: "sent",
      day,
      owner: await isOwner(ctx.db),
      now: `${day}T12:00:00.000Z`,
    });
    await writeLink(ctx.db, { userId: ctx.user.userId, interviewId: "", link: null, app: linked, plan }, unite);
    return {
      statut: "candidatee" as const,
      candidature_id: app.id,
      date: day,
      message: `Marquée Candidaté le ${day}.`,
      annulation: await enregistrer(ctx, "marquer_candidate", journal),
    };
  },
  render: (out) => `${out.message}${annulationTexte(out.annulation)}`,
});
