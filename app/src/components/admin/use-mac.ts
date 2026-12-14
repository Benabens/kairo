"use client";

import { useSyncExternalStore } from "react";

/** Mac (⌘) ou autre (Ctrl) : lu dans le navigateur. */
export function isMacPlatform(): boolean {
  return /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);
}
const noSubscribe = () => () => {};

/** Vrai sur un Mac ; « Mac » au rendu serveur (le premier rendu du navigateur corrige sans écart d'hydratation). */
export function useMac(): boolean {
  return useSyncExternalStore(noSubscribe, isMacPlatform, () => true);
}
