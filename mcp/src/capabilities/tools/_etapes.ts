/**
 * Étapes du Pipeline acceptées en entrée (`changer_etape`, `changer_etape_lot`) — fichier privé du
 * dossier (`_*.ts` : jamais chargé comme capacité).
 */
import { KairoError } from "../../core/errors.js";
import { WRITABLE_STATUSES, type WritableStatus } from "../../kairo/ecritures.js";
import { stepLabel } from "./_ecriture.js";

/** Valeur du schéma ou libellé FR de la colonne (insensible à la casse et aux accents). */
const ALIASES: Record<string, WritableStatus> = {
  saved: "saved",
  repere: "saved",
  wishlist: "saved",
  applied: "applied",
  candidate: "applied",
  postule: "applied",
  followed_up: "followed_up",
  relance: "followed_up",
  replied: "replied",
  reponse: "replied",
  "test en ligne": "replied",
  "test en ligne passe": "replied",
  interview: "interview",
  entretien: "interview",
  offer: "offer",
  offre: "offer",
  rejected: "rejected",
  refuse: "rejected",
  ghosted: "ghosted",
  "sans nouvelles": "ghosted",
};

function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .trim()
    .toLowerCase();
}

export const ETAPE_DESCRIPTION =
  "Étape cible : saved / applied / followed_up / replied / interview / offer / rejected / ghosted, ou son libellé FR.";

/** L'étape demandée, ou `entree_invalide` avec la liste des étapes possibles. */
export function etapeCible(etape: string): WritableStatus {
  const target = ALIASES[fold(etape)];
  if (!target) {
    throw new KairoError(
      "entree_invalide",
      `Étape inconnue « ${etape} ». Étapes possibles : ${WRITABLE_STATUSES.map(stepLabel).join(", ")}.`,
    );
  }
  return target;
}
