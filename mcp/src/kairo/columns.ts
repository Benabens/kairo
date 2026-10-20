/**
 * Colonnes et vue lues côté MCP — exactement celles de l'app (`app/src/lib/data.ts`), pour ne
 * jamais dupliquer la logique de score ou de classement : on lit les mêmes colonnes écrites par
 * `scraper/scoring/ranking.py`, jamais un recalcul ici.
 */

/** Vue qui applique déjà la RLS et la lecture personnelle du compte (docs/TENANCY.md § 5). */
export const OPPORTUNITY_VIEW = "my_opportunity";

/** Colonnes d'une offre pour les listes (meilleures offres, échéances, recherche). */
export const LIST_COLUMNS =
  "id,space,kind,title,company,location,remote,url,salary_min,salary_max,currency,source," +
  "posted_at,deadline,starts_at,ends_at,score,score_reason,scraped_at,expired_at";

/** Colonnes d'une offre pour la fiche détaillée (`offre`) : + description et éligibilité. */
export const DETAIL_COLUMNS =
  LIST_COLUMNS + ",description,expired_reason,expired_evidence,fit_verdict,fit_gaps,fit_checked_at";

/** Colonnes d'une candidature pour le suivi — jamais `dossier` (volumineux, données du copilote). */
export const APPLICATION_COLUMNS =
  "id,opportunity_id,status,applied_at,last_contact_at,next_action,next_action_date,notes,next_due_at,updated_at";

export interface OpportunityRow {
  id: string;
  space: string;
  kind: string;
  title: string;
  company: string;
  location: string;
  remote: boolean;
  url: string | null;
  salary_min: number | null;
  salary_max: number | null;
  currency: string | null;
  source: string;
  posted_at: string | null;
  deadline: string | null;
  starts_at: string | null;
  ends_at: string | null;
  score: number | null;
  score_reason: string | null;
  scraped_at: string;
  expired_at: string | null;
}

export interface OpportunityDetailRow extends OpportunityRow {
  description: string | null;
  expired_reason: string | null;
  expired_evidence: string | null;
  fit_verdict: unknown;
  fit_gaps: unknown;
  fit_checked_at: unknown;
}

export interface ApplicationRow {
  id: string;
  opportunity_id: string;
  status: string;
  applied_at: string | null;
  last_contact_at: string | null;
  next_action: string | null;
  next_action_date: string | null;
  notes: string | null;
  next_due_at: string | null;
  updated_at: string;
}

export interface TrackedApplicationRow extends ApplicationRow {
  opportunity: OpportunityRow | null;
}
