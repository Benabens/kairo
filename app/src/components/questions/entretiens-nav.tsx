/**
 * Entretiens — la colonne secondaire : « Mes entretiens · Questions · Préparation », et, dans
 * Questions, de quoi s'y promener (à revoir, compétences — celles du profil d'abord —, type
 * d'épreuve, entreprise), chaque entrée avec son nombre. Sous 1000 px, elle passe en tête de
 * page : les trois sections en onglets, le reste replié dans « Parcourir ».
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { filterQuery, sameCompany, UNTAGGED, type Facet, type Facets } from "@/lib/questions/bank";
import type { BankFilter, BankSort } from "@/lib/questions/model";

export type EntretiensSection = "mine" | "questions" | "prep";

const SECTIONS: { key: EntretiensSection; href: string; label: string }[] = [
  { key: "mine", href: "/entretiens", label: "Mes entretiens" },
  { key: "questions", href: "/entretiens/questions", label: "Questions" },
  { key: "prep", href: "/entretiens/preparation", label: "Préparation" },
];

export function EntretiensFrame({
  current,
  counts,
  browse,
  browseLabel,
  children,
}: {
  current: EntretiensSection;
  counts?: Partial<Record<EntretiensSection, number>>;
  /** Ce qui se parcourt dans la section (les compteurs de Questions). */
  browse?: ReactNode;
  /** Sur téléphone : ce que dit « Parcourir » replié (le filtre en cours). */
  browseLabel?: string | null;
  children: ReactNode;
}) {
  return (
    <div className="scroll">
      <div className="page iv-page ivq-page">
        <div className="ivq">
          <nav className="ivq-nav" aria-label="Entretiens">
            <ul className="ivq-sections">
              {SECTIONS.map((s) => (
                <li key={s.key}>
                  <Link href={s.href} aria-current={s.key === current ? "page" : undefined} className={s.key === current ? "on" : undefined}>
                    <span>{s.label}</span>
                    {counts?.[s.key] !== undefined ? <span className="n">{counts[s.key]}</span> : null}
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
          <div className="ivq-main">{children}</div>
        </div>
      </div>
    </div>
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

/** Les compteurs de la banque. Un clic pose (ou retire) ce filtre et garde les autres. */
export function BankFacets({ facets, filter, sort }: { facets: Facets; filter: BankFilter; sort: BankSort }) {
  const base = "/entretiens/questions";
  const toggle = (patch: Partial<BankFilter>, on: boolean): string => {
    const key = Object.keys(patch)[0] as keyof BankFilter;
    return `${base}${filterQuery({ ...filter, ...(on ? { [key]: null } : patch) }, sort)}`;
  };
  return (
    <>
      <section className="ivq-group" aria-label="Réviser">
        <h2>Réviser</h2>
        <ul>
          <FacetLink facet={{ key: "all", label: "Toutes", count: facets.total }} href={toggle({ status: null }, false)} on={!filter.status} />
          {facets.status.map((s) => (
            <FacetLink key={s.key} facet={s} href={toggle({ status: s.key }, filter.status === s.key)} on={filter.status === s.key} />
          ))}
        </ul>
      </section>
      {facets.mine.length ? (
        <section className="ivq-group" aria-label="Ton profil">
          <h2>Ton profil</h2>
          <ul>
            {facets.mine.map((t) => (
              <FacetLink key={t.key} facet={t} href={toggle({ tag: t.key }, filter.tag === t.key)} on={filter.tag === t.key} dim={t.count === 0} />
            ))}
          </ul>
        </section>
      ) : null}
      {facets.others.length || facets.untagged ? (
        <section className="ivq-group" aria-label="Compétences">
          <h2>{facets.mine.length ? "Autres compétences" : "Compétences"}</h2>
          <ul>
            {facets.others.map((t) => (
              <FacetLink key={t.key} facet={t} href={toggle({ tag: t.key }, filter.tag === t.key)} on={filter.tag === t.key} />
            ))}
            {facets.untagged ? (
              <FacetLink
                facet={{ key: UNTAGGED, label: "Sans compétence", count: facets.untagged }}
                href={toggle({ tag: UNTAGGED }, filter.tag === UNTAGGED)}
                on={filter.tag === UNTAGGED}
                dim
              />
            ) : null}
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
    </>
  );
}
