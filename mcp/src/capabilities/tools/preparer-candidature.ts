import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { jobById } from "../../kairo/ecritures.js";
import {
  confirmationMessage,
  observePreparation,
  preparationOutput,
  preparationTarget,
  refusedOutput,
  startPreparation,
} from "../../tasks/preparation.js";
import { confirmer, uuidArg } from "./_ecriture.js";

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
    "d'abord la confirmation de la personne. Peut rendre une tâche à suivre (extension Tasks) au lieu d'un résultat.",
  input: preparerInput,
  output: preparationOutput,
  // Écrit le brouillon (l'ancien est gardé en copie) ; une demande déjà en file est rendue telle quelle.
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  taskSupport: "optional",
  cost: 2,

  async run(ctx, { candidature_id }) {
    const target = await preparationTarget(ctx, candidature_id);
    const decision = await confirmer(ctx, confirmationMessage(target));
    if (decision === "refuse") return refusedOutput(target);
    const { table, job } = await startPreparation(ctx, target);
    const seen = await observePreparation(ctx, target.app, table, await jobById(ctx.db, table, job.id));
    if (seen.status === "cancelled") return { ...refusedOutput(target), statut: "annulee" as const, message: seen.message };
    return seen.output;
  },

  render(out) {
    const o = out.candidature.offre;
    const head = o ? `${o.entreprise} — ${o.titre}` : "Candidature";
    return `${head} : ${out.message}${out.dossier ? ` (dossier : ${out.dossier})` : ""}`;
  },
});
