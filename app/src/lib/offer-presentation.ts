import type { Opportunity } from "./types";

const AGGREGATORS = new Set(["indeed", "linkedin"]);
const EXPLICIT_TITLE_PLACE = /\s[-–—]\s(San Francisco)\s*$/i;

/** Corrige une copie d'agrégateur uniquement quand le titre écrit un lieu explicite. */
export function presentedOfferFacts(offer: Pick<Opportunity, "title" | "location" | "source" | "scoreReason">): { location: string; reason: string } {
  const location = offer.location ?? "";
  const match = AGGREGATORS.has(offer.source) ? offer.title.match(EXPLICIT_TITLE_PLACE) : null;
  if (!match || location.toLocaleLowerCase().includes(match[1].toLocaleLowerCase())) {
    return { location, reason: offer.scoreReason ?? "" };
  }
  const place = match[1];
  return {
    location: place,
    reason: location ? (offer.scoreReason ?? "").replaceAll(location, place) : (offer.scoreReason ?? ""),
  };
}
