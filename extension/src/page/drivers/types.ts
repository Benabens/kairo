/**
 * Pilotes : le savoir-faire pour lire et écrire UNE famille de contrôles (spec § 8.2).
 * Interface vue de l'appelant : `readControl`, `writeControl`, `anchorOf` (index.ts).
 * Tout est événement synthétique (spec § 5.1) ; aucune écriture n'est déclarée réussie
 * sans relecture de la valeur AFFICHÉE.
 */
import type { FieldValue, Widget, WriteReason } from "@kairo/lib/copilot";

export interface WriteHints {
  /** Autres libellés acceptables pour la valeur d'une liste (alias du profil). */
  variants?: string[];
  /** Noms du pays du profil : départage deux suggestions de ville homonymes. */
  countryNames?: string[];
  /** Liste à suggestions du réseau (ville, école) : ce qui n'est pas affiché se CHERCHE. */
  remote?: boolean;
  /** Document à déposer (pilote `file`). */
  file?: File;
}

/** Ce qu'un pilote répond quand il n'a PAS pu écrire (sinon : rien). */
export interface DriverRefusal {
  reason: WriteReason;
  /** Options relevées sur la page quand aucune ne correspondait (jamais pour un sensible : l'appelant filtre). */
  options?: string[];
}

export interface DriverChoice {
  chosen: FieldValue;
}

export interface Driver {
  readonly widget: Widget;
  /** Ce contrôle est-il de cette famille ? Sans effet de bord. */
  matches(el: Element): boolean;
  /** Valeur AFFICHÉE par le contrôle (pas `input.value` quand ils diffèrent). */
  read(el: Element): FieldValue;
  /** Options connues SANS ouvrir le contrôle ; null : il faudrait l'ouvrir. */
  options(el: Element): string[] | null;
  /**
   * Écrit la valeur. La relecture est faite par `writeControl`, pas ici. Une liste rend
   * l'option RETENUE (`chosen`) quand ce n'est pas la valeur demandée mot pour mot (alias) :
   * c'est elle que la page doit montrer.
   */
  write(el: Element, value: FieldValue, hints: WriteHints): Promise<DriverRefusal | DriverChoice | void>;
  /** Élément à entourer d'une marque : le cadre visible, pas le champ caché. */
  anchor(el: Element): Element;
  /** Comparaison propre au pilote (téléphone : chiffre à chiffre). */
  same?(shown: FieldValue, wanted: FieldValue): boolean;
}

export type WriteOutcome =
  /** `changed: false` : la page montrait déjà cette valeur, rien n'a été touché. */
  | { status: "ok"; shown: FieldValue; changed: boolean }
  | { status: "failed"; reason: WriteReason; options?: string[] }
  | { status: "skipped"; reason: WriteReason };
