import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { annulationRef, annulationTexte, enregistrer, Journal } from "../../kairo/annulation.js";
import { assertWriteAccess } from "../../kairo/ecritures.js";
import { interviewById, isInterviewKind, STEP_LABELS, stepNotedOn, stepOfKind, writeUnlink } from "../../kairo/rattachement.js";
import { candidatureRef, confirmer, offerLabel, uuidArg } from "./_ecriture.js";
import { candidatureOf, entretienLabel, entretienOf, entretienRef, linkedApplication } from "./_entretiens.js";

export default defineTool({
  name: "detacher_entretien",
  title: "Détacher un entretien de sa candidature",
  description:
    "Retire le lien entre un entretien noté dans Kairo et sa candidature, comme « Candidature : Aucune » dans sa fiche. Comme " +
    "dans l'app, l'étape déjà ajoutée au parcours de la candidature y reste et la carte garde sa colonne (pour la déplacer : " +
    "`changer_etape`). Demande d'abord la confirmation.",
  input: z.object({
    entretien_id: uuidArg("entretien_id").describe("Identifiant de l'entretien (rendu par `entretiens`)."),
  }),
  output: z.object({
    statut: z.enum(["detache", "deja_detache", "refusee"]).describe("refusee = la personne n'a pas confirmé : rien n'a été écrit."),
    entretien: entretienRef,
    ancienne_candidature: candidatureRef.nullable().describe("La candidature dont il est détaché (null si elle n'est plus lisible)."),
    annulation: annulationRef,
    message: z.string(),
  }),
  // Retire un lien (le parcours de la candidature n'est pas touché) ; rejouer ne change plus rien.
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },

  async run(ctx, { entretien_id }) {
    const interview = await interviewById(ctx.db, entretien_id);
    const entretien = entretienOf(interview);
    if (!interview.application_id) {
      return {
        statut: "deja_detache" as const,
        entretien,
        ancienne_candidature: null,
        annulation: null,
        message: "Cet entretien n'est rattaché à aucune candidature.",
      };
    }
    await assertWriteAccess(ctx.db);
    const app = await linkedApplication(ctx.db, interview.application_id);
    const step = isInterviewKind(interview.kind) ? stepOfKind(interview.kind) : null;
    // Ce qui reste dans le parcours : lu dans la timeline, jamais supposé.
    const noted = app && step ? await stepNotedOn(ctx.db, app.id, step, interview.held_on) : false;
    const kept =
      noted && step
        ? `l'étape « ${STEP_LABELS[step] ?? step} » du ${interview.held_on} reste dans son parcours`
        : "son parcours n'est pas touché";
    const label = app ? `« ${offerLabel(app.opportunity)} »` : "sa candidature";
    const decision = await confirmer(
      ctx,
      `Détacher « ${entretienLabel(interview)} » de ${label} ? Comme dans l'app, ${kept} et la carte garde sa colonne.`,
      [
        {
          objet: `Lien de « ${entretienLabel(interview)} »`,
          avant: app ? offerLabel(app.opportunity) : "sa candidature",
          apres: "aucune candidature",
        },
      ],
    );
    const ancienne = app ? candidatureOf(app) : null;
    if (decision === "refuse")
      return { statut: "refusee" as const, entretien, ancienne_candidature: ancienne, annulation: null, message: "Rien n'a changé." };

    const journal = new Journal();
    await writeUnlink(ctx.db, interview.id, interview.application_id, journal.unite(entretienLabel(interview), "détaché", "rattaché"));
    const annulation = await enregistrer(ctx, "detacher_entretien", journal);
    ctx.log.info("écriture", { action: "detacher_entretien" });
    return {
      statut: "detache" as const,
      entretien,
      ancienne_candidature: ancienne,
      annulation,
      message:
        `Détaché de ${label} : ${kept} et ` +
        `${ancienne ? `la carte reste en ${ancienne.etape}` : "la carte n'est pas touchée"} ; pour la déplacer : \`changer_etape\`.`,
    };
  },

  render(out) {
    return `${out.message}${annulationTexte(out.annulation)}`;
  },
});
