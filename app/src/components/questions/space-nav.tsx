/**
 * La colonne secondaire d'un espace (« sidebar dans la sidebar »), deux espaces :
 *
 *   Entretiens   — Mes entretiens, et « Questions » qui MÈNE à l'Entraînement (filtré sur
 *                  l'entreprise quand on regarde un entretien) : Entretiens n'héberge plus la banque.
 *   Entraînement — Questions et Préparation ; dans Questions, de quoi s'y promener, les topics
 *                  d'abord (ceux du profil en tête), puis type d'épreuve, entreprise, état.
 *
 * Sous 1000 px, elle passe en tête de page : les sections en onglets, le reste replié dans
 * « Parcourir les questions ».
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { filterQuery, sameCompany, UNTAGGED, type Facet, type Facets } from "@/lib/questions/bank";
import type { BankFilter, BankSort } from "@/lib/questions/model";
import { Icon } from "@/components/ui/icons";

/** L'adresse de l'espace Entraînement (la banque de questions). */
export const TRAINING = "/entrainement";

interface Section {
  key: string;
  href: string;
  label: string;
  count?: number;
  /** La section vit dans un autre espace : la flèche le dit. */
  elsewhere?: string;
}

function SpaceFrame({
  label,
  sections,
  current,
  browse,
  browseLabel,
  children,
}: {
  label: string;
  sections: Section[];
  current: string;
  browse?: ReactNode;
  browseLabel?: string | null;
  children: ReactNode;
}) {
  return (
    <div className="scroll">
      <div className="page iv-page ivq-page">
        <div className="ivq">
          <nav className="ivq-nav" aria-label={label}>
            <ul className="ivq-sections">
              {sections.map((s) => (
                <li key={s.key}>
                  <Link
                    href={s.href}
                    aria-current={s.key === current ? "page" : undefined}
                    className={s.key === current ? "on" : undefined}
                    title={s.elsewhere ? `Dans l'espace ${s.elsewhere}` : undefined}
                  >
                    <span>{s.label}</span>
                    {s.count !== undefined ? <span className="n">{s.count}</span> : null}
                    {s.elsewhere ? (
                      <>
                        <Icon name="arrow" size={13} className="ivq-out" />
                        <span className="sr-only"> (espace {s.elsewhere})</span>
                      </>
                    ) : null}
                  </Link>
                </li>
              ))}
            </ul>
            {browse ? <div className="ivq-facets">{browse}</div> : null}
            {browse ? (
              <details className="ivq-browse">
                <summary>
                  Parcourir les questions{browseLabel ? <b> · {browseLabel}</b> : null}
                </summary>
                {browse}
              </details>
            ) : null}
          </nav>
          <main className="ivq-main">{children}</main>
        </div>
      </div>
    </div>
  );
}

/** Entretiens : mes entretiens passés ; leurs questions se travaillent dans l'Entraînement. */
export function EntretiensFrame({
  counts,
  company,
  children,
}: {
  counts?: { mine?: number; questions?: number };
  /** Sur la fiche d'un entretien : « Questions » mène aux questions de son entreprise. */
  company?: string;
  children: ReactNode;
}) {
  const questions = company ? `${TRAINING}${filterQuery({ tag: null, kind: null, company, status: null, interview: null, q: "" })}` : TRAINING;
  return (
    <SpaceFrame
      label="Entretiens"
      current="mine"
      sections={[
        { key: "mine", href: "/entretiens", label: "Mes entretiens", count: counts?.mine },
        { key: "questions", href: questions, label: company ? `Questions · ${company}` : "Questions", count: company ? undefined : counts?.questions, elsewhere: "Entraînement" },
      ]}
    >
      {children}
    </SpaceFrame>
  );
}

export type TrainingSection = "questions" | "prep";

/** Entraînement : la banque de questions et la préparation par entreprise. */
export function TrainingFrame({
  current,
  counts,
  browse,
  browseLabel,
  children,
}: {
  current: TrainingSection;
  counts?: { questions?: number };
  browse?: ReactNode;
  browseLabel?: string | null;
  children: ReactNode;
}) {
  return (
    <SpaceFrame
      label="Entraînement"
      current={current}
      sections={[
        { key: "questions", href: TRAINING, label: "Questions", count: counts?.questions },
        { key: "prep", href: `${TRAINING}/preparation`, label: "Préparation" },
      ]}
      browse={browse}
      browseLabel={browseLabel}
    >
      {children}
    </SpaceFrame>
  );
}

function FacetLink({ facet, href, on, dim }: { facet: Facet; href: string; on: boolean; dim?: boolean }) {
  return (
    <li>
      <Link href={href} aria-current={on ? "true" : undefined} className={`${on ? "on" : ""}${dim ? " dim" : ""}`.trim() || undefined}>
        <span className="lbl">{facet.label}</span>
        <span className="n">{facet.count}</span>
      </Link>
    </li>
  );
}

/**
 * Les compteurs de la banque, les topics d'abord. Un clic pose (ou retire) ce filtre et garde
 * les autres.
 */
export function BankFacets({ facets, filter, sort }: { facets: Facets; filter: BankFilter; sort: BankSort }) {
  const toggle = (patch: Partial<BankFilter>, on: boolean): string => {
    const key = Object.keys(patch)[0] as keyof BankFilter;
    return `${TRAINING}${filterQuery({ ...filter, ...(on ? { [key]: null } : patch) }, sort)}`;
  };
  const topic = (t: Facet, dim?: boolean) => (
    <FacetLink key={t.key} facet={t} href={toggle({ tag: t.key }, filter.tag === t.key)} on={filter.tag === t.key} dim={dim} />
  );
  return (
    <>
      {facets.mine.length ? (
        <section className="ivq-group" aria-label="Ton profil">
          <h2>Ton profil</h2>
          <ul>{facets.mine.map((t) => topic(t, t.count === 0))}</ul>
        </section>
      ) : null}
      {facets.others.length || facets.untagged ? (
        <section className="ivq-group" aria-label="Compétences">
          <h2>{facets.mine.length ? "Autres compétences" : "Compétences"}</h2>
          <ul>
            {facets.others.map((t) => topic(t))}
            {facets.untagged ? topic({ key: UNTAGGED, label: "Sans compétence", count: facets.untagged }, true) : null}
          </ul>
        </section>
      ) : null}
      <section className="ivq-group" aria-label="Type d'épreuve">
        <h2>Type d&apos;épreuve</h2>
        <ul>
          {facets.kinds.map((k) => (
            <FacetLink key={k.key} facet={k} href={toggle({ kind: k.key }, filter.kind === k.key)} on={filter.kind === k.key} />
          ))}
        </ul>
      </section>
      <section className="ivq-group" aria-label="Entreprises">
        <h2>Entreprises</h2>
        <ul>
          {facets.companies.map((c) => {
            const on = filter.company !== null && sameCompany(c.label, filter.company);
            return <FacetLink key={c.key} facet={c} href={toggle({ company: c.label }, on)} on={on} />;
          })}
        </ul>
      </section>
      <section className="ivq-group" aria-label="État">
        <h2>État</h2>
        <ul>
          {facets.status.map((s) => (
            <FacetLink key={s.key} facet={s} href={toggle({ status: s.key }, filter.status === s.key)} on={filter.status === s.key} />
          ))}
        </ul>
      </section>
    </>
  );
}
