/**
 * Catalogue PUBLIC de la préparation des entretiens (mêmes infos pour tous les comptes) :
 * catégories d'entreprises, fiches d'entreprise découpées en tours, sources, ressources
 * officielles et exercices INVENTÉS. Il vit dans le dépôt (relu en PR, comme le registre des
 * sources) — jamais en base, jamais nourri par le contenu d'un compte.
 *
 * Deux niveaux qui ne se confondent jamais :
 *   - « official » : confirmé par une source officielle (lien + date de consultation) ;
 *   - « candidates » : d'après des retours de candidats, non officiel (source et date quand il y en a).
 * Le troisième état, « tu l'as passé », est PRIVÉ : il vient d'un entretien du compte rattaché au
 * tour (`interview.prep_round_key`, migration 143), jamais du catalogue.
 */
import type { InterviewKind } from "../interviews/model";

export type Reliability = "official" | "candidates";

export interface Source {
  /** Ce qu'on lit en cliquant (« Page carrières de … », « Fil Reddit r/… »). */
  label: string;
  url: string;
  /** AAAA-MM-JJ : la date à laquelle la page a été lue. */
  checkedOn: string;
  kind: Reliability;
  /** Les mots de la page qui prouvent l'affirmation (≤ 25 mots), quand on peut les citer. */
  quote?: string;
}

/** Une information de processus : un texte, sa fiabilité, ses sources. */
export interface Fact {
  text: string;
  reliability: Reliability;
  sources: Source[];
}

export interface Round {
  /** Unique dans l'entreprise (« test-en-ligne ») ; la clé complète est « entreprise:tour ». */
  slug: string;
  title: string;
  kind: InterviewKind;
  /** Fiabilité de l'existence du tour et de son résumé (ses `sources`). */
  reliability: Reliability;
  /** Une phrase : ce qu'est ce tour. */
  summary: string;
  /**
   * Ce qu'on en sait, fait par fait, chacun avec SA fiabilité et SES sources : un tour officiel
   * peut porter des retours de candidats (affichés à part) ; un tour non officiel ne porte que des
   * retours de candidats.
   */
  facts: Fact[];
  /** Vrai : le tour n'a pas toujours lieu. */
  optional?: boolean;
  /** Le tour ne fait que conclure (l'offre) : pas de zone d'entraînement. */
  final?: boolean;
  sources: Source[];
  /** Les familles d'exercices inventés qui préparent ce tour. */
  practiceTags: PracticeTag[];
  /** Ce tour pose des questions sur ton test : la liste de TES exercices à savoir réexpliquer. */
  explainOwnTest?: boolean;
}

export interface Resource {
  title: string;
  url: string;
  note?: string;
  checkedOn: string;
  kind: Reliability;
}

export interface PlanSuggestion {
  text: string;
  perWeek: number;
}

export interface CompanySheet {
  key: string;
  name: string;
  categoryKey: string;
  /** Noms sous lesquels on la reconnaît (rapprochement par égalité de clé, jamais par ressemblance). */
  aliases: string[];
  summary: string;
  /** La période de l'année où le recrutement tombe, quand une source la donne. */
  period?: Fact;
  /** Le jour d'ouverture des candidatures (MM-JJ), seulement quand la période est officielle. */
  opensOn?: string;
  /** Bon à savoir, hors tours (limites de candidatures, durée du processus…). */
  facts: Fact[];
  rounds: Round[];
  resources: Resource[];
  planSuggestions: PlanSuggestion[];
}

/** Une entreprise de la catégorie sans fiche propre : elle hérite de sa catégorie. */
export interface Member {
  key: string;
  name: string;
  aliases: string[];
}

export interface Category {
  key: string;
  name: string;
  /** Ce qui définit la catégorie (pas une affirmation sur le processus). */
  definition: string;
  members: Member[];
  /** Les familles d'exercices qui servent à toute la catégorie. */
  practiceTags: PracticeTag[];
  planSuggestions: PlanSuggestion[];
}

export type PracticeTag = "pandas-market" | "probability" | "statistics" | "market-making";

export interface CatalogExercise {
  key: string;
  title: string;
  difficulty: "easy" | "medium" | "hard";
  tags: PracticeTag[];
  summary: string;
  statement: string;
  rules: string[];
  signature: string;
  /** Les imports du code de départ (« import pandas as pd »). */
  imports: string[];
  /** Les tests de départ dans « Mes tests » (des exemples, pas la correction). */
  exampleTests: string;
  timeLimitMinutes: number;
}

export interface Catalog {
  categories: Category[];
  companies: CompanySheet[];
  exercises: CatalogExercise[];
}
