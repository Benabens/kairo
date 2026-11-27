"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useNetworkState } from "@/lib/reseau/store";
import { preloadWhenIdle } from "@/lib/idle-preload";

/**
 * La place de la fiche d'un contact du Réseau, montée sur chaque écran du shell. La fiche elle-même
 * (`contact-modal.tsx`, ~35 Ko de source) est chargée à part, au repos du navigateur après l'affichage
 * (chantier chargement, 27/11/2026) : elle ne pèse plus sur le premier chargement. Une fois là, elle est
 * montée fermée, comme avant, et son ouverture garde son fondu. Ouverte avant d'être chargée (clic dans
 * la première seconde), elle s'affiche dès son arrivée.
 */
const loadContactModal = () => import("./contact-modal");
const ContactModal = dynamic(() => loadContactModal().then((m) => m.ContactModal), { ssr: false, loading: ClosedContactModal });

/** Le rendu de la fiche fermée (le même que `ContactModal` sans contact). */
function ClosedContactModal() {
  return (
    <>
      <div className="scrim" />
      <div className="modal-wrap" inert aria-hidden="true" />
    </>
  );
}

export function ContactModalSlot() {
  const wanted = useNetworkState().openId !== null;
  const [loaded, setLoaded] = useState(false);
  useEffect(() => preloadWhenIdle(() => loadContactModal().then(() => setLoaded(true))), []);
  return loaded || wanted ? <ContactModal /> : <ClosedContactModal />;
}
