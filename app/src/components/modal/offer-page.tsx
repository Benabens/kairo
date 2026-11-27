"use client";

/**
 * La page d'une offre (`/offres/<id>`) : la même fiche que la fenêtre, en page. Le serveur la
 * rend avec son texte et son état ; la ligne entre ensuite dans le store, pour que les actions
 * (Wishlist, copilote, notes…) et les autres écrans la voient.
 */
import { useEffect, useId } from "react";
import Link from "next/link";
import type { OfferExpiry } from "@/lib/offer-health";
import { selectOpportunity, useAppState, useAppStore } from "@/lib/store";
import type { Opportunity, OpportunityWithApplication } from "@/lib/types";
import { SPACE_LABELS } from "@/lib/constants";
import { OfferFiche } from "./offer-fiche";
import { FicheTools, ficheContext } from "./fiche-tools";

export function OfferPage({ initial, initialExpiry }: { initial: Opportunity; initialExpiry: OfferExpiry | null }) {
  const store = useAppStore();
  const state = useAppState();
  const titleId = useId();

  useEffect(() => {
    store.absorb([initial]);
  }, [initial, store]);

  const live = selectOpportunity(state, initial.id);
  const opp: OpportunityWithApplication = live
    ? { ...live, description: live.description ?? initial.description }
    : { ...initial, application: state.applications[initial.id] ?? null };
  const tracked = opp.application !== null;

  return (
    <div className="scroll">
      <div className="page offer-page">
        <div className="offer-bar">
          <nav className="offer-crumbs" aria-label="Fil d'Ariane">
            <Link href={tracked ? "/pipeline" : "/inbox"}>{tracked ? "Pipeline" : "Inbox"}</Link>
            <span className="slash oc-space" aria-hidden="true">/</span>
            <span className="oc-space">{SPACE_LABELS[opp.space]}</span>
            <span className="slash" aria-hidden="true">/</span>
            <span aria-current="page">{ficheContext(opp)}</span>
          </nav>
          <div className="grow" />
          <FicheTools opp={opp} />
        </div>
        <article className="fiche fiche-page" aria-labelledby={titleId}>
          <OfferFiche opp={opp} open variant="page" titleId={titleId} onClose={() => {}} initialExpiry={initialExpiry} />
        </article>
      </div>
    </div>
  );
}
