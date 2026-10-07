/** Quel remplissage vivant une page de formulaire sert-elle ? Module pur. */
import type { RunSummary } from "@kairo/lib/copilot";

/** Identifiant d'annonce dans une adresse Greenhouse (`token=`, `gh_jid=`, `/jobs/<id>`). */
function jobIdOf(url: string | null): string | null {
  if (!url) return null;
  return [/[?&]gh_jid=(\d+)/, /\/jobs\/(\d+)/, /[?&]token=(\d+)/].map((rx) => rx.exec(url)?.[1]).find(Boolean) ?? null;
}

/**
 * Le remplissage dont le formulaire est cette annonce (`jobRef` = `<board>/<id>`). Plusieurs
 * candidats (ne devrait pas arriver : un seul remplissage vivant par candidature) : aucun.
 */
export function runForJob(runs: RunSummary[], jobRef: string): RunSummary | null {
  const id = jobRef.split("/").pop();
  if (!id) return null;
  const hits = runs.filter((r) => jobIdOf(r.formUrl) === id || jobIdOf(r.openUrl) === id);
  return hits.length === 1 ? hits[0] : null;
}
