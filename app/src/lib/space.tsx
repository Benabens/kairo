"use client";

/**
 * Espace global (Stages / Jobs / Programmes) — état de navigation partagé,
 * persistant. Séparé du store de données : c'est un filtre transversal aux
 * pages Aujourd'hui / Inbox / Pipeline.
 *
 * Deux mémoires, la même clé : localStorage (historique) et un cookie, que le
 * serveur lit pour rendre tout de suite les lignes du bon espace (`initial`).
 * Hydratation : on part de ce que le serveur a lu ; un navigateur qui n'a
 * encore que localStorage (avant le 01/10/2026) rattrape après montage et pose
 * le cookie pour la fois suivante.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { DEFAULT_SPACE, isSpace, SPACE_STORAGE_KEY } from "./constants";
import type { Space } from "./types";

const COOKIE_MAX_AGE_S = 60 * 60 * 24 * 365;

interface SpaceContextValue {
  space: Space;
  setSpace: (space: Space) => void;
}

const SpaceContext = createContext<SpaceContextValue | null>(null);

function remember(space: Space): void {
  try {
    localStorage.setItem(SPACE_STORAGE_KEY, space);
  } catch {
    /* localStorage indisponible (mode privé) — le cookie et l'état de session suffisent */
  }
  document.cookie = `${SPACE_STORAGE_KEY}=${space}; path=/; max-age=${COOKIE_MAX_AGE_S}; samesite=lax`;
}

export function SpaceProvider({ initial = DEFAULT_SPACE, children }: { initial?: Space; children: ReactNode }) {
  const [space, setSpaceState] = useState<Space>(initial);

  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(SPACE_STORAGE_KEY);
    } catch {
      /* mode privé */
    }
    if (saved && isSpace(saved)) {
      if (saved !== initial) setSpaceState(saved);
      remember(saved); // pose le cookie si le navigateur n'avait que localStorage
    }
  }, [initial]);

  const setSpace = useCallback((next: Space) => {
    setSpaceState(next);
    remember(next);
  }, []);

  const value = useMemo(() => ({ space, setSpace }), [space, setSpace]);
  return <SpaceContext.Provider value={value}>{children}</SpaceContext.Provider>;
}

export function useSpace(): SpaceContextValue {
  const ctx = useContext(SpaceContext);
  if (!ctx) throw new Error("useSpace hors de SpaceProvider");
  return ctx;
}
