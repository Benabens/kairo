"use client";

import { toast } from "sonner";
import type { AppStore } from "./store";

/**
 * Déclenche un scan avec le toast de progression — point d'entrée unique
 * (topbar, ⌘K, réglages, inbox vide) pour que le message reflète toujours
 * le vrai résultat du run.
 */
export function runScan(store: AppStore): void {
  toast.promise(store.scanNow(), {
    loading: "Scan en cours — LinkedIn, Indeed, sources custom…",
    success: (run) =>
      run.newCount === 0
        ? "Scan terminé · aucune nouvelle opportunité"
        : `Scan terminé · ${run.newCount} ${run.newCount > 1 ? "nouvelles opportunités" : "nouvelle opportunité"}`,
    error: "Un scan est déjà en cours",
  });
}
