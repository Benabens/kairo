"use client";

/**
 * « À faire » côté écran : l'état, les gestes, et où il vit.
 *
 * - En base (`todo`, migration 130) quand elle est là : chaque geste s'applique tout de suite à
 *   l'écran (optimiste) puis part au serveur ; un échec annule et le dit.
 * - Sinon (fixtures, ou 130 pas encore appliquée) : dans ce navigateur (localStorage, une clé
 *   par compte). Le jour où la table apparaît, ce qui était dans le navigateur y passe une fois.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  addTodoAction,
  deleteTodoAction,
  fetchTodos,
  seeAutoTaskAction,
  setTodoDoneAction,
  unseeAutoTasksAction,
} from "@/lib/data-actions";
import { cleanTodoText, EMPTY_TODO_STATE, parseTodoState, type TodoItem, type TodoState } from "@/lib/todo";
import type { TodoRead } from "@/lib/todo-db";

const STORAGE = "kairo-todo:v1";

function storageKey(user: string): string {
  return `${STORAGE}:${user}`;
}

function readLocal(user: string): TodoState {
  try {
    const raw = localStorage.getItem(storageKey(user));
    return raw ? parseTodoState(JSON.parse(raw)) : EMPTY_TODO_STATE;
  } catch {
    return EMPTY_TODO_STATE;
  }
}

function writeLocal(user: string, state: TodoState | null): void {
  try {
    if (state === null) localStorage.removeItem(storageKey(user));
    else localStorage.setItem(storageKey(user), JSON.stringify(state));
  } catch {
    /* navigation privée, quota : la liste tient le temps de la page */
  }
}

function newId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (Number(c) ^ (Math.random() * 16) >> (Number(c) / 4)).toString(16));
}

export type TodoStore = "db" | "local";

export interface Todos {
  state: TodoState;
  /** Faux tant que la liste du navigateur n'est pas lue (rendu serveur, premier passage). */
  ready: boolean;
  where: TodoStore;
  add(text: string): TodoItem | null;
  setDone(id: string, done: boolean): void;
  remove(id: string): TodoItem | null;
  restore(item: TodoItem): void;
  see(key: string): void;
  unsee(key: string): void;
  /** Oublier des clés vues devenues inutiles (la tâche n'existe plus depuis longtemps). */
  forget(keys: string[]): void;
}

export function useTodos(seed: TodoRead | null, user: string): Todos {
  const [where, setWhere] = useState<TodoStore>(seed?.available ? "db" : "local");
  const [state, setState] = useState<TodoState>(seed?.available ? seed.state : EMPTY_TODO_STATE);
  const [ready, setReady] = useState<boolean>(seed?.available === true);
  const stateRef = useRef(state);
  stateRef.current = state;

  // Lecture échouée au serveur (seed null) : on redemande une fois ; sans base, le navigateur.
  useEffect(() => {
    if (seed !== null) return;
    let cancelled = false;
    fetchTodos()
      .then((r) => {
        if (cancelled) return;
        if (r.available) {
          setWhere("db");
          setState(r.state);
          setReady(true);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [seed]);

  // Navigateur : lu après le montage (jamais au rendu serveur, pas de décalage d'hydratation).
  useEffect(() => {
    if (where !== "local") return;
    setState(readLocal(user));
    setReady(true);
  }, [where, user]);

  // La base vient d'apparaître : ce que le navigateur gardait y passe une fois, puis il l'oublie.
  useEffect(() => {
    if (where !== "db") return;
    const local = readLocal(user);
    if (local.items.length === 0 && Object.keys(local.acks).length === 0) return;
    (async () => {
      const known = new Set(stateRef.current.items.map((i) => i.id));
      const moved: TodoItem[] = [];
      for (const it of local.items) {
        if (known.has(it.id)) continue;
        const res = await addTodoAction(it);
        if (!res.ok) return; // on réessaiera au prochain passage ; rien n'est perdu
        moved.push(it);
      }
      for (const key of Object.keys(local.acks)) await seeAutoTaskAction(key);
      writeLocal(user, null);
      setState((s) => ({ items: [...s.items, ...moved], acks: { ...local.acks, ...s.acks } }));
    })();
  }, [where, user]);

  const commit = useCallback(
    (next: TodoState, send: () => Promise<{ ok: boolean; error?: string }>, failure: string) => {
      const before = stateRef.current;
      setState(next);
      if (where === "local") {
        writeLocal(user, next);
        return;
      }
      send().then((res) => {
        if (res.ok) return;
        setState(before);
        toast.error(failure, { description: res.error });
      });
    },
    [where, user],
  );

  const add = useCallback(
    (raw: string): TodoItem | null => {
      const text = cleanTodoText(raw);
      if (!text) return null;
      const item: TodoItem = { id: newId(), text, createdAt: new Date().toISOString(), doneAt: null };
      const s = stateRef.current;
      commit({ ...s, items: [...s.items, item] }, () => addTodoAction(item), "Tâche non enregistrée.");
      return item;
    },
    [commit],
  );

  const setDone = useCallback(
    (id: string, done: boolean) => {
      const doneAt = done ? new Date().toISOString() : null;
      const s = stateRef.current;
      commit({ ...s, items: s.items.map((i) => (i.id === id ? { ...i, doneAt } : i)) }, () => setTodoDoneAction(id, doneAt), "Tâche non mise à jour.");
    },
    [commit],
  );

  const remove = useCallback(
    (id: string): TodoItem | null => {
      const s = stateRef.current;
      const item = s.items.find((i) => i.id === id) ?? null;
      if (!item) return null;
      commit({ ...s, items: s.items.filter((i) => i.id !== id) }, () => deleteTodoAction(id), "Tâche non supprimée.");
      return item;
    },
    [commit],
  );

  const restore = useCallback(
    (item: TodoItem) => {
      const s = stateRef.current;
      if (s.items.some((i) => i.id === item.id)) return;
      commit({ ...s, items: [...s.items, item] }, () => addTodoAction(item), "Tâche non rétablie.");
    },
    [commit],
  );

  const see = useCallback(
    (key: string) => {
      const s = stateRef.current;
      commit({ ...s, acks: { ...s.acks, [key]: new Date().toISOString() } }, () => seeAutoTaskAction(key), "Tâche non enregistrée.");
    },
    [commit],
  );

  const unsee = useCallback(
    (key: string) => {
      const s = stateRef.current;
      const acks = { ...s.acks };
      delete acks[key];
      commit({ ...s, acks }, () => unseeAutoTasksAction([key]), "Tâche non rétablie.");
    },
    [commit],
  );

  const forget = useCallback(
    (keys: string[]) => {
      if (keys.length === 0) return;
      const s = stateRef.current;
      const acks = { ...s.acks };
      for (const k of keys) delete acks[k];
      commit({ ...s, acks }, () => unseeAutoTasksAction(keys), "Nettoyage de la liste non enregistré.");
    },
    [commit],
  );

  return { state, ready, where, add, setDone, remove, restore, see, unsee, forget };
}
