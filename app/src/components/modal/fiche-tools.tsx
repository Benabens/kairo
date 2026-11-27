"use client";

/**
 * L'en-tête léger de la fiche d'une offre (où elle vit, copier son lien), à part de `offer-fiche.tsx` :
 * la fenêtre de la fiche (`detail-modal.tsx`), montée sur chaque écran, l'affiche tout de suite pendant
 * que le corps de la fiche, chargé à part, arrive (chantier chargement, 27/11/2026).
 */
import { toast } from "sonner";
import { offerHref } from "@/lib/offer-route";
import type { OpportunityWithApplication } from "@/lib/types";

/** Où vit l'offre, dans les mots du glossaire : un signal (pas trié) ou une candidature. */
export function ficheContext(opp: OpportunityWithApplication): string {
  return opp.application ? "Candidature" : "Offre";
}

/** Copier l'adresse de la fiche : l'outil de l'en-tête (l'annonce d'origine est une puce de la fiche). */
export function FicheTools({ opp }: { opp: OpportunityWithApplication }) {
  function copyLink(): void {
    const url = `${window.location.origin}${offerHref(opp.id)}`;
    void navigator.clipboard.writeText(url).then(
      () => toast.success("Lien de la fiche copié"),
      () => toast(`Lien de la fiche : ${url}`),
    );
  }
  return (
    <>
      <button type="button" className="iconbtn" onClick={copyLink} aria-label="Copier le lien de la fiche" title="Copier le lien de la fiche">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" />
          <path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
        </svg>
      </button>
      {/* L'annonce d'origine : la puce « Voir l'annonce » de la fiche (proposition AIApply, 25/10). */}
    </>
  );
}
