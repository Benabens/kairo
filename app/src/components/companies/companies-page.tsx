"use client";

/**
 * Entreprises (demande de Ben du 21/10/2026) : « une grande page qui recense chaque entreprise à
 * laquelle j'ai postulé : le logo, quand j'ai postulé, jusqu'où c'est allé […] comme un grand
 * tableau Excel […] mais surtout Ctrl+F pour voir direct ».
 *
 * Un vrai `<table>` : TOUTES les lignes sont dans la page (ni virtualisation, ni groupe replié, ni
 * texte au seul survol), les noms de chaque entreprise sont écrits en clair sur chacune de ses
 * lignes — Ctrl+F « amazon » trouve aussi la ligne « AWS ». En-tête et colonne Entreprise figés,
 * la zone du tableau défile dans les deux sens. Les règles : `lib/company-book.ts` ; aucune n'est
 * propre à cet écran, aucune ne touche la note.
 */
import Link from "next/link";
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";
import { Icon } from "@/components/ui/icons";
import { Switch } from "@/components/ui/switch";
import { Tile } from "@/components/ui/atoms";
import { bookCsv, buildBook, DEFAULT_SORT, filterBook, flatBook, onlyCompany, sortBook, type BookColumn, type BookGroup, type BookRow, type BookSort } from "@/lib/company-book";
import type { InterviewTrace } from "@/lib/company-history";
import { iconUrl } from "@/lib/company-logo";
import { localToday, processLine } from "@/lib/company-process";
import { KIND_TAG_LABELS } from "@/lib/constants";
import { formatCount } from "@/lib/format";
import { historyIndexWith, useAppState, useAppStore } from "@/lib/store";

interface Props {
  interviews: InterviewTrace[];
  /** Les noms de chaque organisation du Réseau à plusieurs noms : son nom, puis ses alias. */
  names: string[][];
  initialQuery: string;
  /** L'entreprise d'une offre (« Voir dans Entreprises », ⌘K) : montrée exactement, par ses clés. */
  initialCompany: string;
}

interface Column {
  key: BookColumn;
  label: string;
  /** Premier sens d'un tri : les dates les plus récentes d'abord, le texte de A à Z. */
  first?: "asc" | "desc";
}

/**
 * Les colonnes, dans l'ordre de la question de Ben (« ils m'ont recalé pour tel poste, dois-je
 * attendre ? ») : tout tient à l'écran en 1440. Le type, le lieu et le lien vers l'annonce vivent
 * sous le poste, le délai sous « Repostuler », « en process » sur l'entreprise ; l'export CSV a tout.
 */
const COLUMNS: Column[] = [
  { key: "company", label: "Entreprise", first: "asc" },
  { key: "title", label: "Poste", first: "asc" },
  { key: "sentOn", label: "Envoyée le", first: "desc" },
  { key: "reached", label: "Étape atteinte", first: "desc" },
  { key: "outcome", label: "Issue", first: "asc" },
  { key: "refusedOn", label: "Refus le", first: "desc" },
  { key: "blocked", label: "Où ça a bloqué", first: "asc" },
  { key: "reapplyOn", label: "Repostuler", first: "asc" },
];

/** « 12/03/2026 » : un tableau qui couvre plusieurs saisons dit toujours l'année. */
function fullDay(d: string | null): string {
  if (!d) return "";
  const [y, m, day] = d.slice(0, 10).split("-");
  return `${day}/${m}/${y}`;
}

const TONE: Record<BookRow["outcome"], string> = { pending: "applied", rejected: "archived", ghosted: "archived", offer: "offer", wishlist: "wishlist" };

