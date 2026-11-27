"use client";

import { useEffect, useState } from "react";

/**
 * Morceaux de l'app chargés à part et préchargés « au repos » (chantier chargement, 27/11/2026).
 *
 * Les fenêtres du shell (fiche d'une offre, fiche d'un contact, palette ⌘K) ne servent qu'après un
 * clic : leur code ne fait plus partie du premier chargement de chaque écran. Pour que le clic reste
 * instantané, on le télécharge dès que le navigateur est au repos après l'affichage (ou au plus tard
 * `timeoutMs` après), une seule fois par chargement.
 *
 * Pourquoi pas `next/dynamic` : c'est `React.lazy`, qui suspend au PREMIER rendu même quand le fichier
 * est déjà téléchargé, et React 19 retient l'affichage d'une Suspense ~300 ms. Mesuré sur le banc :
 * première ouverture de la palette 330-360 ms (5 ms avant le chantier). Ici, le module arrivé est gardé
 * et rendu directement : aucune suspension, première ouverture aussi rapide que les suivantes.
 */
type Load<M> = () => Promise<M>;

const ready = new Map<Load<unknown>, unknown>();
const pending = new Map<Load<unknown>, Promise<unknown>>();

/** Le chargement de `load`, lancé une seule fois (relancé au prochain appel s'il a échoué). */
function ensure<M>(load: Load<M>): Promise<M> {
  let p = pending.get(load) as Promise<M> | undefined;
  if (!p) {
    p = load().then(
      (m) => {
        ready.set(load, m);
        return m;
      },
      (e: unknown) => {
        pending.delete(load);
        throw e;
      },
    );
    pending.set(load, p);
  }
  return p;
}

/** Lance `load` tout de suite, sans jamais lever (un échec se rejouera au prochain besoin). */
export function preloadNow<M>(load: Load<M>): void {
  ensure(load).catch(() => {});
}

function whenIdle(run: () => void, timeoutMs: number): () => void {
  if (typeof window.requestIdleCallback === "function") {
    const handle = window.requestIdleCallback(run, { timeout: timeoutMs });
    return () => window.cancelIdleCallback(handle);
  }
  const handle = window.setTimeout(run, Math.min(timeoutMs, 1200));
  return () => window.clearTimeout(handle);
}

/**
 * Le module de `load` une fois arrivé, `null` avant. Le chargement part au repos du navigateur, ou
 * tout de suite quand `now` est vrai (fenêtre demandée avant le repos). `load` doit être une fonction
 * stable, déclarée au niveau du module (`const loadX = () => import("./x")`).
 */
export function useIdleModule<M>(load: Load<M>, now = false, timeoutMs = 3000): M | null {
  const [mod, setMod] = useState<M | null>(() => (ready.has(load) ? (ready.get(load) as M) : null));
  useEffect(() => {
    if (mod) return;
    let live = true;
    const go = () => {
      ensure(load).then(
        (m) => {
          if (live) setMod(() => m);
        },
        () => {},
      );
    };
    if (now) {
      go();
      return () => {
        live = false;
      };
    }
    const cancel = whenIdle(go, timeoutMs);
    return () => {
      live = false;
      cancel();
    };
  }, [load, now, mod, timeoutMs]);
  return mod;
}
