/**
 * Raccourcis clavier des écrans Questions (liste, fiche, série) : un raccourci ne se déclenche
 * jamais pendant une saisie, et Entrée / Espace gardent leur sens sur un lien ou un bouton.
 */

/** La personne tape dans un champ : aucun raccourci. */
export function typingIn(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return Boolean(el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)));
}

/** Le focus est sur un contrôle : Entrée et Espace l'actionnent, pas le raccourci de la page. */
export function onControl(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return Boolean(el && ["A", "BUTTON", "SUMMARY"].includes(el.tagName));
}
