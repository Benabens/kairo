"use client";

/**
 * Entreprises (demande de Ben du 21/10/2026) : « une grande page qui recense chaque entreprise à
 * laquelle j'ai postulé : le logo, quand j'ai postulé, jusqu'où c'est allé […] comme un grand
 * tableau Excel […] mais surtout Ctrl+F pour voir direct ».
 *
 * Le tableau (`book-table.tsx`, partagé avec la liste sous l'entonnoir du Pipeline) : TOUTES les
 * lignes sont dans la page, les noms de chaque entreprise en clair sur chacune de ses lignes —
 * Ctrl+F « amazon » trouve aussi la ligne « AWS ». En-tête et colonne Entreprise figés, la zone du
 * tableau défile dans les deux sens. Les règles : `lib/company-book.ts` ; aucune n'est propre à cet
 * écran, aucune ne touche la note.
 * Épurée le 02/11 (retours de Ben) : toujours groupée par entreprise (la vue à plat est celle du
 * Pipeline), candidatures envoyées seulement (la Wishlist vit dans le Pipeline), plus de consigne
 * « ⌘F » ni de compte de lignes hors filtre.
 */
import Link from "next/link";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/ui/icons";
import { BookTable } from "@/components/companies/book-table";
import { bookCsv, buildBook, DEFAULT_SORT, filterBook, onlyCompany, sortBook, type BookSort } from "@/lib/company-book";
import type { InterviewTrace } from "@/lib/company-history";
import { localToday } from "@/lib/company-process";
import { formatCount } from "@/lib/format";
import { historyIndexWith, useAppState } from "@/lib/store";

interface Props {
  interviews: InterviewTrace[];
  /** Les noms de chaque organisation du Réseau à plusieurs noms : son nom, puis ses alias. */
  names: string[][];
  initialQuery: string;
  /** L'entreprise d'une offre (« Voir dans Entreprises », ⌘K) : montrée exactement, par ses clés. */
  initialCompany: string;
}

