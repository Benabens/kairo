"use client";

/**
 * Le tableau des candidatures par entreprise (`lib/company-book.ts`) : celui de la page Entreprises,
 * et la liste sous l'entonnoir du Pipeline (choix de Ben du 28/10/2026). Un seul tableau, deux
 * usages : le Pipeline remplace « Étape atteinte » et « Issue » par une colonne « Étape » qu'il
 * rend (la pastille qui change l'étape), mène de chaque entreprise à son historique et rend ses
 * lignes glissables.
 *
 * Un vrai `<table>` : TOUTES les lignes sont dans la page (ni virtualisation, ni texte au seul
 * survol), les noms de chaque entreprise sont écrits en clair sur chacune de ses lignes — Ctrl+F
 * « amazon » trouve aussi la ligne « AWS ». En-tête et colonne Entreprise figés.
 */
import Link from "next/link";
import { memo, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type HTMLAttributes, type ReactNode } from "react";
import { Tile } from "@/components/ui/atoms";
import { OfferLink } from "@/components/ui/offer-link";
import { entreprisesHref, flatBook, type BookColumn, type BookGroup, type BookRow, type BookSort } from "@/lib/company-book";
import { iconUrl } from "@/lib/company-logo";
import { processLine } from "@/lib/company-process";
import { KIND_TAG_LABELS } from "@/lib/constants";
import { formatCount } from "@/lib/format";

