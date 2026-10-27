import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { assertWriteAccess, isOwner } from "../../kairo/ecritures.js";
import { interviewById, linkApplicationById, planLinkFor, STEP_LABELS, writeLink } from "../../kairo/rattachement.js";
import { personText } from "../../kairo/ressources.js";
import { candidatureRef, confirmer, offerLabel, stepLabel, uuidArg } from "./_ecriture.js";
import { candidatureOf, entretienLabel, entretienOf, entretienRef, linkedApplication } from "./_entretiens.js";

export default defineTool({
  name: "rattacher_entretien",
  title: "Rattacher un entretien à une candidature",
  description:
    "Rattache un entretien ou un test noté dans Kairo (page Entretiens) à une candidature du Pipeline, exactement comme le bouton " +
    "« Rattacher » de sa fiche : l'étape datée (test en ligne, entretien technique, dernier tour…) s'ajoute au parcours de la " +
    "candidature et la carte passe en Entretien si elle n'est pas déjà plus loin (une offre, un refus, une candidature sans " +
    "nouvelles gardent leur colonne). Demande d'abord la confirmation. Les candidatures possibles d'un entretien : " +
    "`entretiens_a_rattacher`. N'envoie rien à l'employeur.",
  input: z.object({
    entretien_id: uuidArg("entretien_id").describe("Identifiant de l'entretien (rendu par `entretiens` ou `entretiens_a_rattacher`)."),
    candidature_id: uuidArg("candidature_id").describe("Identifiant de la candidature (rendu par `entretiens_a_rattacher` ou `suivi`)."),
  }),
  output: z.object({
    statut: z
      .enum(["rattache", "deja_rattache", "refusee", "dossier_en_preparation"])
      .describe(
        "refusee = la personne n'a pas confirmé ; dossier_en_preparation = la carte dépend de son dossier, à rattacher depuis l'app : " +
          "dans ces deux cas rien n'a été écrit.",
      ),
    entretien: entretienRef,
    candidature: candidatureRef.describe("La candidature, à son étape APRÈS le rattachement."),
    etape_ajoutee: z.string().nullable().describe("L'étape ajoutée au parcours (« Entretien technique du 2026-10-27 »), ou null."),
    colonne_avant: z.string(),
    prochaine_action: z.string().nullable(),
    prochaine_action_le: z.string().nullable().describe("AAAA-MM-JJ"),
    echeance_ajoutee: z.boolean().describe("Un entretien du jour ou à venir écrit aussi son échéance (page Échéances)."),
    ancienne_candidature: candidatureRef
      .nullable()
      .describe("La candidature à laquelle il était rattaché avant (elle garde son historique)."),
    message: z.string(),
  }),
  // Recalcule la carte (colonne, prochaine action) ; rejouer le même rattachement ne change plus rien.
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },

  async run(ctx, { entretien_id, candidature_id }) {
    const interview = await interviewById(ctx.db, entretien_id);
    const app = await linkApplicationById(ctx.db, candidature_id);
    const base = {
      entretien: entretienOf(interview),
      colonne_avant: stepLabel(app.status),
      etape_ajoutee: null,
      prochaine_action: null,
      prochaine_action_le: null,
      echeance_ajoutee: false,
      ancienne_candidature: null,
    };
    if (interview.application_id === app.id) {
      return {
        ...base,
        statut: "deja_rattache" as const,
        candidature: candidatureOf(app),
        prochaine_action: personText(app.next_action, 200),
        prochaine_action_le: app.next_action_date,
        message: `Déjà rattaché à « ${offerLabel(app.opportunity)} » : rien n'a changé.`,
      };
    }
    // Le formulaire de l'app ne propose pas une candidature mise de côté.
    if (app.status === "ignored") {
      throw new KairoError(
        "entree_invalide",
        "Cette candidature est mise de côté : remets-la dans ton Pipeline avant d'y rattacher un entretien.",
      );
    }
    await assertWriteAccess(ctx.db);
    const previous = await linkedApplication(ctx.db, interview.application_id);
    const computed = await planLinkFor(ctx.db, {
      userId: ctx.user.userId,
      interview,
      app,
      owner: await isOwner(ctx.db),
      now: ctx.clock.now(),
    });
    if (computed.kind === "dossier") {
      return {
        ...base,
        statut: "dossier_en_preparation" as const,
        candidature: candidatureOf(app),
        message:
          "La carte de cette candidature dépend de son dossier de candidature en préparation, que Kairo ne lit jamais par le MCP : " +
          "rattache cet entretien depuis sa fiche dans l'app (Entretiens › l'entretien › Rattacher). Rien n'a été écrit.",
      };
    }
    const { plan } = computed;
    const after = plan?.application.status ?? app.status;
    const step = plan ? `${STEP_LABELS[plan.event.step] ?? plan.event.step} du ${plan.event.occurredAt.slice(0, 10)}` : null;

    const what = [
      `Rattacher « ${entretienLabel(interview)} » à « ${offerLabel(app.opportunity)} » ?`,
      plan
        ? `L'étape « ${step} » s'ajoute à son parcours ; ${
            plan.effect.moveCard && after !== app.status
              ? `la carte passe de ${stepLabel(app.status)} à ${stepLabel(after)}.`
              : `la carte reste en ${stepLabel(after)}.`
          }`
        : "Cette étape est déjà notée ce jour-là dans son parcours : seul le lien s'écrit.",
      previous ? `Il est aujourd'hui rattaché à « ${offerLabel(previous.opportunity)} », qui garde son historique.` : "",
    ];
    const decision = await confirmer(ctx, what.filter(Boolean).join(" "));
    if (decision === "refuse") {
      return { ...base, statut: "refusee" as const, candidature: candidatureOf(app), message: "Rien n'a changé." };
    }

    const written = await writeLink(ctx.db, {
      userId: ctx.user.userId,
      interviewId: interview.id,
      expectedLink: interview.application_id,
      app,
      plan,
    });
    ctx.log.info("écriture", { action: "rattacher_entretien", from: app.status, to: after, step: plan?.event.step ?? null });
    const next = plan ? personText(plan.application.nextAction, 200) : personText(app.next_action, 200);
    const nextOn = plan ? plan.application.nextActionDate : app.next_action_date;
    const message = [
      `Rattaché à « ${offerLabel(app.opportunity)} ».`,
      plan
        ? `Étape « ${step} » ajoutée à son parcours${written.etapeAjoutee ? "" : " (déjà écrite par un appel précédent)"} ; ${
            after !== app.status ? `carte : ${stepLabel(app.status)} → ${stepLabel(after)}` : `carte restée en ${stepLabel(after)}`
          }.`
        : "L'étape était déjà notée ce jour-là : seul le lien a été écrit.",
      plan && next ? `Prochaine action : « ${next} »${nextOn ? ` (${nextOn})` : ""}.` : "",
      written.echeanceAjoutee && plan?.echeance ? `Échéance du ${plan.echeance.dueDay} ajoutée (page Échéances).` : "",
    ];
    return {
      ...base,
      statut: "rattache" as const,
      candidature: candidatureOf(app, after),
      etape_ajoutee: step,
      prochaine_action: next,
      prochaine_action_le: nextOn,
      echeance_ajoutee: written.echeanceAjoutee,
      ancienne_candidature: previous ? candidatureOf(previous) : null,
      message: message.filter(Boolean).join(" "),
    };
  },

  render(out) {
    return out.message;
  },
});