export function CompaniesPage({ interviews, names, initialQuery, initialCompany }: Props) {
  const state = useAppState();
  const today = localToday();
  const [query, setQuery] = useState(initialQuery);
  const [company, setCompany] = useState(initialCompany);
  const deferred = useDeferredValue(query);
  const [sort, setSort] = useState<BookSort>(DEFAULT_SORT);
  const filterRef = useRef<HTMLInputElement>(null);

  // Le filtre suit l'adresse quand on arrive depuis une offre (« Voir dans Entreprises », ⌘K).
  useEffect(() => setQuery(initialQuery), [initialQuery]);
  useEffect(() => setCompany(initialCompany), [initialCompany]);

  // « / » : le filtre, hors saisie et hors fenêtre ouverte (comme le Réseau).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement;
      if (el.matches("input, textarea, select, [contenteditable]") || document.querySelector(".modal-wrap.open, .cmdk")) return;
      e.preventDefault();
      filterRef.current?.focus();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const { applications, opportunities, events, companyAliasGroups, companyReapplies, postingRules, companyProcesses, offerExpiries } = state;
  const index = useMemo(
    () => historyIndexWith({ applications, opportunities, events, companyAliasGroups, companyReapplies, postingRules }, interviews),
    [applications, opportunities, events, companyAliasGroups, companyReapplies, postingRules, interviews],
  );
  const book = useMemo(
    () => buildBook({ index, offers: opportunities, interviews, processes: companyProcesses, names, expiries: offerExpiries }, { wishlist: false }),
    [index, opportunities, interviews, companyProcesses, names, offerExpiries],
  );
  const scoped = useMemo(() => (company.trim() ? onlyCompany(book, company, index.groups) : book), [book, company, index]);
  const shown = useMemo(() => sortBook(filterBook(scoped, deferred), sort), [scoped, deferred, sort]);

  const total = book.reduce((n, g) => n + g.rows.length, 0);
  const sent = book.reduce((n, g) => n + g.sent, 0);
  const visible = shown.reduce((n, g) => n + g.rows.length, 0);
  const filtering = deferred.trim() !== "" || company.trim() !== "";

  function exportCsv() {
    const blob = new Blob([bookCsv(shown)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `kairo-entreprises-${today}.csv`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const companies = shown.length;
  const appsWord = (n: number) => `${formatCount(n)} candidature${n > 1 ? "s" : ""}`;

  return (
    <main className="ent-page">
      <div className="ent-head">
        <h1>Entreprises</h1>
        <p className="page-sum">
          <b>{formatCount(total)} élément{total > 1 ? "s" : ""}</b>
          {total !== sent ? ` dont ${formatCount(sent)} candidature${sent > 1 ? "s" : ""} envoyée${sent > 1 ? "s" : ""}` : null}
          <span className="sep">·</span>
          {formatCount(book.length)} entreprise{book.length > 1 ? "s" : ""}
        </p>
      </div>

      <div className="toolbar ent-toolbar">
        <label className="r-search ent-search">
          <Icon name="search" />
          <span className="sr-only">Filtrer le tableau</span>
          <input
            ref={filterRef}
            className="field-in"
            type="search"
            placeholder="Filtrer : entreprise, poste, étape, refus…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setQuery("");
                e.currentTarget.blur();
              }
            }}
          />
          <kbd className="ent-kbd" aria-hidden="true">/</kbd>
        </label>
        <div className="right">
          {/* Le résultat d'un filtre seulement : sans filtre, le chapeau dit déjà tout. */}
          <span role="status">
            {filtering ? (
              <>
                <b>{appsWord(visible)}</b> sur {formatCount(total)} · {formatCount(companies)} entreprise{companies > 1 ? "s" : ""}
              </>
            ) : null}
          </span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={exportCsv} disabled={visible === 0}>
            <Icon name="copy" size={13} />
            Exporter en CSV
          </button>
        </div>
      </div>
      {company.trim() ? (
        <div className="fchips ent-chips" role="group" aria-label="Filtres actifs">
          <span className="fchip">
            Entreprise <b>{company.trim()}</b>
            <button type="button" className="x" aria-label={`Retirer le filtre Entreprise ${company.trim()}`} onClick={() => setCompany("")}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
            </button>
          </span>
        </div>
      ) : null}

      {total === 0 ? (
        <div className="panel ent-empty">
          <p><b>Aucune candidature envoyée pour l&apos;instant.</b></p>
          <p>Quand une candidature du Pipeline passe en « Candidaté », elle arrive ici avec son entreprise, son étape et son issue.</p>
          <Link className="tlink-btn" href="/pipeline">Ouvrir le Pipeline</Link>
        </div>
      ) : scoped.length === 0 ? (
        <div className="panel ent-empty">
          <p><b>Aucune candidature chez {company.trim()} pour l&apos;instant.</b></p>
          <p>Ni dans le Pipeline, ni notée dans Entretiens. Un autre nom de la même entreprise ? Relie-les dans le Réseau (alias de son organisation).</p>
          <button type="button" className="tlink-btn" onClick={() => setCompany("")}>Voir toutes les entreprises</button>
        </div>
      ) : visible === 0 ? (
        <div className="panel ent-empty">
          <p><b>Aucune candidature ne correspond à « {deferred.trim()} ».</b></p>
          <p>Le filtre lit le nom de l&apos;entreprise et ses autres noms, le poste, l&apos;étape et l&apos;issue.</p>
          <button type="button" className="tlink-btn" onClick={() => { setQuery(""); filterRef.current?.focus(); }}>Effacer le filtre</button>
        </div>
      ) : (
        <BookTable groups={shown} grouped sort={sort} onSort={setSort} today={today} subject="Tes candidatures" />
      )}
    </main>
  );
}
