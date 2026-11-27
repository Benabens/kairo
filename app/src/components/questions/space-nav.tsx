/**
 * La navigation d'Entretiens et de l'Entraînement : UNE barre d'onglets en tête de page pour les
 * deux espaces de la sidebar (Entretiens v2, 16/11 ; onglets au lieu d'une deuxième colonne le 17/11 —
 * la sidebar et la colonne s'empilaient) —
 *
 *   Mes entretiens · Où j'en suis · Entretien technique · Entretien fit · Code · Préparation
 *
 * « Où j'en suis » est l'accueil de l'Entraînement (`/entrainement`) ; chaque espace a sa page
 * (`/entrainement/technique|fit|code`), ses questions et sa séance. Dans un espace, de quoi s'y
 * promener : les compétences d'abord (celles du profil en tête), puis type d'épreuve, entreprise,
 * état, dans une colonne de filtres à gauche du contenu. Sous 1000 px, ces filtres se replient dans
 * « Parcourir les questions » ; sur un téléphone, les onglets prennent leur libellé court.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { filterQuery } from "@/lib/questions/bank";
import { EMPTY_FILTER } from "@/lib/questions/model";
import { SPACE_LABELS, SPACES, type Space } from "@/lib/training/plan";

/** L'adresse de l'espace Entraînement (« Où j'en suis »). */
export const TRAINING = "/entrainement";

/** La section de la colonne où l'on est. */
export type SpaceSection = "mine" | "standing" | Space | "questions" | "prep";

interface Section {
  key: SpaceSection;
  href: string;
  label: string;
  /** Le libellé court des onglets sur un téléphone (le long reste lu par les lecteurs d'écran). */
  short: string;
  count?: number;
}

const SHORT: Record<Space, string> = { technique: "Technique", fit: "Fit", code: "Code" };

/** Seul « Mes entretiens » porte un compteur : chaque espace dit le sien en tête de sa page. */
export interface SpaceCounts {
  mine?: number;
}

function sectionsOf(counts: SpaceCounts | undefined, company?: string): Section[] {
  const companyQuery = company ? filterQuery({ ...EMPTY_FILTER, company }) : "";
  return [
    { key: "mine", href: "/entretiens", label: "Mes entretiens", short: "Entretiens", count: counts?.mine },
    { key: "standing", href: TRAINING, label: "Où j'en suis", short: "Où j'en suis" },
    ...SPACES.map((s): Section => ({ key: s, href: `${TRAINING}/${s}${companyQuery}`, label: SPACE_LABELS[s], short: SHORT[s] })),
    { key: "prep", href: `${TRAINING}/preparation`, label: "Préparation", short: "Prépa" },
  ];
}

export function SpaceFrame({
  current,
  counts,
  company,
  browse,
  browseLabel,
  children,
}: {
  current: SpaceSection;
  counts?: SpaceCounts;
  /** Sur la fiche d'un entretien : les espaces mènent aux questions de son entreprise. */
  company?: string;
  browse?: ReactNode;
  /** Après « Parcourir les questions » : le filtre posé (« · C++ »), lu dans l'adresse. */
  browseLabel?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="scroll">
      <div className="page iv-page ivq-page">
        <nav className="ivq-tabs" aria-label="Entretiens et entraînement">
          <ul className="ivq-sections">
            {sectionsOf(counts, company).map((s) => (
              <li key={s.key} className={s.key === "standing" ? "ivq-tab-sep" : undefined}>
                <Link href={s.href} aria-current={s.key === current ? "page" : undefined} className={s.key === current ? "on" : undefined}>
                  <span className="lbl">{s.label}</span>
                  <span className="lbl-s" aria-hidden="true">{s.short}</span>
                  {s.count !== undefined ? <span className="n">{s.count}</span> : null}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className={browse ? "ivq has-facets" : "ivq"}>
          {browse ? (
            <div className="ivq-nav" role="region" aria-label="Parcourir les questions">
              <div className="ivq-facets">{browse}</div>
              <details className="ivq-browse">
                <summary>
                  Parcourir les questions{browseLabel}
                </summary>
                {browse}
              </details>
            </div>
          ) : null}
          <main className="ivq-main">{children}</main>
        </div>
      </div>
    </div>
  );
}

/** Entretiens : mes entretiens passés ; leurs questions se travaillent dans les espaces. */
export function EntretiensFrame({
  counts,
  company,
  children,
}: {
  counts?: SpaceCounts;
  company?: string;
  children: ReactNode;
}) {
  return (
    <SpaceFrame current="mine" counts={counts} company={company}>
      {children}
    </SpaceFrame>
  );
}

export type TrainingSection = Exclude<SpaceSection, "mine">;

/** Entraînement : Où j'en suis, les trois espaces, la préparation par entreprise. */
export function TrainingFrame({
  current,
  counts,
  browse,
  browseLabel,
  children,
}: {
  current: TrainingSection;
  counts?: SpaceCounts;
  browse?: ReactNode;
  browseLabel?: ReactNode;
  children: ReactNode;
}) {
  return (
    <SpaceFrame current={current} counts={counts} browse={browse} browseLabel={browseLabel}>
      {children}
    </SpaceFrame>
  );
}
