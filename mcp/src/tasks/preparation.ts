/**
 * « Préparer le dossier d'une candidature » — logique partagée par l'outil synchrone
 * (`preparer_candidature`) et sa version tâche (extension Tasks, `src/extensions/tasks.ts`).
 *
 * Préparer = demander au planificateur de Kairo un BROUILLON de dossier (`apply_job` `plan` pour un
 * compte public, `llm_job` `apply_plan` pour le propriétaire — comme `queueApply` de l'app). Rien
 * n'est jamais envoyé : l'envoi réel est fermé (`apply_runner --send` jamais, `send` jamais demandé).
 * Le planificateur suit les règles de remplissage (il ne devine pas, il demande ; une valeur saisie par
 * la personne n'est jamais remplacée ; re-préparation = copie dans `dossier_previous`).
 */
import { z } from "zod";
import type { Ctx } from "../core/context.js";
import { KairoError } from "../core/errors.js";
import { annulationRef } from "../kairo/annulation.js";
import {
  applyStatusOf,
  assertWriteAccess,
  type CandidatureRow,
  candidatureById,
  isOwner,
  type JobRow,
  type JobTable,
  requestPlan,
} from "../kairo/ecritures.js";
import { APPLICATION_STATUS_LABELS } from "../kairo/labels.js";
import { inline } from "../kairo/tiers.js";

/** État du dossier (`application.apply_status`), en français — miroir des badges de la fiche. */
export const APPLY_STATUS_LABELS: Record<string, string> = {
  queued: "En préparation",
  drafted: "Brouillon prêt",
  ready: "Prêt à relire",
  approved: "Validé par toi",
  submitting: "Envoi en cours",
  submitted: "Envoyé",
  failed: "Échec de la préparation",
  needs_human: "À toi de finir",
};

/** Un dossier déjà là : la re-préparation le garde en copie (`dossier_previous`). */
const HAS_DOSSIER = new Set(["drafted", "ready", "approved", "needs_human", "failed"]);

export const preparationOutput = z.object({
  statut: z
    .enum(["en_file", "en_cours", "pret", "echec", "annulee", "refusee"])
    .describe("refusee = la personne n'a pas confirmé, rien n'a été lancé ; en_file / en_cours = suivre la fiche dans Kairo."),
  candidature: z.object({
    id: z.string(),
    etape: z.string(),
    offre: z.object({ id: z.string(), titre: z.string(), entreprise: z.string() }).nullable(),
  }),
  dossier: z.string().nullable().describe("État du dossier, en français (Brouillon prêt, À toi de finir…), ou null."),
  message: z.string(),
  annulation: annulationRef,
});
export type PreparationOutput = z.infer<typeof preparationOutput>;

export interface PreparationTarget {
  app: CandidatureRow;
  owner: boolean;
}

/** Lectures et contrôles AVANT toute question (aucun effet) : candidature, envoi déjà fait, offre retirée, paywall. */
export async function preparationTarget(ctx: Ctx, candidatureId: string): Promise<PreparationTarget> {
  const app = await candidatureById(ctx.db, candidatureId);
  if (!app) throw new KairoError("introuvable", "Candidature introuvable pour ce compte.");
  if (app.apply_status === "submitting" || app.apply_status === "submitted") {
    throw new KairoError("entree_invalide", "Cette candidature est déjà envoyée : rien à préparer.");
  }
  if (app.opportunity?.expired_at) {
    throw new KairoError("entree_invalide", "Cette offre a été retirée par l'employeur : Kairo ne prépare pas de dossier pour elle.");
  }
  await assertWriteAccess(ctx.db);
  return { app, owner: await isOwner(ctx.db) };
}

export function confirmationMessage(t: PreparationTarget): string {
  const o = t.app.opportunity;
  const label = o ? `${inline(o.company)} — ${inline(o.title)}` : "cette candidature";
  const again =
    t.app.apply_status && HAS_DOSSIER.has(t.app.apply_status)
      ? " Le dossier actuel est gardé en copie et tes réponses déjà saisies ne sont pas remplacées."
      : "";
  const where = t.owner ? " La préparation tourne sur ton Mac." : " Elle compte dans ton quota mensuel de dossiers.";
  return `Préparer le dossier de candidature de « ${label} » ? Kairo prépare un brouillon à relire : rien n'est envoyé.${again}${where}`;
}

