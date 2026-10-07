/**
 * Espaces qui ont des candidatures suivies, hors de l'espace courant : sert à
 * l'état vide du Pipeline (« N candidatures dans Stages — y aller »).
 * Pur (pas de React, pas de store) pour être testé seul.
 */
import { SPACE_IDS } from "./constants";
import type { Space } from "./types";

export interface TrackedSpaces {
  opportunities: Record<string, { space: Space }>;
  applications: Record<string, unknown>;
}

export function otherSpacesWithApplications(
  state: TrackedSpaces,
  space: Space,
): { id: Space; count: number }[] {
  const counts = new Map<Space, number>();
  for (const [id, opp] of Object.entries(state.opportunities)) {
    if (opp.space === space || !state.applications[id]) continue;
    counts.set(opp.space, (counts.get(opp.space) ?? 0) + 1);
  }
  return SPACE_IDS.filter((id) => id !== space && (counts.get(id) ?? 0) > 0).map((id) => ({
    id,
    count: counts.get(id)!,
  }));
}