interface Column {
  key: BookColumn | "step";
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

/** Le Pipeline : « Étape » (rendue par lui) à la place de « Étape atteinte » et « Issue ». */
const STEP_COLUMNS: Column[] = [
  ...COLUMNS.slice(0, 3),
  { key: "step", label: "Étape" },
  ...COLUMNS.slice(5),
];

/** « 12/03/2026 » : un tableau qui couvre plusieurs saisons dit toujours l'année. */
function fullDay(d: string | null): string {
  if (!d) return "";
  const [y, m, day] = d.slice(0, 10).split("-");
  return `${day}/${m}/${y}`;
}

const TONE: Record<BookRow["outcome"], string> = { pending: "applied", rejected: "archived", ghosted: "archived", offer: "offer", wishlist: "wishlist" };

export interface BookTableProps {
  /** Ce qu'on montre, déjà filtré et trié. */
  groups: BookGroup[];
  grouped: boolean;
  sort: BookSort;
  onSort: (sort: BookSort) => void;
  today: string;
  /** Ce que le tableau montre, pour qui ne le voit pas (« Tes candidatures », « Candidaté »). */
  subject: string;
  /** Le Pipeline : la colonne « Étape » d'une ligne. Sans elle, « Étape atteinte » et « Issue ». */
  step?: (g: BookGroup, r: BookRow) => ReactNode;
  /** Le Pipeline : la synthèse d'une entreprise mène à son historique (page Entreprises). */
  historyLink?: boolean;
  /** Le Pipeline : ce que porte la ligne d'une candidature (glisser vers une étape, raccourcis). */
  rowProps?: (r: BookRow) => HTMLAttributes<HTMLTableRowElement> & Record<`data-${string}`, string | undefined>;
  className?: string;
}

export function BookTable({ groups, grouped, sort, onSort, today, subject, step, historyLink = false, rowProps, className }: BookTableProps) {
  const captionId = useId();
  const columns = step ? STEP_COLUMNS : COLUMNS;
  const flat = useMemo(() => (grouped ? [] : flatBook(groups, sort)), [grouped, groups, sort]);
  const visible = groups.reduce((n, g) => n + g.rows.length, 0);
  const rowsWord = (n: number) => `${formatCount(n)} ligne${n > 1 ? "s" : ""}`;
  // Le même contexte d'un rendu à l'autre : les lignes mémoïsées ne se redessinent que si LEUR candidature change.
  const ctx: RowContext = useMemo(() => ({ today, step, historyLink, rowProps }), [today, step, historyLink, rowProps]);

  function toggleSort(col: Column) {
    const by = col.key as BookColumn;
    onSort(sort.by === by ? { by, dir: sort.dir === "asc" ? "desc" : "asc" } : { by, dir: col.first ?? "asc" });
  }

  return (
    <div className="ent-wrap panel" role="region" aria-labelledby={captionId} tabIndex={0}>
      <table className={`ent-table${grouped ? " grouped" : ""}${className ? ` ${className}` : ""}`}>
        <caption id={captionId} className="sr-only">
          {subject}{grouped ? ", groupées par entreprise" : ""} : {rowsWord(visible)}. Trié par {COLUMNS.find((c) => c.key === sort.by)?.label.toLowerCase()}, {sort.dir === "asc" ? "ordre croissant" : "ordre décroissant"}.
        </caption>
        <thead>
          <tr>
            {columns.map((col) => {
              if (col.key === "step") return <th key={col.key} scope="col" className="ent-th-step"><span className="ent-sort">{col.label}</span></th>;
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
          groups.map((g) => (
            <tbody key={g.key} className="ent-group">
              <SummaryRow g={g} ctx={ctx} />
              {g.rows.map((r) => (
                <Row key={r.id} g={g} r={r} child ctx={ctx} />
              ))}
            </tbody>
          ))
        ) : (
          <tbody>
            {flat.map(({ group, row }) => (
              <Row key={row.id} g={group} r={row} ctx={ctx} />
            ))}
          </tbody>
        )}
      </table>
    </div>
  );
}

type RowContext = Pick<BookTableProps, "step" | "historyLink" | "rowProps"> & { today: string };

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

/**
 * Trier ou filtrer recopie chaque entreprise (`{ ...g, rows }`, lib/company-book.ts) : on la compare donc champ
 * par champ, ses lignes par identité. Le Pipeline passe ses fonctions (`step`, `rowProps`) en `useCallback` sur
 * ce qu'elles montrent (components/pipeline/funnel.tsx) : elles ne changent qu'avec ses données.
 */
function sameGroup(a: BookGroup, b: BookGroup, rows: boolean): boolean {
  if (a === b) return true;
  for (const k of Object.keys(a) as (keyof BookGroup)[]) {
    if (k === "rows") continue;
    if (a[k] !== b[k]) return false;
  }
  return !rows || (a.rows.length === b.rows.length && a.rows.every((r, i) => r === b.rows[i]));
}

// La synthèse compte les candidatures de l'entreprise ; une ligne ne lit que l'entreprise et SA candidature — sauf
// la colonne Étape du Pipeline (`ctx.step`), qui reçoit l'entreprise entière : là, ses lignes comptent aussi.
const SummaryRow = memo(SummaryRowView, (a, b) => a.ctx === b.ctx && sameGroup(a.g, b.g, true));
const Row = memo(RowView, (a, b) => a.r === b.r && a.child === b.child && a.ctx === b.ctx && sameGroup(a.g, b.g, !!a.ctx.step));

function SummaryRowView({ g, ctx }: { g: BookGroup; ctx: RowContext }) {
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
      {ctx.step ? (
        <td className="ent-step">
          {ctx.historyLink ? (
            <Link className="ent-link" href={entreprisesHref(g.name)}>
              Historique dans Entreprises<span className="sr-only"> : {g.name}</span>
            </Link>
          ) : null}
        </td>
      ) : (
        <>
          <td />
          <td>{g.lastEnded ? <>Dernière issue : <Outcome r={g.lastEnded} /></> : null}</td>
        </>
      )}
      <td className="mono">{fullDay(g.lastEnded?.refusedOn ?? null)}</td>
      <td className="ent-blocked">{g.lastEnded?.blocked}</td>
      <td><ReapplyCell g={g} today={ctx.today} /></td>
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

function RowView({ g, r, child = false, ctx }: { g: BookGroup; r: BookRow; child?: boolean; ctx: RowContext }) {
  const extra = ctx.rowProps?.(r);
  const own = `ent-row${r.outcome === "rejected" ? " refused" : ""}${r.from === "interview" ? " traced" : ""}`;
  return (
    <tr {...extra} className={extra?.className ? `${own} ${extra.className}` : own}>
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
          <OfferLink bare id={r.opportunityId} className="ent-title-btn">
            {r.title}
            <span className="sr-only"> — ouvrir la fiche</span>
          </OfferLink>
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
      {ctx.step ? (
        <td className="ent-step">{ctx.step(g, r)}</td>
      ) : (
        <>
          <td>{r.reached}</td>
          <td><Outcome r={r} /></td>
        </>
      )}
      <td className="mono">{fullDay(r.refusedOn)}</td>
      <td className="ent-blocked">
        {r.blocked}
        {r.refusalNote ? <span className="ent-sub">Raison notée : {r.refusalNote}</span> : null}
      </td>
      <td>{child ? null : <ReapplyCell g={g} today={ctx.today} />}</td>
    </tr>
  );
}
