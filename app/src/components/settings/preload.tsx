"use client";

/**
 * Réglages : les lectures des sections, lancées par la page serveur dès la requête (QA du 27/10).
 *
 * Chaque section lisait ses données par une action serveur au montage ; Next exécute les actions
 * d'une page l'une après l'autre — huit lectures en file, 2 à 3 s après l'affichage (fin à 4,3 à
 * 8,9 s en prod). La page les lance en parallèle et passe les promesses (React 19) ; une section prend
 * la sienne au premier chargement (`takePreload`) puis relit comme avant (après un changement,
 * « Réessayer ») — par `POST /lecture/<nom>` pour les lectures de `lib/read-registry.ts`, hors de la
 * file des actions (chantier fluidité, 24/11/2026). Hors de la page (ou sans préchargement) :
 * `undefined`, la relecture.
 */
import { createContext, useCallback, useContext, useRef, type ReactNode } from "react";
import type { ConnectedAppsState } from "@/lib/oauth-consent";
import type { McpPreferenceState } from "@/lib/mcp-preference";
import type { ApplyStatsResult, BillingSummary, LaunchStatsResult, SentinelRunsResult } from "@/lib/data-actions";
import type { GmailState } from "@/lib/mail-gmail";
import type { SourcesState } from "@/lib/sources";
import type { DocumentsLoad } from "@/lib/account-documents-actions";
import { primeDocuments } from "@/components/documents/documents";

export type SettingsPreload = {
  sources: Promise<SourcesState>;
  gmail: Promise<GmailState>;
  apps: Promise<ConnectedAppsState>;
  billing: Promise<BillingSummary>;
  /** Lu par le store partagé des documents (`components/documents/documents.tsx`), pas par une section. */
  documents: Promise<DocumentsLoad>;
  /**
   * Chantier perf-donnees (27/11) : ces quatre-là partaient au montage de leur section, après la page
   * (2 à 3 vagues de plus, ~0,5 s sur le banc). Les trois du propriétaire ne sont lues que pour lui.
   */
  mcp: Promise<McpPreferenceState>;
  launch: Promise<LaunchStatsResult>;
  sentinel: Promise<SentinelRunsResult>;
  /** La période par défaut de la section (30 jours) ; une autre période se relit. */
  applyStats: Promise<ApplyStatsResult>;
};

type Taken = { [K in keyof SettingsPreload]?: SettingsPreload[K] };

const Ctx = createContext<{ current: Taken } | null>(null);

export function SettingsPreloadProvider({ preload, children }: { preload?: SettingsPreload; children: ReactNode }) {
  // Une copie par page affichée : une promesse ne sert qu'au premier chargement de sa section.
  const left = useRef<Taken>({ ...preload });
  // Navigateur seulement : sur le serveur, ce store de module est partagé entre les requêtes.
  if (typeof window !== "undefined" && left.current.documents) {
    primeDocuments(Promise.resolve(left.current.documents));
    delete left.current.documents;
  }
  return <Ctx.Provider value={left}>{children}</Ctx.Provider>;
}

/** La lecture préchargée de cette section, une seule fois ; ensuite `undefined` (la section relit). Stable. */
export function useTakePreload<K extends keyof SettingsPreload>(key: K): () => SettingsPreload[K] | undefined {
  const left = useContext(Ctx);
  return useCallback(() => {
    if (!left) return undefined;
    const p = left.current[key];
    delete left.current[key];
    // Reçue du serveur, la promesse est un « thenable » de React dont `.then` ne rend pas de nouvelle
    // promesse (`.then(…).catch(…)` lèverait) : on en refait une vraie.
    return p === undefined ? undefined : (Promise.resolve(p) as SettingsPreload[K]);
  }, [left, key]);
}
