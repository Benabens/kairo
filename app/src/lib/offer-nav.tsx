"use client";

/**
 * La fiche d'une offre ouverte par-dessus l'écran porte l'adresse de l'offre (`/offres/<id>`).
 *
 * Le store reste la source de vérité (`drawerId`) ; ce module tient l'adresse à jour :
 * - fiche ouverte → nouvelle entrée d'historique `/offres/<id>` (une autre fiche, j / k : remplacée) ;
 * - fiche fermée (Échap, ×, action) → retour à l'écran du dessous (`history.back()`) ;
 * - retour arrière du navigateur → la fiche se ferme ; avancer → elle se rouvre.
 * Au rechargement (ou dans un nouvel onglet), `/offres/<id>` est la page complète de l'offre
 * (`app/(shell)/offres/[id]`).
 *
 * L'entrée est écrite par l'historique NATIF, sans prévenir le routeur de Next : pour lui, l'écran
 * reste celui du dessous (même arbre, même `usePathname`), rien ne se remonte. Prévenu, il
 * rafraîchissait toute la page dès qu'une action serveur de la fiche était en vol — et rendait
 * la page de l'offre sous la fenêtre (constaté le 21/10). L'entrée porte un état nul, que le
 * routeur ignore au retour arrière ou en avançant.
 */
import { useEffect } from "react";
import { offerHref, offerIdFromPath } from "./offer-route";
import { useAppState, useAppStore } from "./store";

interface Overlay {
  /** L'offre dont l'adresse est posée sur l'écran. */
  id: string;
  /** Fermeture par l'app : le retour arrière est parti. */
  closing: boolean;
}

/** La fiche ouverte par-dessus l'écran, et la dernière (pour la rouvrir en avançant). */
let overlay: Overlay | null = null;
let lastOverlayId: string | null = null;

function pushNative(href: string): void {
  History.prototype.pushState.call(window.history, null, "", href);
}

function replaceNative(href: string): void {
  History.prototype.replaceState.call(window.history, null, "", href);
}

/** Vrai quand l'adresse `/offres/<id>` affichée est la page complète de cette offre (pas une fiche par-dessus). */
export function isOwnOfferPage(id: string): boolean {
  if (typeof window === "undefined") return false;
  return !overlay && offerIdFromPath(window.location.pathname) === id;
}

/**
 * Quitter l'écran pendant qu'une fiche est ouverte (« Ouvrir la page de l'offre », ⌘K › « Aller
 * à… ») : la fiche se ferme sans retour arrière ; la navigation qui suit (`router.replace`)
 * remplace l'entrée de l'offre.
 */
export function leaveOverlay(): void {
  overlay = null;
}

/** Monté une fois dans le shell : tient l'adresse au rythme de la fiche. */
export function OfferUrlSync() {
  const store = useAppStore();
  const drawerId = useAppState().drawerId;

  // La fiche → l'adresse.
  useEffect(() => {
    const here = window.location.pathname;
    if (drawerId) {
      const href = offerHref(drawerId);
      if (here === href) {
        // Sa propre page (`/offres/<id>` rechargée) : la fiche y est déjà, pas de seconde fiche par-dessus.
        if (!overlay) store.closeDrawer();
        return;
      }
      if (overlay && !overlay.closing) {
        overlay = { id: drawerId, closing: false };
        replaceNative(href);
      } else {
        overlay = { id: drawerId, closing: false };
        pushNative(href);
      }
      lastOverlayId = drawerId;
      return;
    }
    if (!overlay || overlay.closing) return;
    // Fiche fermée dans l'app : l'adresse revient à l'écran du dessous, par l'historique.
    if (here === offerHref(overlay.id)) {
      overlay = { ...overlay, closing: true };
      window.history.back();
    } else {
      overlay = null;
    }
  }, [drawerId, store]);

  // Retour arrière et avancée du navigateur.
  useEffect(() => {
    function onPopState(event: PopStateEvent): void {
      const id = offerIdFromPath(window.location.pathname);
      const open = store.getState().drawerId;
      if (overlay) {
        if (id === overlay.id) return;
        // On a quitté l'adresse de la fiche : elle se ferme (l'adresse est déjà la bonne).
        overlay = null;
        if (open) store.closeDrawer();
        return;
      }
      // Avancée vers la fiche qu'on vient de fermer (entrée à état nul, écrite ici) : elle se rouvre.
      if (event.state === null && id && id === lastOverlayId && !open) {
        if (!store.getState().opportunities[id]) {
          window.location.reload();
          return;
        }
        overlay = { id, closing: false };
        store.openDrawer(id);
      }
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [store]);

  return null;
}
