/**
 * Réseau ↔ offres — à partir des liens (offre, contact, organisation, type)
 * renvoyés par `reseau_network_opportunities` (migrations 023-024 ; rapprochement par
 * alias explicites en SQL, jamais ici). Fonctions pures.
 */
import { compareByScore, isRelevant } from "../constants";
import type { Application, Opportunity, Space } from "../types";
import { relationRank } from "./relations";
import type { NetworkLink, RelationKind } from "./types";

/** Seuil de « bien noté » : palier Bon et au-dessus (70+). */
export const STRONG_SCORE = 70;

export function linksByOpportunity(links: NetworkLink[]): Map<string, NetworkLink[]> {
  const m = new Map<string, NetworkLink[]>();
  for (const l of links) {
    const list = m.get(l.opportunityId) ?? [];
    list.push(l);
    m.set(l.opportunityId, list);
  }
  return m;
}

/**
 * Signaux (pas encore triés) bien notés de l'espace chez une organisation où
 * Ben a un contact : le compteur d'Aujourd'hui et le filtre Réseau de l'Inbox.
 */
export function strongSignalsWithContact(input: {
  links: NetworkLink[];
  opportunities: Record<string, Opportunity>;
  applications: Record<string, Application>;
  space: Space;
  minScore?: number;
}): Opportunity[] {
  const min = input.minScore ?? STRONG_SCORE;
  const ids = new Set(input.links.map((l) => l.opportunityId));
  const out: Opportunity[] = [];
  for (const id of ids) {
    const o = input.opportunities[id];
    if (!o || o.space !== input.space || input.applications[id]) continue;
    if (!isRelevant(o.score) || (o.score ?? 0) < min) continue;
    out.push(o);
  }
  return out.sort(compareByScore);
}

/** Une offre bien notée et le contact qui y mène (encart Réseau d'Aujourd'hui). */
export interface StrongOffer {
  opportunity: Opportunity;
  personId: string;
  organizationName: string;
}

/**
 * Les signaux bien notés où tu as un contact, chacun avec SON contact (le lien le plus fort,
 * `relationRank`) : l'encart Réseau d'Aujourd'hui les nomme au lieu de les compter (retour de
 * Ben du 02/11 : « signaux bien notés… soit on met rien »).
 */
export function strongOffersWithContact(input: Parameters<typeof strongSignalsWithContact>[0]): StrongOffer[] {
  const best = new Map<string, NetworkLink>();
  for (const l of input.links) {
    const prev = best.get(l.opportunityId);
    if (!prev || relationRank(l.relation) < relationRank(prev.relation)) best.set(l.opportunityId, l);
  }
  return strongSignalsWithContact(input).map((o) => {
    const l = best.get(o.id)!;
    return { opportunity: o, personId: l.personId, organizationName: l.organizationName };
  });
}

export interface ContactOffer {
  opportunity: Opportunity;
  organizationName: string;
  relation: RelationKind | null;
}

/**
 * « Offres ouvertes chez ses organisations » (fiche contact) : une ligne par
 * offre, le lien le plus fort retenu, meilleurs scores d'abord. Les offres
 * absentes du store (pas encore chargées) sont ignorées.
 */
export function offersForContact(
  links: NetworkLink[],
  personId: string,
  opportunities: Record<string, Opportunity>,
): ContactOffer[] {
  const best = new Map<string, NetworkLink>();
  for (const l of links) {
    if (l.personId !== personId) continue;
    const prev = best.get(l.opportunityId);
    if (!prev || relationRank(l.relation) < relationRank(prev.relation)) best.set(l.opportunityId, l);
  }
  const out: ContactOffer[] = [];
  for (const [id, l] of best) {
    const o = opportunities[id];
    if (o) out.push({ opportunity: o, organizationName: l.organizationName, relation: l.relation });
  }
  return out.sort((a, b) => compareByScore(a.opportunity, b.opportunity));
}

/** Nombre d'offres ouvertes par contact (badge de la liste). */
export function offerCountByContact(links: NetworkLink[]): Map<string, number> {
  const sets = new Map<string, Set<string>>();
  for (const l of links) {
    const s = sets.get(l.personId) ?? new Set<string>();
    s.add(l.opportunityId);
    sets.set(l.personId, s);
  }
  return new Map([...sets].map(([k, v]) => [k, v.size]));
}