function candidatureOf(app: CandidatureRow): PreparationOutput["candidature"] {
  return {
    id: app.id,
    etape: APPLICATION_STATUS_LABELS[app.status] ?? app.status,
    offre: app.opportunity ? { id: app.opportunity.id, titre: app.opportunity.title, entreprise: app.opportunity.company } : null,
  };
}

export function refusedOutput(t: PreparationTarget): PreparationOutput {
  return {
    statut: "refusee",
    candidature: candidatureOf(t.app),
    dossier: label(t.app.apply_status),
    message: "Rien n'a été lancé.",
    annulation: null,
  };
}

function label(applyStatus: string | null): string | null {
  return applyStatus ? (APPLY_STATUS_LABELS[applyStatus] ?? applyStatus) : null;
}

/** Lance la préparation (à appeler APRÈS la confirmation). Idempotent : un travail déjà ouvert est rendu tel quel. */
export async function startPreparation(ctx: Ctx, t: PreparationTarget): Promise<{ table: JobTable; job: JobRow; created: boolean }> {
  const started = await requestPlan(ctx.db, t.app, t.owner);
  ctx.log.info("écriture", { action: "preparer_candidature", backend: started.table });
  return started;
}

/** `at` = dernier mouvement connu du travail (fin, début, création) : le `lastUpdatedAt` de la tâche. */
export type Observation = { at?: string | null } & (
  | { status: "working"; message: string; output: PreparationOutput }
  | { status: "completed"; isError: boolean; output: PreparationOutput }
  | { status: "cancelled"; message: string }
);

const MSG_WORKING_CLOUD = "Préparation en file chez Kairo : le dossier apparaîtra dans la fiche de la candidature.";
const MSG_WORKING_MAC = "Préparation demandée à ton Mac : le dossier apparaîtra dans la fiche de la candidature.";

/**
 * Où en est la préparation : statut du travail (et, pour le propriétaire, l'état du dossier, que son
 * Mac écrit). Le message d'un `apply_job` est écrit POUR la personne par l'exécuteur (051) ; le
 * `last_error` d'un `llm_job` peut être technique : jamais renvoyé.
 */
export async function observePreparation(ctx: Ctx, app: CandidatureRow, table: JobTable, job: JobRow | null): Promise<Observation> {
  // Le suivi d'un travail ne rend jamais de jeton : seul le lancement (outil synchrone) en rend un.
  const base = { candidature: candidatureOf(app), annulation: null };
  if (!job) {
    return {
      status: "completed",
      isError: true,
      output: {
        statut: "echec",
        ...base,
        dossier: null,
        message: "Le travail de préparation n'est plus visible : relance-le depuis la fiche.",
      },
    };
  }
  const dossier = label(await applyStatusOf(ctx.db, app.id));
  const at = job.finished_at ?? job.started_at ?? job.created_at;
  const working = (statut: "en_file" | "en_cours"): Observation => {
    const message = table === "llm_job" ? MSG_WORKING_MAC : MSG_WORKING_CLOUD;
    return { status: "working", at, message, output: { statut, ...base, dossier, message } };
  };
  if (job.status === "queued" || job.status === "waiting") return working("en_file");
  if (job.status === "running") return working("en_cours");
  if (job.status === "cancelled") return { status: "cancelled", at, message: "Préparation annulée avant de démarrer." };
  if (job.status === "done" && table === "llm_job" && dossier === APPLY_STATUS_LABELS.queued) {
    // `llm_job_enqueue` ne garde qu'un job `apply_plan` ouvert par compte : celui qu'on suit a pu
    // être demandé pour une autre offre. Le Mac a fini son passage sans toucher celle-ci.
    return {
      status: "completed",
      at,
      isError: false,
      output: {
        statut: "en_file",
        ...base,
        dossier,
        message: "Ton Mac a terminé un passage sans cette candidature : elle reste en file pour le suivant (ou `apply_plan.py --queued`).",
      },
    };
  }
  if (job.status === "done") {
    return {
      status: "completed",
      at,
      isError: false,
      output: { statut: "pret", ...base, dossier, message: "Dossier préparé : relis-le dans la fiche de la candidature avant tout envoi." },
    };
  }
  // failed / needs_human : échec métier du travail → résultat d'outil en erreur (pas une erreur JSON-RPC).
  const message =
    table === "apply_job" && job.message
      ? job.message
      : "La préparation n'a pas abouti : ouvre la fiche de la candidature pour voir pourquoi.";
  return { status: "completed", at, isError: true, output: { statut: "echec", ...base, dossier, message } };
}
