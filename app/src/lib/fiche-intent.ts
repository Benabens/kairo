/**
 * Une action demandée depuis une liste, jouée par la fiche à son ouverture (proposition « AIApply »,
 * 25/10/2026). « Postuler » dans une rangée de l'Inbox ouvre la fiche de l'offre et y lance le
 * copilote : la fiche garde toutes ses questions d'abord (déjà en process, trop tôt pour repostuler,
 * extension absente, agrégateur sans formulaire officiel) — la liste ne les contourne jamais.
 * Une seule demande à la fois, consommée par la fiche de CETTE offre ; aucune persistance.
 */
import type { ActionId } from "./actions";

let pending: { id: string; action: ActionId } | null = null;

/** À appeler juste avant d'ouvrir la fiche de `id`. */
export function requestFicheAction(id: string, action: ActionId): void {
  pending = { id, action };
}

/** La fiche de `id` reprend la demande qui lui est adressée (une fois). Une demande pour une autre offre est jetée. */
export function takeFicheAction(id: string): ActionId | null {
  const p = pending;
  pending = null;
  return p && p.id === id ? p.action : null;
}
