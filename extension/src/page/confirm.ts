/**
 * L'envoi d'un remplissage n'est marqué que si SON clic sur le bouton final a été observé — une
 * adresse de confirmation ne prouve rien (c'est l'auteur du lien qui la choisit). Module pur.
 */
import type { RunState } from "@kairo/lib/copilot";

/** Les états où elle peut cliquer « Envoyer » sur un formulaire que le copilote tient. */
const AT_WORK: readonly RunState[] = ["reading", "resolving", "filling", "review"];

/**
 * `marked` : la marque laissée par l'agent au moment du clic (gardée sur l'appareil, elle
 * survit au déchargement de la page et à une mise à jour de l'extension). Une relecture du
 * formulaire en cours (script réinjecté, test du 17/10, point 28) ne la rend pas caduque.
 */
export function sentByHer(state: RunState, marked: boolean): boolean {
  return state === "unconfirmed" || (marked && AT_WORK.includes(state));
}
