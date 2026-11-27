/**
 * Côté navigateur : une lecture de `lib/read-registry.ts` par `POST /lecture/<nom>`, hors de la file des
 * actions serveur de Next (pourquoi : en tête de `lib/read-registry.ts`). Mêmes arguments, même résultat
 * (en JSON) ; une réponse refusée rejette, comme une action qui échoue.
 */
import type { ReadName, Reads } from "./read-registry";

export async function read<K extends ReadName>(name: K, ...args: Parameters<Reads[K]>): Promise<Awaited<ReturnType<Reads[K]>>> {
  const res = await fetch(`/lecture/${name}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(args),
    credentials: "same-origin",
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`lecture ${name} : ${res.status}`);
  return (await res.json()) as Awaited<ReturnType<Reads[K]>>;
}

const taken = new WeakSet<object>();

/**
 * Une lecture lancée par la page serveur et passée en promesse (React 19), prise UNE fois dans tout le
 * navigateur (chantier perf-donnees, 27/11) : un composant remonté, ou un écran repris du cache des écrans,
 * reçoit la même promesse déjà servie — il doit relire, pas remontrer une vieille lecture. Reçue du serveur,
 * c'est un « thenable » de React dont `.then` ne rend pas de promesse : on en refait une vraie.
 */
export function takeOnce<T>(preload: PromiseLike<T> | undefined): Promise<T> | undefined {
  if (!preload || taken.has(preload)) return undefined;
  taken.add(preload);
  return Promise.resolve(preload);
}
