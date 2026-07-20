"use client";

import { toast } from "sonner";
import type { AppStore } from "./store";

/**
 * Déclenche un scan avec le toast de progression — point d'entrée unique
 * (topbar, ⌘K, réglages, inbox vide). Le message de succès vient du store :
 * lancement GitHub Actions réel, mode dégradé sans token, ou simulation mocks.
 */
export function runScan(store: AppStore): void {
  toast.promise(store.scanNow(), {
    loading: "Déclenchement du scan…",
    success: (message: string) => message,
    error: (err: unknown) =>
      err instanceof Error ? err.message : "Échec du déclenchement du scan",
  });
}
