/**
 * Outils qui savent s'exécuter en TÂCHE (extension `io.modelcontextprotocol/tasks`). Un adaptateur
 * dit, pour un outil `taskSupport`, comment poser la question de confirmation, lancer le travail
 * durable après le « oui », l'observer et l'annuler. L'extension (`src/extensions/tasks.ts`) reste
 * générique ; le domaine vit ici et dans `preparation.ts`.
 */
import type { z } from "zod";
import preparerCandidature, { preparerInput } from "../capabilities/tools/preparer-candidature.js";
import type { ToolDefinition } from "../core/capability.js";
import type { Ctx } from "../core/context.js";
import { KairoError } from "../core/errors.js";
import { cancelJob, candidatureById, type JobTable, jobById } from "../kairo/ecritures.js";
import {
  confirmationMessage,
  type Observation,
  observePreparation,
  type PreparationOutput,
  preparationTarget,
  refusedOutput,
  startPreparation,
} from "./preparation.js";

export interface TaskAdapter {
  /** L'outil dont la sortie (validée, rendue) devient le `result` d'une tâche terminée. */
  tool: ToolDefinition;
  /** Lectures et contrôles seulement (paywall, objet visible…) → la question posée dans la tâche. */
  confirmation(ctx: Ctx, args: Record<string, unknown>): Promise<{ message: string }>;
  /** Sortie de l'outil quand la personne refuse (rien n'est lancé). */
  declined(ctx: Ctx, args: Record<string, unknown>): Promise<Record<string, unknown>>;
  /** Après le « oui » : lance le travail durable. Idempotent. Jette `KairoError`. */
  start(ctx: Ctx, args: Record<string, unknown>): Promise<{ table: JobTable; jobId: string }>;
  observe(ctx: Ctx, args: Record<string, unknown>, table: JobTable, jobId: string): Promise<Observation>;
  /** Annulation coopérative : vrai si le travail est effectivement annulé. */
  cancel(ctx: Ctx, table: JobTable, jobId: string): Promise<boolean>;
  /** Cadence de relecture conseillée au client. */
  pollIntervalMs(table: JobTable | null): number;
}

type PreparerArgs = z.output<typeof preparerInput>;
const parse = (args: Record<string, unknown>): PreparerArgs => preparerInput.parse(args);

const preparer: TaskAdapter = {
  tool: preparerCandidature as unknown as ToolDefinition,
  async confirmation(ctx, args) {
    return { message: confirmationMessage(await preparationTarget(ctx, parse(args).candidature_id)) };
  },
  async declined(ctx, args) {
    return refusedOutput(await preparationTarget(ctx, parse(args).candidature_id)) as PreparationOutput;
  },
  async start(ctx, args) {
    // Contrôles refaits au lancement : entre la question et le « oui », l'abonnement ou la candidature ont pu changer.
    const target = await preparationTarget(ctx, parse(args).candidature_id);
    const { table, job } = await startPreparation(ctx, target);
    return { table, jobId: job.id };
  },
  async observe(ctx, args, table, jobId) {
    const app = await candidatureById(ctx.db, parse(args).candidature_id);
    if (!app) throw new KairoError("introuvable", "Cette candidature a été supprimée : la préparation n'a plus d'objet.");
    return observePreparation(ctx, app, table, await jobById(ctx.db, table, jobId));
  },
  cancel: (ctx, table, jobId) => cancelJob(ctx.db, table, jobId),
  // Exécuteur du cloud : quelques secondes ; Mac du propriétaire : son worker passe toutes les 15 min.
  pollIntervalMs: (table) => (table === "llm_job" ? 60_000 : 5_000),
};

export const TASK_ADAPTERS: Readonly<Record<string, TaskAdapter>> = {
  [preparer.tool.name]: preparer,
};
