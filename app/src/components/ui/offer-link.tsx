"use client";

/**
 * Une offre cliquable = un vrai lien. Clic simple (et Entrée) : intercepté, la fiche s'ouvre
 * par-dessus l'écran (`onOpen`, sinon `store.openDrawer`) et l'adresse suit. Le lien lui-même
 * mène à l'ANNONCE d'origine, dans un nouvel onglet (décision de Ben du 26/10) : Cmd / Ctrl / Maj
 * + clic, clic molette, « Ouvrir dans un nouvel onglet » l'ouvrent ; sans annonce lisible
 * (`offerLinkTarget`), le lien mène à la page de l'offre (`/offres/<id>`).
 *
 * Dans une rangée (Inbox, Aujourd'hui, Réseau…), le lien est ÉTIRÉ sur toute la rangée
 * (`stretch`, CSS `.olink-stretch::after`) : la rangée entière est le lien, ses boutons restent
 * au-dessus. La rangée garde le focus clavier (`offerRowHandlers`) : Entrée ouvre la fiche,
 * Cmd / Ctrl + Entrée la page complète dans un nouvel onglet.
 */
import type { KeyboardEvent, MouseEvent, ReactNode } from "react";
import { offerHref, offerLinkTarget, opensElsewhere } from "@/lib/offer-route";
import { isOwnOfferPage } from "@/lib/offer-nav";
import { openOnKey } from "@/components/ui/atoms";
import { useAppStore } from "@/lib/store";

/** La page complète de l'offre, dans un nouvel onglet (clavier : Cmd / Ctrl + Entrée). */
export function openOfferInNewTab(id: string): void {
  window.open(offerHref(id), "_blank", "noopener");
}

export function OfferLink({
  id,
  url,
  onOpen,
  stretch = false,
  className,
  label,
  focusable = true,
  bare = false,
  title,
  children,
}: {
  id: string;
  /** L'annonce d'origine (`Opportunity.url`) ; absente, elle est lue dans le store. */
  url?: string | null;
  /** Ce que fait le clic simple (reprendre une étape, fermer un panneau d'abord…). */
  onOpen?: () => void;
  /** Lien étiré sur sa rangée (la rangée doit être `position: relative`). */
  stretch?: boolean;
  className?: string;
  /** Nom accessible quand le texte du lien ne suffit pas (il commence par ce texte). */
  label?: string;
  /** Faux quand la rangée porte déjà le focus clavier : un seul arrêt par offre. */
  focusable?: boolean;
  /** Sans l'habillage d'un titre de rangée : la classe donnée fait tout (rangée de la file, bouton « Fiche »…). */
  bare?: boolean;
  title?: string;
  children: ReactNode;
}) {
  const store = useAppStore();
  // L'adresse d'une annonce ne change pas : lue une fois dans le store quand l'appelant ne la donne pas.
  const target = offerLinkTarget(id, url !== undefined ? url : store.getState().opportunities[id]?.url);
  return (
    <a
      href={target.href}
      target={target.external ? "_blank" : undefined}
      rel={target.external ? "noopener noreferrer" : undefined}
      className={[bare ? null : "olink", stretch ? "olink-stretch" : null, className].filter(Boolean).join(" ")}
      aria-label={label}
      title={title}
      tabIndex={focusable ? undefined : -1}
      // Un lien glissé ouvrirait le glisser du navigateur (adresse) au lieu de celui du Pipeline.
      draggable={false}
      // Il ouvre la fiche sur place : ce n'est pas une navigation (components/shell/nav-pending.tsx).
      data-in-place=""
      onClick={(e) => {
        // La rangée n'ouvre pas la fiche une seconde fois.
        e.stopPropagation();
        // Cmd / Ctrl / Maj + clic : le navigateur suit le lien (l'annonce, nouvel onglet).
        if (opensElsewhere(e)) return;
        e.preventDefault();
        if (isOwnOfferPage(id)) return;
        if (onOpen) onOpen();
        else store.openDrawer(id);
      }}
      // Clic molette : le navigateur suit le lien ; la rangée (offerRowHandlers) n'ouvre pas en plus la page de l'offre.
      onAuxClick={(e) => e.stopPropagation()}
    >
      {children}
    </a>
  );
}

/**
 * Les gestes d'une rangée ou d'une carte d'offre qui n'est pas elle-même le lien : clic simple
 * = la fiche, clic avec Cmd / Ctrl / Maj ou molette = la page complète dans un nouvel onglet,
 * Entrée / Espace = la fiche, Cmd / Ctrl + Entrée = nouvel onglet.
 */
export function offerRowHandlers(id: string, open: () => void) {
  return {
    onClick: (e: MouseEvent<HTMLElement>) => {
      if (opensElsewhere(e)) {
        e.preventDefault();
        openOfferInNewTab(id);
        return;
      }
      open();
    },
    onAuxClick: (e: MouseEvent<HTMLElement>) => {
      if (e.button !== 1) return;
      e.preventDefault();
      openOfferInNewTab(id);
    },
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      if (e.target === e.currentTarget && e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        openOfferInNewTab(id);
        return;
      }
      openOnKey(open)(e);
    },
  };
}
