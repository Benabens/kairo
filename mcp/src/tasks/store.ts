/**
 * Magasin DURABLE des tâches MCP : la table `public.mcp_task` (migration 186, écrite et testée,
 * à appliquer par Cowork), lue et écrite sous la RLS du compte — aucun état en mémoire, donc
 * compatible avec plusieurs instances HTTP et avec un redémarrage.
 *
 * Pourquoi une table et pas seulement le travail (`apply_job` / `llm_job`) : la confirmation de la
 * personne doit précéder le travail (aucune écriture visible ni dépense de quota avant), et la spec
 * Tasks interdit de rendre une tâche avant qu'elle soit durable (`tasks/get` doit la trouver). La
 * ligne `mcp_task` porte donc la question en attente ; une fois confirmée, elle pointe vers le
 * travail, qui fait foi pour la suite. Base sans la 186 : l'extension s'efface (exécution synchrone).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { fromDbError } from "../core/errors.js";
import type { ElicitRequest } from "../core/interaction.js";
import type { JobTable } from "../kairo/ecritures.js";

export const TASK_TABLE = "mcp_task";

export type TaskState = "input_required" | "started" | "declined" | "errored" | "cancelled";

export interface TaskRow {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  state: TaskState;
  input_key: string | null;
  input_request: ElicitRequest | null;
  job_table: JobTable | null;
  job_id: string | null;
  /** Résultat figé d'une tâche close sans travail (refus de la personne, erreur au lancement). */
  outcome: Record<string, unknown> | null;
  status_message: string | null;
  created_at: string;
  updated_at: string;
  input_expires_at: string;
}

const COLUMNS = "id,tool,args,state,input_key,input_request,job_table,job_id,outcome,status_message,created_at,updated_at,input_expires_at";

/** La table n'existe pas (encore) dans cette base : PostgREST `PGRST205`, Postgres `42P01`. */
export function isMissingTable(error: { code?: string; message?: string } | null): boolean {
  return !!error && (error.code === "PGRST205" || error.code === "42P01");
}

export class TaskStoreUnavailable extends Error {
  constructor() {
    super("mcp_task absente (migration 186 non appliquée)");
    this.name = "TaskStoreUnavailable";
  }
}

export async function createTask(
  sb: SupabaseClient,
  t: { id: string; tool: string; args: Record<string, unknown>; inputKey: string; inputRequest: ElicitRequest; inputExpiresAt: string },
): Promise<TaskRow> {
  const { data, error } = await sb
    .from(TASK_TABLE)
    .insert({
      id: t.id,
      tool: t.tool,
      args: t.args,
      state: "input_required",
      input_key: t.inputKey,
      input_request: t.inputRequest,
      input_expires_at: t.inputExpiresAt,
    })
    .select(COLUMNS)
    .single();
  if (isMissingTable(error)) throw new TaskStoreUnavailable();
  if (error) throw fromDbError(error);
  return data as unknown as TaskRow;
}

/** La tâche du compte (RLS) — null si inconnue, d'un autre compte, ou table absente. */
export async function getTask(sb: SupabaseClient, id: string): Promise<TaskRow | null> {
  const { data, error } = await sb.from(TASK_TABLE).select(COLUMNS).eq("id", id).maybeSingle();
  if (isMissingTable(error)) return null;
  if (error) throw fromDbError(error);
  return (data as unknown as TaskRow | null) ?? null;
}

/**
 * Transition CONDITIONNELLE (`where state = from`) : deux `tasks/update` concurrents n'appliquent
 * qu'une seule transition ; rend la ligne après coup, ou null si la tâche avait déjà bougé.
 */
export async function transition(
  sb: SupabaseClient,
  id: string,
  from: TaskState,
  patch: Partial<Pick<TaskRow, "state" | "job_table" | "job_id" | "outcome" | "status_message">>,
): Promise<TaskRow | null> {
  const { data, error } = await sb.from(TASK_TABLE).update(patch).eq("id", id).eq("state", from).select(COLUMNS);
  if (error) throw fromDbError(error);
  const [row] = (data ?? []) as unknown as TaskRow[];
  return row ?? null;
}
