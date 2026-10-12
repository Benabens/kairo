/**
 * Adaptateur d'ATS (spec § 8.1) : ce qui reconnaît un ATS, relève son formulaire, y écrit,
 * passe à l'étape suivante et observe l'envoi. Ce que l'appelant doit savoir en plus des
 * signatures : `survey` et `write` ne valent que pour l'étape AFFICHÉE ; `write` est
 * idempotent ; aucune méthode ne navigue hors du formulaire ; AUCUNE ne touche au bouton
 * final (ni clic, ni survol, ni focus) — `watch` l'observe, rien de plus.
 *
 * `send()` (clic du bouton final, réservé au module d'envoi auto, spec § 9.6) n'existe pas
 * au jalon S1 : aucun adaptateur n'est certifié.
 */
import type { FieldValue, Provider, Survey } from "@kairo/lib/copilot";
import type { WriteHints, WriteOutcome } from "../drivers";

export interface PageInfo {
  url: URL;
  doc: Document;
}

export type Stage = "posting" | "form" | "login" | "closed" | "confirmation";

export interface Match {
  /** Identité de l'annonce chez l'ATS (Greenhouse : `<board>/<id>`). */
  jobRef: string;
  /** Adresse directe du formulaire, quand l'ATS en a une (sans iframe). */
  formUrl?: string;
  stage: Stage;
}

export interface Fill {
  /** Clé de la question dans le relevé. */
  key: string;
  value: FieldValue;
  hints?: WriteHints;
}

export type WriteResult = WriteOutcome & { key: string };

/** Ce que `watch` rapporte. Il observe, il n'agit jamais, il n'empêche rien. */
export type PageEvent =
  /** Un vrai geste de la personne dans le formulaire (frappe, clic, collage, dépôt), et où il a porté. */
  | { type: "user_gesture"; target?: Element }
  /** SON clic (ou sa touche Entrée) sur le bouton final. */
  | { type: "final_click" }
  /** Le formulaire a changé (question conditionnelle apparue ou disparue). */
  | { type: "form_changed" }
  /** Erreurs de validation affichées après son clic. */
  | { type: "errors" }
  /** La page confirme l'envoi. `afterClick` : SON clic sur le bouton final a été observé ici, avant. */
  | { type: "confirmation"; url: string; text: string; afterClick: boolean };

export interface Adapter {
  readonly id: Provider;
  /** Cette page est-elle un formulaire de cet ATS ? Sinon null. Sans effet de bord. */
  match(): Match | null;
  /** Attend que le formulaire réponde (hydratation finie). false : il ne répond pas. */
  ready(): Promise<boolean>;
  /** Relevé de l'étape AFFICHÉE. Lecture seule. */
  survey(): Survey;
  /** Le contrôle d'une question du dernier relevé (lecture, ancre de marque). */
  locate(key: string): Element | null;
  /** Écrit des réponses, chacune par le pilote de son contrôle, chacune relue. N'envoie jamais. */
  write(fills: Fill[]): Promise<WriteResult[]>;
  /** Passe à l'étape suivante s'il y en a une ET si le bouton n'est pas le bouton final. */
  advance(): Promise<{ moved: boolean; reason?: "final" | "errors" | "unknown_button" }>;
  watch(on: (e: PageEvent) => void): () => void;
}
