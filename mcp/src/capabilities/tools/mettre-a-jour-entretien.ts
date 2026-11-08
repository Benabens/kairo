import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import type { Ctx } from "../../core/context.js";
import { KairoError } from "../../core/errors.js";
import { annulationRef, annulationTexte, enregistrer, Journal } from "../../kairo/annulation.js";
import { assertWriteAccess } from "../../kairo/ecritures.js";
import { personText } from "../../kairo/ressources.js";
import { interviewForUpdate, OUTCOMES, openEcheancesOf, parseInterview, prose, updateInterview } from "../../kairo/saisie.js";
import { inline } from "../../kairo/tiers.js";
import { candidatureRef, confirmer, offerLabel, uuidArg } from "./_ecriture.js";
import { candidatureOf, linkedApplication } from "./_entretiens.js";
import { entretienSaisi, entretienSaisiOf, interviewLabel, outcomeLabel } from "./_saisie.js";
import { planTestPasse, type TestClos, testClos, testQuestion, writeTestPasse } from "./_test-passe.js";

const TEXT_MAX = 20000;

/** Ajout à la suite d'un texte de la personne (jamais remplacé) ; trop long → refus, jamais tronqué en silence. */
function appended(old: string | null, add: string | null, what: string): string | null {
  if (!add) return null;
  const next = old?.trim() ? `${old.replace(/\s+$/, "")}\n\n${add}` : add;
  if (next.length > TEXT_MAX) throw new KairoError("entree_invalide", `${what} dépasseraient 20 000 caractères : raccourcis l'ajout.`);
  return next;
}

