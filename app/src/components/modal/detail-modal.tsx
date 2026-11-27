"use client";

/**
 * La fiche d'une offre en fenêtre (clic simple sur une offre, partout) : l'adresse devient celle
 * de l'offre (`/offres/<id>`, `lib/offer-nav.tsx`), le retour arrière la ferme. Le contenu est
 * celui de la page de l'offre (`OfferFiche`) ; la fenêtre ajoute son en-tête : où vit l'offre,
 * copier le lien, la page complète, l'annonce d'origine, fermer.
 */
import { useEffect, useId, useRef } from "react";
import { useRouter } from "next/navigation";
import { selectOpportunity, useAppState, useAppStore } from "@/lib/store";
import { leaveOverlay } from "@/lib/offer-nav";
import { offerHref, opensElsewhere } from "@/lib/offer-route";
import type { OpportunityWithApplication } from "@/lib/types";
import { SPACE_LABELS } from "@/lib/constants";
import { useIdleModule } from "@/lib/idle-preload";
import { FicheTools, ficheContext } from "./fiche-tools";
import { useModalAccessibility } from "./use-modal-accessibility";

// Le corps de la fiche (actions, dossier, timeline, annonce…) est chargé à part : il ne pèse pas sur
// le premier chargement de chaque écran. Téléchargé au repos après l'affichage, il est là au clic ;
// s'il ne l'est pas encore, la fenêtre s'ouvre tout de suite avec son en-tête et un squelette.
const loadFiche = () => import("./offer-fiche");

function FicheSkeleton({ title, titleId }: { title: string; titleId: string }) {
  return (
    // Aussi haut qu'une fiche (presque toujours plus haute que l'écran) : la fenêtre s'ouvre à sa taille finale et ne
    // saute pas quand le contenu arrive.
    <div className="sk-page" style={{ minHeight: "100dvh" }} role="status" aria-busy="true" aria-label="Chargement de la fiche">
      {/* La fenêtre est nommée par `titleId` (aria-labelledby) : le titre de l'offre, avant celui de la fiche. */}
      <h2 id={titleId} hidden>{title}</h2>
      <div className="sk sk-h1" />
      <div className="sk sk-sub" />
      <div className="sk-cards">
        <div className="sk sk-card" />
        <div className="sk sk-card" />
      </div>
    </div>
  );
}

export function DetailModal() {
  const store = useAppStore();
  const state = useAppState();
  const router = useRouter();
  const id = state.drawerId;
  const open = id !== null;
  const titleId = useId();

  const fiche = useIdleModule(loadFiche, open);

  const live = id ? selectOpportunity(state, id) : null;
  // Pendant le fondu de fermeture, la fiche garde son contenu.
  const shownRef = useRef<OpportunityWithApplication | null>(null);
  if (live) shownRef.current = live;
  const opp = live ?? shownRef.current;

  // Une autre offre (j / k dans l'Inbox) : la fiche repart du haut.
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [id]);

  const closeRef = useRef<HTMLButtonElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  useModalAccessibility({
    open,
    containerRef: modalRef,
    initialFocusRef: closeRef,
    onClose: () => store.closeDrawer(),
  });

  if (!opp) {
    return (
      <>
        <div className="scrim" />
        <div className="modal-wrap" inert aria-hidden="true" />
      </>
    );
  }

  function close() {
    store.closeDrawer();
  }

  return (
    <>
      <div className={`scrim${open ? " open" : ""}`} onClick={close} />
      <div className={`modal-wrap${open ? " open" : ""}`} inert={!open} aria-hidden={!open} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
        <div ref={modalRef} className="modal" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
          <div className="modal-head">
            <p className="crumb">
              <span>{SPACE_LABELS[opp.space]}</span>
              <span className="slash" aria-hidden="true">/</span>
              <span className="co">{ficheContext(opp)}</span>
            </p>
            <div className="grow" />
            <FicheTools opp={opp} />
            {/* La page complète : un vrai lien (Cmd + clic = nouvel onglet). */}
            <a
              className="iconbtn"
              href={offerHref(opp.id)}
              aria-label="Ouvrir la page de l'offre"
              title="Ouvrir la page de l'offre"
              onClick={(e) => {
                if (opensElsewhere(e)) return;
                e.preventDefault();
                leaveOverlay();
                store.closeDrawer();
                router.replace(offerHref(opp.id), { scroll: false });
              }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
              </svg>
            </a>
            <button className="iconbtn" ref={closeRef} onClick={close} aria-label="Fermer (Échap)" title="Fermer (Échap)">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
            </button>
          </div>

          <div ref={bodyRef} className="modal-body fiche">
            {fiche ? <fiche.OfferFiche opp={opp} open={open} variant="modal" titleId={titleId} onClose={close} /> : <FicheSkeleton title={opp.title} titleId={titleId} />}
          </div>
        </div>
      </div>
    </>
  );
}
