"use client";

/**
 * La file à candidater dans la fiche (décisions de Ben du 04/11/2026) : le drapeau d'une règle
 * SOURCÉE avec sa phrase et sa page, l'adresse directe du formulaire et « compte requis ». Les
 * règles et les mots : `lib/apply-standing.ts` ; la base les calcule (`inbox_standing`, 199).
 * Sans règle sourcée : aucun drapeau — l'offre est candidatable. Aucun effet sur la note.
 */
import { useEffect, useState } from "react";
import { inboxMarkOf, type ApplyStanding } from "@/lib/apply-standing";
import { PLATFORM_LABELS, type Platform } from "@/lib/ats";
import { fetchApplyStanding } from "@/lib/data-actions";
import { referenceNowMs } from "@/lib/format";
import type { Opportunity } from "@/lib/types";

/** Le jour de référence de l'app — celui de la vue de l'Inbox (`viewClock`), données d'exemple comprises. */
export function referenceDay(): string {
  return new Date(referenceNowMs()).toISOString().slice(0, 10);
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Lu une fois par offre ouverte. */
export function useApplyStanding(opportunityId: string): ApplyStanding | null {
  const [state, setState] = useState<{ id: string; value: ApplyStanding | null } | null>(null);
  useEffect(() => {
    let live = true;
    void fetchApplyStanding(opportunityId, referenceDay()).then(
      (value) => { if (live) setState({ id: opportunityId, value }); },
      () => undefined,
    );
    return () => { live = false; };
  }, [opportunityId]);
  return state?.id === opportunityId ? state.value : null;
}

export function ApplyQueuePanel({ opp }: { opp: Opportunity }) {
  const standing = useApplyStanding(opp.id);
  if (!standing) return null;
  const mark = inboxMarkOf(standing, opp.company, referenceDay());
  const { flag, apply } = standing;
  // L'adresse directe ne se dit que quand elle n'est pas celle qu'on a déjà sous les yeux.
  const direct = apply.url && apply.via === "catalogue" ? apply.url : null;
  if (!mark.flag && !direct && !mark.account && !mark.visa && !mark.video) return null;
  const platform = apply.platform && apply.platform in PLATFORM_LABELS ? PLATFORM_LABELS[apply.platform as Platform] : null;
  return (
    <section className={`queue-panel${mark.flag?.tone === "red" ? " red" : ""}`} aria-label="Avant de candidater">
      {mark.flag ? (
        <div className="queue-head">
          <span className={`state-badge q-flag ${mark.flag.tone}`}>{mark.flag.text}</span>
          {flag?.source === "person" ? <span>Délai que tu as noté sur {opp.company}.</span> : null}
        </div>
      ) : null}
      {flag?.quote && flag.source !== "person" ? (
        <>
          <blockquote lang="en">{flag.quote}</blockquote>
          {flag.url ? (
            <span className="queue-src">
              {flag.source === "careers" ? "Page de la firme" : "Annonce de la firme"} :{" "}
              <a className="tlink" href={flag.url} target="_blank" rel="noopener noreferrer">{hostOf(flag.url)}</a>
            </span>
          ) : null}
        </>
      ) : flag?.source === "person" && flag.quote ? (
        <blockquote>{flag.quote}</blockquote>
      ) : null}
      {direct || mark.account || mark.visa || mark.video ? (
        <div className="queue-apply">
          {direct ? (
            <span>
              Formulaire direct{platform ? ` (${platform})` : ""} :{" "}
              <a className="tlink" href={direct} target="_blank" rel="noopener noreferrer">{hostOf(direct)}</a>
            </span>
          ) : null}
          {mark.account ? <span className="state-badge q-account">{mark.account}</span> : null}
          {mark.visa ? <span className="state-badge q-account">{mark.visa}</span> : null}
          {mark.video ? <span className="state-badge q-account">{mark.video}</span> : null}
        </div>
      ) : null}
    </section>
  );
}
