/**
 * Préchargement « au repos » d'un morceau de l'app chargé à part (chantier chargement, 27/11/2026).
 *
 * Les fenêtres du shell (fiche d'une offre, fiche d'un contact, palette ⌘K) ne servent qu'après un
 * clic : leur code ne fait plus partie du premier chargement de chaque écran. Pour que le clic reste
 * instantané, on le télécharge dès que le navigateur est au repos après l'affichage (ou au plus tard
 * `timeoutMs` après), une seule fois par chargement. `load` est la fonction `() => import(...)`
 * passée aussi à `next/dynamic` : le même module, donc le même fichier, déjà en cache au clic.
 */
type Load = () => Promise<unknown>;

const started = new WeakSet<Load>();

/** Lance `load` une fois, sans jamais lever (une erreur réseau se rejouera au clic, par `next/dynamic`). */
export function preloadNow(load: Load): void {
  if (started.has(load)) return;
  started.add(load);
  load().catch(() => started.delete(load));
}

/** Lance `load` au repos du navigateur. Rend la fonction d'annulation (pour un `useEffect`). */
export function preloadWhenIdle(load: Load, timeoutMs = 3000): () => void {
  if (typeof window === "undefined") return () => {};
  const run = () => preloadNow(load);
  if (typeof window.requestIdleCallback === "function") {
    const handle = window.requestIdleCallback(run, { timeout: timeoutMs });
    return () => window.cancelIdleCallback(handle);
  }
  const handle = window.setTimeout(run, Math.min(timeoutMs, 1200));
  return () => window.clearTimeout(handle);
}
