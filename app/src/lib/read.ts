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
