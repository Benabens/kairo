/**
 * Modèle de domaine du Career CRM.
 *
 * Aligné sur le schéma Supabase de SPEC.md §4 (source de vérité). Les noms de
 * champs sont en camelCase côté app ; la couche `data.ts` fera la correspondance
 * avec les colonnes Postgres (snake_case) le jour où l'on branchera Supabase.
 */

/** Espace global (switch en tête d'app). Filtre inbox / kanban / stats. */
export type Space = "stages" | "jobs" | "programmes";

/** Nature de l'opportunité. Chaque kind appartient à un seul espace. */
export type Kind =
  | "internship"
  | "job"
  | "scholarship"
  | "hackathon"
  | "excellence_program"
  | "api_credits"
  | "conference";

/**
 * Statut de candidature — valeurs alignées sur le schéma (SPEC.md §4).
 * `saved` = colonne "Repéré" / Wishlist (le "like" depuis le feed y dépose la carte).
 * Les libellés FR des colonnes kanban vivent dans `constants.ts`.
 */
export type ApplicationStatus =
  | "saved"
  | "applied"
  | "followed_up"
  | "replied"
  | "interview"
  | "offer"
  | "rejected"
  | "ghosted"
  | "ignored";

/** Une opportunité scrapée (table `opportunity`). */
export interface Opportunity {
  id: string;
  space: Space;
  kind: Kind;
  title: string;
  company: string;
  /** Domaine racine (ex: "openai.com") pour dériver le favicon/logo. */
  companyDomain: string | null;
  location: string;
  remote: boolean;
  /** URL de l'annonce — clé de dédoublonnage côté scraper. */
  url: string;
  /**
   * Texte de l'annonce. `null` = pas encore chargé : le snapshot initial ne
   * l'embarque pas (36 Mo sur 14 000 offres), la fiche le charge à l'ouverture.
   */
  description: string | null;
  salaryMin: number | null;
  salaryMax: number | null;
  currency: string | null;
  /** Provenance : 'linkedin', 'indeed', 'custom:mlh', ... */
  source: string;
  postedAt: string; // ISO date (YYYY-MM-DD)
  /** Date limite de CANDIDATURE / inscription uniquement — jamais une date d'événement. */
  deadline: string | null; // ISO date
  /** Fenêtre de l'ÉVÉNEMENT (hackathon, conf, soumissions) — distincte de la deadline. */
  startsAt: string | null; // ISO date
  endsAt: string | null; // ISO date
  /** 0-100 ; 0 = écarté par les règles. null = pas encore scoré (run sans LLM). */
  score: number | null;
  /**
   * Explication affichée dans l'UI. Préfixée « [heuristique] » quand le score
   * est un REPLI (titre + société, LLM indisponible) : voir `isProvisionalScore`.
   */
  scoreReason: string;
  scrapedAt: string; // ISO datetime — 1er passage du scraper
}

/** Suivi de candidature (table `application`), créé quand on "active" une opportunité. */
export interface Application {
  id: string;
  opportunityId: string;
  status: ApplicationStatus;
  appliedAt: string | null;
  lastContactAt: string | null;
  nextAction: string | null;
  nextActionDate: string | null; // badge rouge si dépassé
  notes: string | null;
}

export type ActivityType = "email_sent" | "reply" | "status_change" | "note";

/** Event de la timeline (table `activity`), affiché dans la vue détail. */
export interface Activity {
  id: string;
  applicationId: string;
  type: ActivityType;
  content: string;
  createdAt: string; // ISO datetime
}

export type ScrapeTrigger = "cron" | "manual";

/** Journal d'un run du scraper (table `scrape_run`), affiché dans les réglages. */
export interface ScrapeRun {
  id: string;
  startedAt: string;
  finishedAt: string | null;
  trigger: ScrapeTrigger;
  newCount: number;
  scoredCount: number;
  alertsSent: number;
  errors: string[];
}

/** Profil de scoring (table `profile`, une seule ligne). */
export interface Profile {
  headline: string;
  keywords: string[];
  excludeKeywords: string[];
  locations: string[];
  alertThreshold: number; // score min pour alerte email
}

/** Vue jointe pratique pour l'UI : opportunité + sa candidature éventuelle. */
export interface OpportunityWithApplication extends Opportunity {
  application: Application | null;
}

/**
 * Pont Kairo ↔ Trame (migration 013) : un contact que Ben connaît dans
 * l'entreprise d'une offre, tel que renvoyé par le RPC
 * `trame_contacts_for_opportunity` (rapprochement par alias explicites
 * seulement, jamais de fuzzy matching).
 */
export interface TrameContact {
  personId: string;
  slug: string;
  name: string;
  organizationId: string;
  organizationName: string;
  role: string | null;
  isPrimary: boolean;
  metAt: string | null;
  metOn: string | null; // ISO date
  metContext: string | null;
  lastContactAt: string | null; // ISO date
  lastInteractionAt: string | null; // ISO date
  lastInteractionTitle: string | null;
}

/** Organisation Trame de Ben (pour « lier une entreprise »). */
export interface TrameOrganization {
  id: string;
  name: string;
  kind: string;
  contactCount: number;
}

/** Réponse du pont : `available` = false quand le schéma trame n'est pas (encore) en place. */
export interface TrameLookup {
  available: boolean;
  contacts: TrameContact[];
}