export function CompaniesPage({ interviews, names, initialQuery, initialCompany }: Props) {
  const state = useAppState();
  const today = localToday();
  const [query, setQuery] = useState(initialQuery);
  const [company, setCompany] = useState(initialCompany);
  const deferred = useDeferredValue(query);
  const [sort, setSort] = useState<BookSort>(DEFAULT_SORT);
  const [grouped, setGrouped] = useState(true);
  const [wishlist, setWishlist] = useState(false);
  const filterRef = useRef<HTMLInputElement>(null);
  const captionId = useId();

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
    () => buildBook({ index, offers: opportunities, interviews, processes: companyProcesses, names, expiries: offerExpiries }, { wishlist }),
    [index, opportunities, interviews, companyProcesses, names, offerExpiries, wishlist],
  );
  const scoped = useMemo(() => (company.trim() ? onlyCompany(book, company, index.groups) : book), [book, company, index]);
  const shown = useMemo(() => sortBook(filterBook(scoped, deferred), sort), [scoped, deferred, sort]);
  const flat = useMemo(() => (grouped ? [] : flatBook(shown, sort)), [grouped, shown, sort]);

  const total = book.reduce((n, g) => n + g.rows.length, 0);
  const sent = book.reduce((n, g) => n + g.sent, 0);
  const visible = shown.reduce((n, g) => n + g.rows.length, 0);
  const filtering = deferred.trim() !== "" || company.trim() !== "";

  function toggleSort(col: Column) {
    const by = col.key;
    setSort((s) => (s.by === by ? { by, dir: s.dir === "asc" ? "desc" : "asc" } : { by, dir: col.first ?? "asc" }));
  }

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
  const rowsWord = (n: number) => `${formatCount(n)} ligne${n > 1 ? "s" : ""}`;

  return (
    <div className="ent-page">
      <div className="ent-head">
        <h1>Entreprises</h1>
        <p className="page-sum">
          <b>{formatCount(sent)} candidature{sent > 1 ? "s" : ""} envoyée{sent > 1 ? "s" : ""}</b>
          <span className="sep">·</span>
          {formatCount(book.length)} entreprise{book.length > 1 ? "s" : ""}
          <span className="ent-hint">
            <span className="sep">·</span>
            Tout est dans la page : <kbd>⌘F</kbd> ou <kbd>Ctrl F</kbd> trouve une entreprise, un poste, un refus.
          </span>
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
        <Switch label="Grouper par entreprise" checked={grouped} onChange={(e) => setGrouped(e.target.checked)} className="ent-switch" />
        <Switch label="Avec la Wishlist" checked={wishlist} onChange={(e) => setWishlist(e.target.checked)} className="ent-switch" />
        <div className="right">
          <span role="status">
            {filtering ? (
              <>
                <b>{rowsWord(visible)}</b> sur {formatCount(total)} · {formatCount(companies)} entreprise{companies > 1 ? "s" : ""}
              </>
            ) : (
              <b>{rowsWord(total)}</b>
            )}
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
          <p>Quand une carte du Pipeline passe en « Candidaté », elle arrive ici avec son entreprise, son étape et son issue.{wishlist ? "" : " La Wishlist s'affiche avec l'interrupteur au-dessus."}</p>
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
        <div className="ent-wrap panel" role="region" aria-labelledby={captionId} tabIndex={0}>
          <table className={`ent-table${grouped ? " grouped" : ""}`}>
            <caption id={captionId} className="sr-only">
              Tes candidatures{grouped ? ", groupées par entreprise" : ""} : {rowsWord(visible)}. Trié par {COLUMNS.find((c) => c.key === sort.by)?.label.toLowerCase()}, {sort.dir === "asc" ? "ordre croissant" : "ordre décroissant"}.
            </caption>
            <thead>
              <tr>
                {COLUMNS.map((col) => {
                  const active = sort.by === col.key;
                  return (
                    <th key={col.key} scope="col" className={`ent-th-${col.key}`} aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
                      <button type="button" className={`ent-sort${active ? " on" : ""}`} onClick={() => toggleSort(col)}>
                        {col.label}
                        <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" aria-hidden="true" className={active && sort.dir === "desc" ? "down" : ""}>
                          {active ? <path d="m6 15 6-6 6 6" /> : <path d="m7 10 5-5 5 5M7 14l5 5 5-5" />}
                        </svg>
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            {grouped ? (
              shown.map((g) => (
                <tbody key={g.key} className="ent-group">
                  <SummaryRow g={g} today={today} />
                  {g.rows.map((r) => (
                    <Row key={r.id} g={g} r={r} child today={today} />
                  ))}
                </tbody>
              ))
            ) : (
              <tbody>
                {flat.map(({ group, row }) => (
                  <Row key={row.id} g={group} r={row} today={today} />
                ))}
              </tbody>
            )}
          </table>
        </div>
      )}
    </div>
  );
}

/** Le logo : l'icône publique du site de l'employeur quand Kairo le connaît, posée sur la tuile d'initiales. */
function CompanyLogo({ name, domain }: { name: string; domain: string | null }) {
  const [state, setState] = useState<"wait" | "on" | "off">("wait");
  const img = useRef<HTMLImageElement>(null);
  // Une icône déjà en cache se charge avant l'hydratation : son `onLoad` est passé, on lit son état.
  useEffect(() => {
    const el = img.current;
    if (el?.complete) setState(el.naturalWidth > 1 ? "on" : "off");
  }, [domain]);
  return (
    <span className="ent-logo" aria-hidden="true">
      <Tile company={name} size={24} />
      {domain && state !== "off" ? (
        // Une icône distante, chargée par le navigateur depuis le site de l'employeur, sans référent :
        // `next/image` la ferait passer par le serveur de Kairo, ce qu'on ne veut pas.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          ref={img}
          className={state === "on" ? "on" : undefined}
          src={iconUrl(domain)}
          alt=""
          width={16}
          height={16}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={(e) => setState(e.currentTarget.naturalWidth > 1 ? "on" : "off")}
          onError={() => setState("off")}
        />
      ) : null}
    </span>
  );
}

/** Le nom de l'entreprise et TOUS ses autres noms, en clair (Ctrl+F), puis « en process » (126). */
function Names({ g }: { g: BookGroup }) {
  return (
    <>
      <span className="ent-name">{g.name}</span>
      {g.aliases.length ? <span className="ent-aliases"> · {g.aliases.join(" · ")}</span> : null}
      {g.process ? (
        <span className="ent-sub">
          <span className="state-badge process">En process</span> {processLine(g.process)}
        </span>
      ) : null}
    </>
  );
}

/**
 * Sous la ligne de synthèse, chaque candidature redit TOUS les noms de son entreprise (Ctrl+F
 * « amazon » comme « aws » s'arrête sur chacune) — celui de son offre d'abord quand il est autre.
 */
function ChildNames({ g, r }: { g: BookGroup; r: BookRow }) {
  const own = r.company.trim();
  const others = [...g.aliases].sort((a, b) => Number(b === own) - Number(a === own));
  return (
    <span className="ent-co-child">
      <span className="ent-name">{g.name}</span>
      {others.length ? <span className="ent-aliases"> · {others.join(" · ")}</span> : null}
    </span>
  );
}

/** Repostuler : la date, et dessous le délai qui la donne (« 9 mois · noté par toi »). */
function ReapplyCell({ g, today }: { g: BookGroup; today: string }) {
  if (!g.reapplyOn && !g.ruleShort) return null;
  return (
    <>
      {g.reapplyOn ? (
        g.reapplyOn > today
          ? <span className="ent-wait">dès le <span className="mono">{fullDay(g.reapplyOn)}</span></span>
          : <span className="ent-ready">possible depuis le <span className="mono">{fullDay(g.reapplyOn)}</span></span>
      ) : null}
      {g.ruleShort ? <span className="ent-sub">{g.reapplyOn ? g.ruleShort : `${g.ruleShort} — sans date`}</span> : null}
    </>
  );
}

function SummaryRow({ g, today }: { g: BookGroup; today: string }) {
  const traced = g.rows.filter((r) => r.from === "interview").length;
  const parts = [
    g.sent ? `${g.sent} candidature${g.sent > 1 ? "s" : ""}` : null,
    g.active ? `${g.active} en cours` : null,
    traced ? `${traced} entretien${traced > 1 ? "s" : ""} noté${traced > 1 ? "s" : ""} sans candidature` : null,
  ].filter(Boolean);
  const wish = g.rows.filter((r) => r.outcome === "wishlist").length;
  if (wish) parts.push(`${wish} en Wishlist`);
  return (
    <tr className="ent-sum">
      <th scope="rowgroup" className="ent-co">
        <span className="ent-co-in">
          <CompanyLogo name={g.name} domain={g.domain} />
          <span className="ent-co-text"><Names g={g} /></span>
        </span>
      </th>
      <td className="ent-count">{parts.join(" · ")}</td>
      <td />
      <td />
      <td>{g.lastEnded ? <Outcome r={g.lastEnded} /> : null}</td>
      <td className="mono">{fullDay(g.lastEnded?.refusedOn ?? null)}</td>
      <td className="ent-blocked">{g.lastEnded?.blocked}</td>
      <td><ReapplyCell g={g} today={today} /></td>
    </tr>
  );
}

function Outcome({ r }: { r: BookRow }) {
  return (
    <span className="ent-outcome" style={{ "--st": `var(--st-${TONE[r.outcome]})` } as CSSProperties}>
      <span className="st-dot" aria-hidden="true" />
      {r.outcomeLabel}
    </span>
  );
}

function Row({ g, r, child = false, today }: { g: BookGroup; r: BookRow; child?: boolean; today: string }) {
  const store = useAppStore();
  return (
    <tr className={`ent-row${r.outcome === "rejected" ? " refused" : ""}${r.from === "interview" ? " traced" : ""}`}>
      <td className="ent-co">
        {child ? (
          <ChildNames g={g} r={r} />
        ) : (
          <span className="ent-co-in">
            <CompanyLogo name={g.name} domain={g.domain} />
            <span className="ent-co-text"><Names g={g} /></span>
          </span>
        )}
      </td>
      <th scope="row" className="ent-title">
        {r.opportunityId ? (
          <button type="button" className="ent-title-btn" onClick={() => store.openDrawer(r.opportunityId!)}>
            {r.title}
            <span className="sr-only"> — ouvrir la fiche</span>
          </button>
        ) : (
          <Link className="ent-title-btn" href={`/entretiens/${r.interviewId}`}>
            {r.title}
            <span className="sr-only"> — ouvrir l&apos;entretien</span>
          </Link>
        )}
        <span className="ent-sub">
          {r.from === "interview" ? "Noté dans Entretiens, sans candidature dans Kairo" : [r.kind ? KIND_TAG_LABELS[r.kind] : null, r.location].filter(Boolean).join(" · ")}
          {r.url ? (
            <>
              {" · "}
              <a className="ent-link" href={r.url} target="_blank" rel="noopener noreferrer">
                Annonce<span className="sr-only"> de {r.title} (nouvel onglet)</span>
              </a>
            </>
          ) : null}
        </span>
      </th>
      <td className="mono">{fullDay(r.sentOn)}</td>
      <td>{r.reached}</td>
      <td><Outcome r={r} /></td>
      <td className="mono">{fullDay(r.refusedOn)}</td>
      <td className="ent-blocked">
        {r.blocked}
        {r.refusalNote ? <span className="ent-sub">Raison notée : {r.refusalNote}</span> : null}
      </td>
      <td>{child ? null : <ReapplyCell g={g} today={today} />}</td>
    </tr>
  );
}
