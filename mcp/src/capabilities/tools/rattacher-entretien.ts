import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { annulationRef, annulationTexte, enregistrer, Journal } from "../../kairo/annulation.js";
import { assertWriteAccess, isOwner } from "../../kairo/ecritures.js";
import { interviewById, linkApplicationById, planLinkFor, STEP_LABELS, writeLink } from "../../kairo/rattachement.js";
import { personText } from "../../kairo/ressources.js";
import { candidatureRef, stepLabel as columnLabel, confirmer, offerLabel, uuidArg } from "./_ecriture.js";
import { candidatureOf, entretienLabel, entretienOf, entretienRef, linkedApplication } from "./_entretiens.js";
import { planTestPasse, type TestClos, testClos, testQuestion, writeTestPasse } from "./_test-passe.js";

export default defineTool({
  name: "rattacher_entretien",
  title: "Rattacher un entretien à une candidature",
  description:
    "Rattache un entretien ou un test noté dans Kairo (page Entretiens) à une candidature du Pipeline, exactement comme le bouton " +
    "« Rattacher » de sa fiche : l'étape datée (test en ligne, entretien technique, dernier tour…) s'ajoute au parcours de la " +
    "candidature et la carte passe en Entretien si elle n'est pas déjà plus loin (une offre, un refus, une candidature sans " +
    "nouvelles gardent leur colonne). Un test en ligne déjà passé (date passée ou résultat donné) clôt aussi « Test en ligne à passer » " +
    "et marque faite l'échéance de ce test, comme l'app. Déjà rattaché mais sans son étape, ou test passé encore « à passer » : " +
    "le complète. Demande d'abord la confirmation. " +
    "Les candidatures possibles d'un entretien : " +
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
    test_clos: testClos,
    annulation: annulationRef,
    message: z.string(),
  }),
  // Recalcule la carte (colonne, prochaine action) ; rejouer le même rattachement ne change plus rien.
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },

  async run(ctx, { entretien_id, candidature_id }) {
    const interview = await interviewById(ctx.db, entretien_id);
    const app = await linkApplicationById(ctx.db, candidature_id);
    const already = interview.application_id === app.id;
    const base = {
      entretien: entretienOf(interview),
      colonne_avant: columnLabel(app.status),
      etape_ajoutee: null,
      prochaine_action: null,
      prochaine_action_le: null,
      echeance_ajoutee: false,
      ancienne_candidature: null,
      test_clos: null as TestClos,
      annulation: null,
    };
    const unchanged = (statut: "deja_rattache" | "dossier_en_preparation", message: string) => ({
      ...base,
      statut,
      candidature: candidatureOf(app),
      prochaine_action: personText(app.next_action, 200),
      prochaine_action_le: app.next_action_date,
      message,
    });
    // Le formulaire de l'app ne propose pas une candidature mise de côté.
    if (!already && app.status === "ignored") {
      throw new KairoError(
        "entree_invalide",
        "Cette candidature est mise de côté : remets-la dans ton Pipeline avant d'y rattacher un entretien.",
      );
    }
    const computed = await planLinkFor(ctx.db, {
      userId: ctx.user.userId,
      interview,
      app,
      owner: await isOwner(ctx.db),
      now: ctx.clock.now(),
    });
    // Un test en ligne déjà passé : « à passer » se clôt (règle de l'app), dans le même appel.
    const test =
      computed.kind === "plan"
        ? await planTestPasse(ctx, {
            interview: { ...interview, outcome: interview.outcome ?? "pending", platform: interview.platform ?? null },
            app,
            after: computed.plan,
          })
        : null;
    // Déjà rattaché, son étape notée et rien à clore : rien à faire (rejouer ne change plus rien).
    if (already && (computed.kind === "dossier" || (computed.plan === null && test === null))) {
      return unchanged("deja_rattache", `Déjà rattaché à « ${offerLabel(app.opportunity)} » : rien n'a changé.`);
    }
    if (computed.kind === "dossier") {
      return unchanged(
        "dossier_en_preparation",
        "La carte de cette candidature dépend de son dossier de candidature en préparation, que Kairo ne lit jamais par le MCP : " +
          "rattache cet entretien depuis sa fiche dans l'app (Entretiens › l'entretien › Rattacher). Rien n'a été écrit.",
      );
    }
    await assertWriteAccess(ctx.db);
    const { plan } = computed;
    const previous = already ? null : await linkedApplication(ctx.db, interview.application_id);
    const after = test?.application.status ?? plan?.application.status ?? app.status;
    const step = plan ? `${STEP_LABELS[plan.event.step] ?? plan.event.step} du ${plan.event.occurredAt.slice(0, 10)}` : null;
    const card =
      after !== app.status
        ? `la carte passe de ${columnLabel(app.status)} à ${columnLabel(after)}`
        : `la carte reste en ${columnLabel(after)}`;

    const question = already
      ? plan
        ? `« ${entretienLabel(interview)} » est déjà rattaché à « ${offerLabel(app.opportunity)} », mais l'étape « ${step} » manque à son parcours : l'ajouter ? ${card}.${test ? ` ${testQuestion(test)}` : ""}`
        : `« ${entretienLabel(interview)} » est déjà rattaché à « ${offerLabel(app.opportunity)} ». ${test ? testQuestion(test) : ""} Continuer ? ${card}.`
      : [
          `Rattacher « ${entretienLabel(interview)} » à « ${offerLabel(app.opportunity)} » ?`,
          plan
            ? `L'étape « ${step} » s'ajoute à son parcours ; ${card}.`
            : "Cette étape est déjà notée ce jour-là dans son parcours : seul le lien s'écrit.",
          test ? testQuestion(test) : "",
          previous ? `Il est aujourd'hui rattaché à « ${offerLabel(previous.opportunity)} », qui garde son historique.` : "",
        ]
          .filter(Boolean)
          .join(" ");
    const decision = await confirmer(ctx, question, [
      ...(already
        ? []
        : [
            {
              objet: `Lien de « ${entretienLabel(interview)} »`,
              avant: previous ? offerLabel(previous.opportunity) : "aucune candidature",
              apres: offerLabel(app.opportunity),
            },
          ]),
      ...(after !== app.status ? [{ objet: offerLabel(app.opportunity), avant: columnLabel(app.status), apres: columnLabel(after) }] : []),
      ...(plan ? [{ objet: "Parcours de la candidature", avant: null, apres: `+ ${step}` }] : []),
      ...(test ? [{ objet: "Test en ligne à passer", avant: "à passer", apres: "passé" }] : []),
    ]);
    if (decision === "refuse") {
      return { ...base, statut: "refusee" as const, candidature: candidatureOf(app), message: "Rien n'a changé." };
    }

    const journal = new Journal();
    const unite = journal.unite(
      `${entretienLabel(interview)} → ${offerLabel(app.opportunity)}`,
      "rattaché",
      already ? "étape retirée" : "détaché",
    );
    const written = await writeLink(
      ctx.db,
      { userId: ctx.user.userId, interviewId: interview.id, link: already ? null : { expected: interview.application_id }, app, plan },
      unite,
    );
    const closed = test ? await writeTestPasse(ctx, { app, carteLue: written.carteLue, plan: test }, unite) : null;
    const annulation = await enregistrer(ctx, "rattacher_entretien", journal);
    ctx.log.info("écriture", { action: "rattacher_entretien", from: app.status, to: after, step: plan?.event.step ?? null });
    const final = test ?? plan;
    const next = final ? personText(final.application.nextAction, 200) : personText(app.next_action, 200);
    const nextOn = final ? final.application.nextActionDate : app.next_action_date;
    const message = [
      already
        ? plan
          ? `Étape ajoutée au rattachement existant avec « ${offerLabel(app.opportunity)} ».`
          : `Déjà rattaché à « ${offerLabel(app.opportunity)} ».`
        : `Rattaché à « ${offerLabel(app.opportunity)} ».`,
      closed?.message ?? "",
      already && !plan
        ? ""
        : plan
          ? `Étape « ${step} » ${written.etapeAjoutee ? "ajoutée à son parcours" : "déjà écrite par un appel précédent"} ; ${
              after !== app.status ? `carte : ${columnLabel(app.status)} → ${columnLabel(after)}` : `carte restée en ${columnLabel(after)}`
            }.`
          : "L'étape était déjà notée ce jour-là : seul le lien a été écrit.",
      final && next ? `Prochaine action : « ${next} »${nextOn ? ` (${nextOn})` : ""}.` : "",
      written.echeanceAjoutee && plan?.echeance ? `Échéance du ${plan.echeance.dueDay} ajoutée (page Échéances).` : "",
      previous ? `« ${offerLabel(previous.opportunity)} » garde son historique.` : "",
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
      test_clos: closed?.out ?? null,
      annulation,
      message: message.filter(Boolean).join(" "),
    };
  },

  render(out) {
    return `${out.message}${annulationTexte(out.annulation)}`;
  },
});
