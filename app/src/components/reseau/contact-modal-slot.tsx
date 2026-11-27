"use client";

import { useNetworkState } from "@/lib/reseau/store";
import { useIdleModule } from "@/lib/idle-preload";

/**
 * La place de la fiche d'un contact du Réseau, montée sur chaque écran du shell. La fiche elle-même
 * (`contact-modal.tsx`, ~35 Ko de source) est chargée à part, au repos du navigateur après l'affichage
 * (chantier chargement, 27/11/2026) : elle ne pèse plus sur le premier chargement. Une fois là, elle est
 * montée fermée, comme avant, et son ouverture garde son fondu. Ouverte avant d'être chargée (clic dans
 * la première seconde), elle s'affiche dès son arrivée.
 */
const loadContactModal = () => import("./contact-modal");

export function ContactModalSlot() {
  const wanted = useNetworkState().openId !== null;
  const mod = useIdleModule(loadContactModal, wanted);
  if (mod) return <mod.ContactModal />;
  // Le rendu de la fiche fermée (le même que `ContactModal` sans contact).
  return (
    <>
      <div className="scrim" />
      <div className="modal-wrap" inert aria-hidden="true" />
    </>
  );
}
