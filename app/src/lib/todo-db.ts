/**
 * « À faire » en base (`todo`, migration 130) : une ligne par tâche écrite, une ligne par tâche
 * auto vue. Le client est injecté (cookies du compte : la RLS ne rend que ses lignes).
 *
 * Table absente — la 130 n'est pas encore appliquée : `available: false`, sans erreur ; l'écran
 * garde alors la liste dans le navigateur (components/today/use-todos.ts).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { cleanTodoText, isAutoKey, TODO_MAX_ROWS, type TodoItem, type TodoState } from "./todo";

export type TodoRead = { available: true; state: TodoState } | { available: false };

interface TodoRow {
  id: string;
  text: string | null;
  auto_key: string | null;
  done_at: string | null;
  created_at: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isTodoId(id: unknown): id is string {
  return typeof id === "string" && UUID.test(id);
}

function isIso(v: unknown): v is string {
  return typeof v === "string" && v.length <= 40 && !Number.isNaN(Date.parse(v));
}

function isMissingTable(error: { code?: string }): boolean {
  return error.code === "PGRST205" || error.code === "42P01";
}

export async function readTodos(sb: SupabaseClient): Promise<TodoRead> {
  const { data, error } = await sb
    .from("todo")
    .select("id,text,auto_key,done_at,created_at")
    .order("created_at", { ascending: true })
    .limit(TODO_MAX_ROWS);
  if (error) {
    if (isMissingTable(error)) return { available: false };
    throw new Error(error.message);
  }
  const items: TodoItem[] = [];
  const acks: Record<string, string> = {};
  for (const r of (data ?? []) as TodoRow[]) {
    if (r.auto_key && r.done_at) acks[r.auto_key] = r.done_at;
    else if (r.text) items.push({ id: r.id, text: r.text, createdAt: r.created_at, doneAt: r.done_at });
  }
  return { available: true, state: { items, acks } };
}

/** Une tâche écrite, avec l'identifiant choisi par le client (l'écran l'affiche avant la réponse). */
export async function insertTodo(sb: SupabaseClient, item: TodoItem): Promise<void> {
  const text = cleanTodoText(item.text);
  if (!isTodoId(item.id) || !text || !isIso(item.createdAt) || (item.doneAt !== null && !isIso(item.doneAt))) {
    throw new Error("tâche invalide");
  }
  const { error } = await sb.from("todo").insert({ id: item.id, text, created_at: item.createdAt, done_at: item.doneAt });
  if (error) throw new Error(/todo_cap/.test(error.message) ? "1 000 tâches au plus : supprime les anciennes terminées." : error.message);
}

export async function updateTodoDone(sb: SupabaseClient, id: string, doneAt: string | null): Promise<void> {
  if (!isTodoId(id) || (doneAt !== null && !isIso(doneAt))) throw new Error("tâche invalide");
  const { error } = await sb.from("todo").update({ done_at: doneAt }).eq("id", id).not("text", "is", null);
  if (error) throw new Error(error.message);
}

export async function deleteTodo(sb: SupabaseClient, id: string): Promise<void> {
  if (!isTodoId(id)) throw new Error("tâche invalide");
  const { error } = await sb.from("todo").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

/** La personne a coché une tâche auto : sa clé est gardée (une fois par compte). */
export async function seeAutoTask(sb: SupabaseClient, key: string): Promise<void> {
  if (!isAutoKey(key)) throw new Error("clé invalide");
  const { error } = await sb.from("todo").upsert({ auto_key: key, done_at: new Date().toISOString() }, { onConflict: "user_id,auto_key" });
  if (error) throw new Error(error.message);
}

/** Décocher une tâche auto (Annuler), ou oublier des clés devenues inutiles. */
export async function unseeAutoTasks(sb: SupabaseClient, keys: string[]): Promise<void> {
  const valid = keys.filter(isAutoKey).slice(0, 200);
  if (valid.length === 0) return;
  const { error } = await sb.from("todo").delete().in("auto_key", valid);
  if (error) throw new Error(error.message);
}
