/**
 * Couche d'accès aux données — LE point de bascule vers Supabase.
 *
 * Toute l'UI passe par ces fonctions, jamais par `mock-data.ts` en direct.
 * Aujourd'hui : lecture des fixtures en mémoire. Demain (SPEC.md §8 étape 3) :
 * on remplace le corps de chaque fonction par une requête Supabase, sans toucher
 * aux composants. C'est pour ça que tout est déjà `async` (Promise).
 */
import {
  LAST_VISIT_AT,
  MOCK_ACTIVITIES,
  MOCK_APPLICATIONS,
  MOCK_OPPORTUNITIES,
  MOCK_PROFILE,
  MOCK_SCRAPE_RUNS,
} from "./mock-data";
import { SPACE_IDS } from "./constants";
import type {
  Activity,
  Application,
  Opportunity,
  OpportunityWithApplication,
  Profile,
  ScrapeRun,
  Space,
} from "./types";

/** Simule une latence réseau (désactivé par défaut, utile pour tester les loaders). */
async function tick<T>(value: T): Promise<T> {
  return value;
}

const applicationByOpportunity = new Map<string, Application>(
  MOCK_APPLICATIONS.map((app) => [app.opportunityId, app]),
);

function join(space?: Space): OpportunityWithApplication[] {
  return MOCK_OPPORTUNITIES.filter((o) => !space || o.space === space).map(
    (o) => ({ ...o, application: applicationByOpportunity.get(o.id) ?? null }),
  );
}

/* ------------------------------------------------------------------ */
/* Lectures                                                           */
/* ------------------------------------------------------------------ */

/** Toutes les opportunités (optionnellement filtrées par espace), + candidature jointe. */
export async function getOpportunities(
  space?: Space,
): Promise<OpportunityWithApplication[]> {
  return tick(join(space));
}

/** Une opportunité par id, avec sa candidature éventuelle. */
export async function getOpportunity(
  id: string,
): Promise<OpportunityWithApplication | null> {
  const opp = MOCK_OPPORTUNITIES.find((o) => o.id === id);
  if (!opp) return tick(null);
  return tick({
    ...opp,
    application: applicationByOpportunity.get(opp.id) ?? null,
  });
}

/**
 * Feed / Inbox : opportunités d'un espace pas encore triées (aucune candidature),
 * triées par score décroissant. Les items "ignorés" ou déjà suivis n'y sont plus.
 */
export async function getInboxOpportunities(
  space: Space,
): Promise<OpportunityWithApplication[]> {
  const items = join(space)
    .filter((o) => o.application === null)
    .sort((a, b) => b.score - a.score);
  return tick(items);
}

/** Kanban : opportunités d'un espace ayant une candidature (tous statuts). */
export async function getTrackedOpportunities(
  space: Space,
): Promise<OpportunityWithApplication[]> {
  const items = join(space).filter((o) => o.application !== null);
  return tick(items);
}

/** Vrai si l'opportunité a été scrapée après le dernier passage de l'utilisateur. */
export function isNew(opp: { scrapedAt: string }): boolean {
  return opp.scrapedAt > LAST_VISIT_AT;
}

/** Timeline d'activité d'une candidature (plus récent d'abord). */
export async function getActivities(
  applicationId: string,
): Promise<Activity[]> {
  const items = MOCK_ACTIVITIES.filter(
    (a) => a.applicationId === applicationId,
  ).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  return tick(items);
}

/** Historique des runs du scraper (plus récent d'abord). */
export async function getScrapeRuns(): Promise<ScrapeRun[]> {
  return tick(
    [...MOCK_SCRAPE_RUNS].sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1)),
  );
}

export async function getLatestScrapeRun(): Promise<ScrapeRun | null> {
  const runs = await getScrapeRuns();
  return runs[0] ?? null;
}

/** Profil de scoring (une seule ligne). */
export async function getProfile(): Promise<Profile> {
  return tick(MOCK_PROFILE);
}

/* ------------------------------------------------------------------ */
/* Bootstrap (seed du store client de session)                        */
/* ------------------------------------------------------------------ */

/**
 * Photo complète des données au chargement. Le layout la passe une fois au
 * store client (`store.tsx`) qui gère ensuite les mutations optimistes de la
 * session. Au branchement Supabase : ce payload devient le résultat des
 * requêtes initiales, les mutations du store écriront en base.
 */
export interface BootstrapData {
  opportunities: Opportunity[];
  applications: Application[];
  activities: Activity[];
  runs: ScrapeRun[];
  profile: Profile;
  lastVisitAt: string;
}

export async function getBootstrapData(): Promise<BootstrapData> {
  return tick({
    opportunities: MOCK_OPPORTUNITIES,
    applications: MOCK_APPLICATIONS,
    activities: MOCK_ACTIVITIES,
    runs: [...MOCK_SCRAPE_RUNS].sort((a, b) =>
      a.startedAt < b.startedAt ? 1 : -1,
    ),
    profile: MOCK_PROFILE,
    lastVisitAt: LAST_VISIT_AT,
  });
}

/* ------------------------------------------------------------------ */
/* Agrégats utiles à la nav / topbar                                  */
/* ------------------------------------------------------------------ */

export interface SpaceCounts {
  /** Opportunités dans l'inbox (non triées). */
  inbox: number;
  /** Dont nouvelles depuis le dernier passage. */
  inboxNew: number;
  /** Cartes dans le kanban (candidatures actives + archivées). */
  tracked: number;
}

/** Compteurs par espace, pour badges de nav et switch d'espace. */
export async function getSpaceCounts(): Promise<Record<Space, SpaceCounts>> {
  const counts = {} as Record<Space, SpaceCounts>;
  for (const space of SPACE_IDS) {
    const all = join(space);
    const inbox = all.filter((o) => o.application === null);
    counts[space] = {
      inbox: inbox.length,
      inboxNew: inbox.filter((o) => isNew(o)).length,
      tracked: all.filter((o) => o.application !== null).length,
    };
  }
  return tick(counts);
}
