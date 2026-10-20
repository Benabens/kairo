/**
 * « Mon CV » — enregistrer un Découpage corrigé sans perdre une Fiche (module pur).
 *
 * Une ligne retrouvée (même texte, à la casse et aux espaces près) garde son identifiant, donc
 * sa Fiche et sa proposition. Une ligne qui n'est plus dans le CV est retirée si elle porte
 * une Fiche (gardée, « hors du CV actuel »), supprimée sinon. L'en-tête n'est jamais enregistré.
 * La RPC `cv_split_save` (migration 165) applique le plan d'un seul coup.
 */
import { foldText } from "./sheet";
import type { DraftLine, LineKind } from "./split";

export const MAX_LINES = 300;

export interface SavedLine {
  id: string;
  text: string;
  retiredAt: string | null;
  /** La ligne porte une Fiche ou une proposition : elle ne se supprime pas en silence. */
  hasContent: boolean;
}

export interface PlannedLine {
  id: string;
  new: boolean;
  position: number;
  kind: LineKind;
  section: string;
  text: string;
  parent_id: string;
}

export interface SplitPlan {
  lines: PlannedLine[];
  retire: string[];
  remove: string[];
}

export function planSplit(existing: SavedLine[], drafts: DraftLine[], newId: () => string): SplitPlan {
  const kept = drafts.filter((d): d is DraftLine & { kind: LineKind } => d.kind !== "header" && d.text.trim() !== "");
  if (kept.length > MAX_LINES) throw new Error(`Un CV tient en ${MAX_LINES} lignes au plus : fusionne des puces avant d'enregistrer.`);
  const free = [...existing];
  const idOf = new Map<string, string>();
  const lines: PlannedLine[] = kept.map((d, position) => {
    const at = free.findIndex((s) => foldText(s.text) === foldText(d.text));
    const match = at >= 0 ? free.splice(at, 1)[0] : null;
    const id = match?.id ?? newId();
    idOf.set(d.key, id);
    return { id, new: match === null, position, kind: d.kind, section: d.section ?? "", text: d.text.trim(), parent_id: "" };
  });
  kept.forEach((d, i) => {
    if (d.parentKey) lines[i].parent_id = idOf.get(d.parentKey) ?? "";
  });
  return {
    lines,
    retire: free.filter((s) => s.hasContent && !s.retiredAt).map((s) => s.id),
    remove: free.filter((s) => !s.hasContent).map((s) => s.id),
  };
}
