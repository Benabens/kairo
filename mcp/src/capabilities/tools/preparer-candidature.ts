import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { annulationTexte, enregistrer, Journal } from "../../kairo/annulation.js";
import { jobById } from "../../kairo/ecritures.js";
import {
  APPLY_STATUS_LABELS,
  confirmationMessage,
  observePreparation,
  preparationOutput,
  preparationTarget,
  refusedOutput,
  startPreparation,
} from "../../tasks/preparation.js";
import { confirmer, offerLabel, uuidArg } from "./_ecriture.js";

export const preparerInput = z.object({
  candidature_id: uuidArg("candidature_id").describe("Identifiant de la candidature (rendu par `suivi` ou `ajouter_wishlist`)."),
});

/**
 * Deux façons de s'exécuter (ARCHITECTURE.md § 13 B, docs/ecriture.md) :
 * - client avec l'extension Tasks (2026-07-28) : `src/extensions/tasks.ts` rend une TÂCHE durable
 *   (`mcp_task`, puis le travail de préparation) ; la confirmation est demandée DANS la tâche ;
 * - sinon (Claude Code / Desktop aujourd'hui) : ce `run`, synchrone — confirmation par élicitation,
 *   puis le travail est mis en file et l'outil rend « en file » tout de suite.
 */
export default defineTool({
  name: "preparer_candidature",
  title: "Préparer le dossier d'une candidature",
  description:
    "Demande à Kairo de préparer le BROUILLON du dossier de candidature (réponses du formulaire tirées du profil " +
    "candidat ; ce que Kairo ne sait pas, il le laisse à la personne). Rien n'est envoyé à l'employeur. Demande " +
    "d'abord la confirmation de la personne. Peut rendre une tâche à suivre (extension Tasks) au lieu d'un résultat. " +
    "Rend un jeton `annuler` tant que la préparation n'a pas démarré (exécuteur du cloud seulement).",
  input: preparerInput,
  output: preparationOutput,
  // Écrit le brouillon (l'ancien est gardé en copie) ; une demande déjà en file est rendue telle quelle.
  // Destructif : le brouillon en place est remplacé (copie gardée ne suffit pas, règles OpenAI). Monde
  // ouvert : l'exécuteur lit ensuite le formulaire en ligne de l'employeur (sans rien y envoyer).
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
  taskSupport: "optional",
  cost: 2,

  async run(ctx, { candidature_id }) {
    const target = await preparationTarget(ctx, candidature_id);
    const label = offerLabel(target.app.opportunity);
    const dossierAvant = target.app.apply_status ? (APPLY_STATUS_LABELS[target.app.apply_status] ?? target.app.apply_status) : "aucun";
    const decision = await confirmer(ctx, confirmationMessage(target), [
      { objet: `${label} — dossier`, avant: dossierAvant, apres: "préparation demandée (brouillon à relire, rien d'envoyé)" },
    ]);
    if (decision === "refuse") return refusedOutput(target);
    const { table, job, created } = await startPreparation(ctx, target);
    const journal = new Journal();
    // Annuler = annuler le travail s'il est encore en file, puis remettre l'état du dossier d'avant.
    // Le Mac du propriétaire (`llm_job`) n'a pas d'annulation côté compte : pas de jeton.
    if (table === "apply_job" && created) {
      journal
        .unite(`${label} — dossier`, "préparation demandée", "aucune préparation")
        .modification(
          "application",
          target.app.id,
          { apply_status: target.app.apply_status, apply_error: target.app.apply_error ?? null },
          { apply_status: "queued", apply_error: null },
        )
        .travail(job.id);
    }
    const annulation = await enregistrer(ctx, "preparer_candidature", journal);
    const seen = await observePreparation(ctx, target.app, table, await jobById(ctx.db, table, job.id));
    if (seen.status === "cancelled") return { ...refusedOutput(target), statut: "annulee" as const, message: seen.message };
    return { ...seen.output, annulation };
  },

  render(out) {
    const o = out.candidature.offre;
    const head = o ? `${o.entreprise} — ${o.titre}` : "Candidature";
    return `${head} : ${out.message}${out.dossier ? ` (dossier : ${out.dossier})` : ""}${annulationTexte(out.annulation)}`;
  },
});
