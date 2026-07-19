"use client";

/**
 * Espace global (Stages / Jobs / Programmes) — état de navigation partagé,
 * persistant via localStorage. Séparé du store de données : c'est un filtre
 * transversal aux pages Inbox / Pipeline (Aujourd'hui couvre les 3).
 *
 * Hydratation : on part du défaut côté serveur, puis on relit localStorage
 * après montage → aucun mismatch SSR.
 */
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { DEFAULT_SPACE, isSpace } from "./constants";
import type { Space } from "./types";

const STORAGE_KEY = "kairo-space";

interface SpaceContextValue {
  space: Space;
  setSpace: (space: Space) => void;
}

const SpaceContext = createContext<SpaceContextValue | null>(null);

export function SpaceProvider({ children }: { children: ReactNode }) {
  const [space, setSpaceState] = useState<Space>(DEFAULT_SPACE);

  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && isSpace(saved)) setSpaceState(saved);
  }, []);

  function setSpace(next: Space) {
    setSpaceState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* localStorage indisponible (mode privé) — l'état de session suffit */
    }
  }

  return (
    <SpaceContext.Provider value={{ space, setSpace }}>
      {children}
    </SpaceContext.Provider>
  );
}

export function useSpace(): SpaceContextValue {
  const ctx = useContext(SpaceContext);
  if (!ctx) throw new Error("useSpace hors de SpaceProvider");
  return ctx;
}
