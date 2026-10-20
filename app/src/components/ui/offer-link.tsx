"use client";

/**
 * Une offre cliquable = un vrai lien vers sa page (`/offres/<id>`). Clic simple : la fiche
 * s'ouvre par-dessus l'écran (`onOpen`, sinon `store.openDrawer`) et l'adresse suit ;
 * Cmd / Ctrl / Maj / clic molette / « Ouvrir dans un nouvel onglet » : le navigateur ouvre
 * la page complète, comme sur n'importe quel lien.
 *
 * Dans une rangée (Inbox, Aujourd'hui, Réseau…), le lien est ÉTIRÉ sur toute la rangée
 * (`stretch`, CSS `.olink-stretch::after`) : la rangée entière est le lien, ses boutons restent
 * au-dessus. La rangée garde le focus clavier (`useOfferRow`) : Entrée ouvre la fiche,
 * Cmd / Ctrl + Entrée la page complète dans un nouvel onglet.
 */
import type { KeyboardEvent, MouseEvent, ReactNode } from "react";
import { offerHref, opensElsewhere } from "@/lib/offer-route";
import { isOwnOfferPage } from "@/lib/offer-nav";
import { useAppStore } from "@/lib/store";

/** La page complète de l'offre, dans un nouvel onglet (clavier : Cmd / Ctrl + Entrée). */
export function openOfferInNewTab(id: string): void {
  window.open(offerHref(id), "_blank", "noopener");
}

export function OfferLink({
  id,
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
  /** Ce que fait le clic simple (reprendre une étape, fermer un panneau d'abord…). */
  onOpen?: () => void;
  /** Lien étiré sur sa rangée (la rangée doit être `position: relative`). */
  stretch?: boolean;
  className?: string;
  /** Nom accessible quand le texte du lien ne suffit pas (il commence par ce texte). */
  label?: string;
  /** Faux quand la rangée porte déjà le focus clavier : un seul arrêt par offre. */
  focusable?: boolean;
  /** La rangée ENTIÈRE est ce lien (file « À envoyer ») : son propre habillage, pas celui d'un titre. */
  bare?: boolean;
  title?: string;
  children: ReactNode;
}) {
  const store = useAppStore();
  return (
    <a
      href={offerHref(id)}
      className={[bare ? null : "olink", stretch ? "olink-stretch" : null, className].filter(Boolean).join(" ")}
      aria-label={label}
      title={title}
      tabIndex={focusable ? undefined : -1}
      // Un lien glissé ouvrirait le glisser du navigateur (adresse) au lieu de celui du Pipeline.
      draggable={false}
      onClick={(e) => {
        // La rangée n'ouvre pas la fiche une seconde fois.
        e.stopPropagation();
        if (opensElsewhere(e)) return;
        e.preventDefault();
        if (isOwnOfferPage(id)) return;
        if (onOpen) onOpen();
        else store.openDrawer(id);
      }}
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
      if (e.target !== e.currentTarget) return;
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        openOfferInNewTab(id);
      } else if (e.key === "Enter" || e.key === " ") {
        // preventDefault : le keypress qui suit irait au bouton Fermer que la fiche focalise.
        e.preventDefault();
        open();
      }
    },
  };
}
