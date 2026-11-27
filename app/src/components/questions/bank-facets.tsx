"use client";

/**
 * La colonne de filtres de la banque : les compteurs viennent du serveur (ils ne dépendent que de
 * l'espace), le filtre posé se lit dans l'adresse (`useBankFilter`) — un clic l'allume aussitôt.
 */
import { filterTitle, listHref, sameCompany, UNTAGGED, type Facet, type Facets } from "@/lib/questions/bank";
import type { BankFilter } from "@/lib/questions/model";
import { tagLabel } from "@/lib/questions/tags";
import type { Space } from "@/lib/training/plan";
import { FilterLink, useBankFilter } from "./bank-url";

function FacetLink({ facet, href, on, dim }: { facet: Facet; href: string; on: boolean; dim?: boolean }) {
  return (
    <li>
      <FilterLink href={href} aria-current={on ? "true" : undefined} className={`${on ? "on" : ""}${dim ? " dim" : ""}`.trim() || undefined}>
        <span className="lbl">{facet.label}</span>
        <span className="n">{facet.count}</span>
      </FilterLink>
    </li>
  );
}

/**
 * Les compteurs de la banque, les topics d'abord. Un clic pose (ou retire) ce filtre et garde
 * les autres. `space` : l'espace du chemin, quand la page en est un.
 */
export function BankFacets({ facets, space }: { facets: Facets; space?: Space | null }) {
  const { filter, sort } = useBankFilter(space);
  const toggle = (patch: Partial<BankFilter>, on: boolean): string => {
    const key = Object.keys(patch)[0] as keyof BankFilter;
    return listHref({ ...filter, ...(on ? { [key]: null } : patch) }, sort);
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

/** « · C++ » après « Parcourir les questions » (sous 1000 px) : le filtre posé. */
export function BrowseLabel({ space }: { space?: Space | null }) {
  const label = filterTitle(useBankFilter(space).filter, (k) => tagLabel(k));
  return label ? <b> · {label}</b> : null;
}
