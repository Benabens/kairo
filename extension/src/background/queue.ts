/**
 * La file « À envoyer » — module pur.
 *
 * Un lot ouvre d'ordinaire tous ses remplissages à la fois. En file, ils passent UN PAR UN
 * devant la personne : elle relit, envoie (ou passe), puis demande la suivante. Rien ne
 * s'ouvre tout seul, rien ne s'envoie tout seul.
 *
 * La file ne garde que ce que le serveur ne sait pas : quels remplissages elle a déjà eus
 * devant elle. L'ordre, les titres et ce qui vit encore se relisent côté Kairo à chaque pas.
 */
export interface Queue {
  batchId: string;
  /** Combien de candidatures la file comptait à son ouverture. */
  total: number;
  /** Les remplissages déjà passés devant la personne, dans l'ordre (le dernier : l'actuel). */
  seen: string[];
}

/** Ce que la file lit d'un remplissage (une part de `RunSummary`). */
export interface QueuedRun {
  id: string;
  batchId: string | null;
  position: number;
  job: { title: string | null; company: string | null };
}

export interface QueueView {
  /** Rang de la candidature de cet onglet dans la file, à partir de 1. */
  position: number;
  total: number;
  /** Celle qui vient ensuite ; null : c'était la dernière. */
  next: { title: string | null; company: string | null } | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ordered = (batchId: string, live: QueuedRun[]): QueuedRun[] =>
  live.filter((r) => r.batchId === batchId).sort((a, b) => a.position - b.position);

/** Ouvre la file d'un lot sur son premier remplissage vivant ; null : rien à enchaîner. */
export function startQueue<R extends QueuedRun>(batchId: string, live: R[]): { queue: Queue; first: R } | null {
  const runs = ordered(batchId, live) as R[];
  if (runs.length === 0) return null;
  return { queue: { batchId, total: runs.length, seen: [runs[0].id] }, first: runs[0] };
}

/**
 * Celle qui vient après `runId` : la suivante déjà ouverte par la file si elle vit encore (un
 * second clic, ou un retour sur un onglet d'avant, ramène CET onglet — jamais un doublon),
 * sinon le premier remplissage vivant qu'elle n'a pas encore eu devant elle. Une candidature
 * passée sans être envoyée vit toujours, mais ne revient pas dans cette file.
 */
export function followerOf<R extends QueuedRun>(queue: Queue, runId: string, live: R[]): R | null {
  const runs = ordered(queue.batchId, live) as R[];
  const rank = queue.seen.indexOf(runId);
  if (rank < 0) return null;
  const later = queue.seen.slice(rank + 1);
  const reopened = later.map((id) => runs.find((r) => r.id === id)).find((r) => r !== undefined);
  return reopened ?? runs.find((r) => !queue.seen.includes(r.id)) ?? null;
}

/** Ce remplissage passe devant la personne. */
export function advance(queue: Queue, runId: string): Queue {
  return queue.seen.includes(runId) ? queue : { ...queue, seen: [...queue.seen, runId] };
}

/** Où en est la file, vue de l'onglet de ce remplissage ; null : il n'en fait pas partie. */
export function queueView(queue: Queue | null, runId: string, live: QueuedRun[]): QueueView | null {
  const rank = queue ? queue.seen.indexOf(runId) : -1;
  if (!queue || rank < 0) return null;
  const next = followerOf(queue, runId, live);
  return { position: rank + 1, total: Math.max(queue.total, queue.seen.length), next: next ? { title: next.job.title, company: next.job.company } : null };
}

/** Une file relue du stockage de session : la sienne, entière, ou rien. */
export function readQueue(stored: unknown): Queue | null {
  const q = stored as Partial<Queue> | null | undefined;
  if (!q || typeof q !== "object" || typeof q.batchId !== "string" || !UUID.test(q.batchId)) return null;
  if (!Number.isInteger(q.total) || (q.total as number) < 1) return null;
  if (!Array.isArray(q.seen) || !q.seen.every((id) => typeof id === "string")) return null;
  return { batchId: q.batchId, total: q.total as number, seen: [...q.seen] };
}