export default defineTool({
  name: "mettre_a_jour_entretien",
  title: "Mettre à jour un entretien",
  description:
    "Met à jour un entretien noté dans Kairo, comme sa fiche dans l'app : le résultat (réussi, refusé / échoué, sans nouvelles, " +
    "annulé, en attente), la plateforme, le langage, la durée, le poste, et AJOUTE à la suite de ses notes ou de « ce que j'en " +
    "retiens » (ce qui est déjà écrit n'est jamais remplacé ni effacé). Demande la confirmation avant d'écrire. Un résultat noté sur " +
    "un TEST EN LIGNE rattaché clôt « Test en ligne à passer » sur sa candidature et marque faite l'échéance de ce test, comme " +
    "l'app (étape « Test en ligne passé », réversible dans l'app) ; rien d'autre n'est touché, et l'outil dit ce que la candidature " +
    "affiche ensuite. L'entretien : `entretiens` ou `ajouter_entretien`. Ne remplis que ce que la personne dit.",
  input: z.object({
    entretien_id: uuidArg("entretien_id").describe("Identifiant de l'entretien (rendu par `entretiens` ou `ajouter_entretien`)."),
    resultat: z
      .enum(OUTCOMES)
      .optional()
      .describe("passed = réussi ; rejected = refusé / échoué ; no_news = sans nouvelles ; cancelled = annulé ; pending = en attente."),
    plateforme: z.string().trim().min(1).max(120).optional(),
    langage: z.string().trim().min(1).max(60).optional(),
    duree_minutes: z.number().int().min(1).max(1440).optional(),
    poste: z.string().trim().min(1).max(200).optional(),
    ajouter_aux_notes: z.string().trim().min(1).max(TEXT_MAX).optional().describe("Texte AJOUTÉ à la suite des notes existantes."),
    ajouter_a_retenu: z
      .string()
      .trim()
      .min(1)
      .max(TEXT_MAX)
      .optional()
      .describe("Texte AJOUTÉ à la suite de « ce que j'en retiens » (enseignements)."),
  }),
  output: z.object({
    statut: z.enum(["mis_a_jour", "inchange", "refusee"]).describe("inchange = rien de différent à écrire ; refusee = rien d'écrit."),
    entretien: entretienSaisi,
    changements: z.array(z.string()).describe("Ce qui a changé (ou changerait), en français."),
    suite_candidature: z
      .object({
        candidature: candidatureRef,
        prochaine_action: z.string().nullable(),
        prochaine_action_le: z.string().nullable().describe("AAAA-MM-JJ"),
        echeances_a_venir: z.array(z.object({ titre: z.string(), le: z.string().nullable() })),
        a_savoir: z.string(),
      })
      .nullable()
      .describe("Quand un résultat est noté sur un entretien rattaché : ce que la candidature affiche ensuite."),
    test_clos: testClos,
    annulation: annulationRef,
    message: z.string(),
  }),
  // Le résultat et les champs courts sont remplacés (montrés avant / après dans la question) : destructif.
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },

  async run(ctx, input) {
    const row = await interviewForUpdate(ctx.db, input.entretien_id);
    const readAt = row.updated_at;
    // Les champs courts : nettoyés par la règle de l'app, sur la fiche complète (comme le formulaire).
    const merged = parseInterview({
      company: row.company,
      role: input.poste ?? row.role,
      title: row.title,
      kind: row.kind,
      heldOn: row.held_on,
      platform: input.plateforme ?? row.platform,
      language: input.langage ?? row.language,
      durationMinutes: input.duree_minutes ?? row.duration_minutes,
      outcome: input.resultat ?? row.outcome,
      notes: null,
    });
    const patch: Record<string, unknown> = {};
    const changes: string[] = [];
    const apercu: { objet: string; avant: string | null; apres: string | null }[] = [];
    const shown = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : inline(String(v), 80));
    const field = (col: string, label: string, before: unknown, after: unknown, show = shown) => {
      if (after !== before) {
        patch[col] = after;
        changes.push(`${label} : ${show(before)} → ${show(after)}`);
        apercu.push({ objet: label, avant: show(before), apres: show(after) });
      }
    };
    field("outcome", "Résultat", row.outcome, merged.outcome, (v) => outcomeLabel(String(v)));
    field("platform", "Plateforme", row.platform, merged.platform);
    field("language", "Langage", row.language, merged.language);
    field("duration_minutes", "Durée (min)", row.duration_minutes, merged.durationMinutes);
    field("role", "Poste", row.role, merged.role);
    const notes = appended(row.notes, prose(input.ajouter_aux_notes, TEXT_MAX), "Les notes");
    if (notes !== null) {
      patch.notes = notes;
      changes.push("Notes : un paragraphe ajouté à la suite (tes notes existantes restent)");
      apercu.push({ objet: "Notes", avant: null, apres: "+ un paragraphe à la suite" });
    }
    const takeaways = appended(row.takeaways, prose(input.ajouter_a_retenu, TEXT_MAX), "« Ce que j'en retiens »");
    if (takeaways !== null) {
      patch.takeaways = takeaways;
      changes.push("Ce que j'en retiens : un paragraphe ajouté à la suite");
      apercu.push({ objet: "Ce que j'en retiens", avant: null, apres: "+ un paragraphe à la suite" });
    }
    const entretien = entretienSaisiOf(row);
    const label = interviewLabel(row);
    if (changes.length === 0) {
      return {
        statut: "inchange" as const,
        entretien,
        changements: [],
        suite_candidature: null,
        test_clos: null as TestClos,
        annulation: null,
        message: `« ${label} » : rien de différent à écrire.`,
      };
    }
    await assertWriteAccess(ctx.db);
    // Un résultat noté sur un test en ligne rattaché : « à passer » se clôt (règle de l'app), calculé avant la question.
    const app = "outcome" in patch ? await linkedApplication(ctx.db, row.application_id) : null;
    const test = app ? await planTestPasse(ctx, { interview: { ...row, outcome: merged.outcome, platform: merged.platform }, app }) : null;
    const question = `Mettre à jour « ${label} » ? ${changes.join(" ; ")}.${test && app ? ` Sur « ${offerLabel(app.opportunity)} » : ${testQuestion(test)}` : ""}`;
    if (test && app) apercu.push({ objet: `${offerLabel(app.opportunity)} — test en ligne`, avant: "à passer", apres: "passé" });
    if ((await confirmer(ctx, question, apercu)) === "refuse") {
      return {
        statut: "refusee" as const,
        entretien,
        changements: changes,
        suite_candidature: null,
        test_clos: null as TestClos,
        annulation: null,
        message: "Tu n'as pas confirmé : rien n'a changé.",
      };
    }
    // Annuler = remettre les valeurs d'avant (colonnes écrites seulement, lues AVANT l'écriture), tant que la fiche n'a pas rebougé.
    const avant = Object.fromEntries(Object.keys(patch).map((k) => [k, (row as unknown as Record<string, unknown>)[k] ?? null]));
    const depuis = await updateInterview(ctx.db, row.id, readAt, patch);
    const journal = new Journal();
    const unite = journal.unite(label, "mis à jour", "valeurs d'avant").modification("interview", row.id, avant, patch, depuis);
    ctx.log.info("écriture", { action: "mettre_a_jour_entretien", fields: Object.keys(patch).join(",") });
    let closed: Awaited<ReturnType<typeof writeTestPasse>> | null = null;
    let stale = "";
    if (test && app) {
      try {
        closed = await writeTestPasse(ctx, { app, carteLue: app.updated_at, plan: test }, unite);
      } catch (err) {
        if (!(err instanceof KairoError && err.code === "conflit")) throw err;
        stale = `Le résultat est noté, mais « ${offerLabel(app.opportunity)} » vient d'être modifiée ailleurs : relance \`rattacher_entretien\` pour clore le test.`;
      }
    }

    const annulation = await enregistrer(ctx, "mettre_a_jour_entretien", journal);
    const outcomeSet = "outcome" in patch && merged.outcome !== "pending";
    const suite = outcomeSet || closed ? await followUp(ctx, row.application_id, closed !== null) : null;
    return {
      statut: "mis_a_jour" as const,
      entretien,
      changements: changes,
      suite_candidature: suite,
      test_clos: closed?.out ?? null,
      annulation,
      message: [`« ${label} » mis à jour : ${changes.join(" ; ")}.`, closed?.message ?? "", stale, suite?.a_savoir ?? ""]
        .filter(Boolean)
        .join(" "),
    };
  },

  render(out) {
    return `${out.message}${annulationTexte(out.annulation)}`;
  },
});

/**
 * Ce que la candidature rattachée affiche après un résultat (relu après l'écriture). Seul un test en
 * ligne passé se clôt (règle de l'app, `interviews/outcome.ts`) ; le reste (un entretien, une
 * échéance d'un autre type) se fait dans l'app : le MCP le dit, il ne l'écrit pas à la main.
 */
async function followUp(ctx: Ctx, applicationId: string | null, testClosed: boolean) {
  const app = await linkedApplication(ctx.db, applicationId);
  if (!app) return null;
  const echeances = await openEcheancesOf(ctx.db, app.id, ctx.clock.today());
  const next = personText(app.next_action, 200);
  const parts = [
    echeances.length
      ? `L'échéance ${echeances.map((e) => `« ${inline(e.title, 80)} »${e.due_day ? ` du ${e.due_day}` : ""}`).join(", ")} de « ${offerLabel(app.opportunity)} » reste affichée : si elle est derrière toi, coche-la « faite » dans Échéances.`
      : "",
    next && !testClosed
      ? `La carte « ${offerLabel(app.opportunity)} » affiche encore la prochaine action « ${next} » : elle se recalcule quand une étape est ajoutée à son parcours (fiche de la candidature).`
      : "",
  ].filter(Boolean);
  return {
    candidature: candidatureOf(app),
    prochaine_action: next,
    prochaine_action_le: app.next_action_date,
    echeances_a_venir: echeances.map((e) => ({ titre: inline(e.title, 120), le: e.due_day })),
    a_savoir: parts.join(" ") || `Rien d'autre à faire sur « ${offerLabel(app.opportunity)} ».`,
  };
}
