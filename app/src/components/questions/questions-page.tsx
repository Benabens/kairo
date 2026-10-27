"use client";

/**
 * Entretiens › Questions — la liste : toutes les questions de mes entretiens et tests, avec
 * d'où elles viennent, leurs compétences et leur état. Le filtre et le tri tiennent dans
 * l'adresse ; la recherche filtre sur place. Clavier : j / k (ou flèches) pour se déplacer,
 * Entrée pour ouvrir, / pour chercher, Échap pour sortir de la recherche.
 */
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatDateShort } from "@/lib/format";
import { companyHue, companyInitials } from "@/lib/logo";
import { KIND_LABELS } from "@/lib/interviews/model";
import { applyFilter, filterQuery, isFiltered, SERIES_SIZE, sortBank, UNTAGGED } from "@/lib/questions/bank";
import { EMPTY_FILTER, REVIEW_LABELS, type BankFilter, type BankSort, type Question } from "@/lib/questions/model";
import { onControl, typingIn } from "@/lib/questions/keys";
import { tagLabel } from "@/lib/questions/tags";
import { Icon } from "@/components/ui/icons";
import { MetaItems } from "@/components/interviews/meta-line";
import { KindBadge, StateBadge } from "./badges";
import { TagChips } from "./tag-chips";

const CLOSE = <Icon name="x" size={13} />;

function reviewedLabel(q: Question): string {
  return q.review.reviewedAt ? `revue le ${formatDateShort(q.review.reviewedAt)}` : "jamais revue";
}

export function QuestionsPage({
  questions,
  filter,
  sort,
  stateAvailable,
  profileKeys,
}: {
  questions: Question[];
  filter: BankFilter;
  sort: BankSort;
  stateAvailable: boolean;
  /** Les compétences du profil candidat : mises en avant sur chaque question. */
  profileKeys: string[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [q, setQ] = useState(filter.q);
  const [sel, setSel] = useState(-1);
  const search = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLElement>(null);
  const live = { ...filter, q };
  const shown = useMemo(() => sortBank(applyFilter(questions, { ...filter, q }), sort), [questions, filter, q, sort]);
  const query = filterQuery(live, sort);
  const hrefOf = useCallback((id: string) => `/entretiens/questions/${id}${query}`, [query]);
  const mine = useMemo(() => new Set(profileKeys), [profileKeys]);
  const seriesCount = Math.min(shown.length, SERIES_SIZE);

  // La recherche suit l'adresse (partageable, gardée au retour d'une fiche), sans recharger.
  useEffect(() => {
    const t = setTimeout(() => {
      if (q !== filter.q) router.replace(`${pathname}${filterQuery({ ...filter, q }, sort)}`, { scroll: false });
    }, 250);
    return () => clearTimeout(t);
  }, [q, filter, sort, pathname, router]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (typingIn(e.target)) {
        if (e.key === "Escape" && e.target === search.current) {
          if (q) setQ("");
          else search.current?.blur();
        }
        if (e.key === "ArrowDown" && e.target === search.current && shown.length) {
          e.preventDefault();
          search.current?.blur();
          setSel(0);
        }
        return;
      }
      if (e.key === "/") {
        e.preventDefault();
        search.current?.focus();
      } else if (e.key === "j" || e.key === "ArrowDown") {
        e.preventDefault();
        setSel((s) => Math.min(shown.length - 1, s + 1));
      } else if (e.key === "k" || e.key === "ArrowUp") {
        e.preventDefault();
        setSel((s) => Math.max(0, s - 1));
      } else if (e.key === "Enter" && sel >= 0 && shown[sel] && !onControl(e.target)) {
        e.preventDefault();
        router.push(hrefOf(shown[sel].id));
      } else if (e.key === "Escape") {
        setSel(-1);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown, sel, q, router, hrefOf]);

  useEffect(() => {
    if (sel < 0) return;
    const row = listRef.current?.querySelectorAll<HTMLElement>("[data-row]")[sel];
    row?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  const chips: { key: string; label: string; value: string; next: Partial<BankFilter> }[] = [
    filter.status ? { key: "etat", label: "État", value: REVIEW_LABELS[filter.status], next: { status: null } } : null,
    filter.tag ? { key: "competence", label: "Compétence", value: filter.tag === UNTAGGED ? "aucune" : tagLabel(filter.tag), next: { tag: null } } : null,
    filter.kind ? { key: "type", label: "Épreuve", value: KIND_LABELS[filter.kind], next: { kind: null } } : null,
    filter.company ? { key: "entreprise", label: "Entreprise", value: filter.company, next: { company: null } } : null,
  ].filter((c): c is NonNullable<typeof c> => c !== null);

  const total = questions.length;
  return (
    <>
      <header className="iv-head ivq-head">
        <div>
          <h1>
            Questions {total ? <span className="n">{shown.length === total ? total : `${shown.length} sur ${total}`}</span> : null}
          </h1>
          <p className="page-sum">Chaque question de tes entretiens et tests, d&apos;où elle vient et où tu en es. Choisis une compétence, puis entraîne-toi.</p>
        </div>
        {shown.length ? (
          // La série se tire des questions montrées (filtres ET recherche), à revoir d'abord.
          <Link className="btn btn-primary" href={`/entretiens/questions/entrainement${query}`}>
            <Icon name="play" size={14} /> S&apos;entraîner · {seriesCount} question{seriesCount > 1 ? "s" : ""}
          </Link>
        ) : null}
      </header>

      {!stateAvailable ? (
        <p className="ivq-note" role="status">
          Le suivi (état, réponse modèle, compétences gardées) n&apos;est pas encore disponible : tes questions sont là, les compétences
          proposées aussi.
        </p>
      ) : null}

      {total ? (
        <div className="ivq-bar">
          <label className="ivq-search">
            <Icon name="search" size={14} />
            <input
              ref={search}
              className="field-in"
              type="search"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setSel(-1);
              }}
              placeholder="Chercher une question, une entreprise, une compétence"
              aria-label="Chercher dans les questions"
              aria-keyshortcuts="/"
            />
            <kbd aria-hidden="true">/</kbd>
          </label>
          <div className="ivq-seg" role="group" aria-label="Ranger">
            {(["recent", "review"] as const).map((s) => (
              <Link key={s} href={`${pathname}${filterQuery(live, s)}`} className={sort === s ? "on" : undefined} aria-current={sort === s ? "true" : undefined} scroll={false}>
                {s === "recent" ? "Récentes" : "À revoir d'abord"}
              </Link>
            ))}
          </div>
        </div>
      ) : null}

      {chips.length ? (
        <div className="fchips" role="group" aria-label="Filtres actifs">
          {chips.map((c) => (
            <span key={c.key} className="fchip">
              {c.label} <b>{c.value}</b>
              <Link className="x" aria-label={`Retirer le filtre ${c.label}`} href={`${pathname}${filterQuery({ ...live, ...c.next }, sort)}`} scroll={false}>
                {CLOSE}
              </Link>
            </span>
          ))}
          <Link className="tiers-reset" href={`${pathname}${filterQuery(EMPTY_FILTER, sort)}`} scroll={false}>
            Effacer les filtres
          </Link>
        </div>
      ) : null}

      {total === 0 ? (
        <section className="dcard">
          <p className="dempty">
            Aucune question pour l&apos;instant. Chaque exercice d&apos;un test et chaque question posée en entretien que tu notes dans Mes
            entretiens arrive ici, rangé par compétence.
          </p>
          <div className="dcard-foot">
            <Link className="btn btn-ghost btn-sm" href="/entretiens">
              <Icon name="plus" size={14} /> Noter un entretien
            </Link>
          </div>
        </section>
      ) : shown.length === 0 ? (
        <section className="panel">
          <p className="iv-unavail" role="status">
            Aucune question ne correspond{isFiltered(live) ? " à ces filtres" : ""}.
          </p>
        </section>
      ) : (
        <section className="panel feed ivq-list" ref={listRef} aria-label="Questions">
          {shown.map((x, i) => (
            <Link
              key={x.id}
              data-row
              href={hrefOf(x.id)}
              className={`feed-row iv-row ivq-row${i === sel ? " sel" : ""}`}
              aria-current={i === sel ? "true" : undefined}
              onFocus={() => setSel(i)}
            >
              <span className="tile" style={{ ["--th" as string]: companyHue(x.interview.company) }} aria-hidden="true">
                {companyInitials(x.interview.company)}
              </span>
              <span className="f-body">
                <span className="f-title">{x.title}</span>
                <span className="f-meta">
                  <MetaItems
                    items={[
                      <b key="c" className="ivq-co">{x.interview.company}</b>,
                      <KindBadge key="k" kind={x.interview.kind} />,
                      formatDateShort(`${x.interview.heldOn}T12:00:00Z`),
                      `question ${x.rank} sur ${x.of}`,
                      ...(x.format ? [x.format] : []),
                    ]}
                  />
                </span>
                {x.tags.length ? <TagChips tags={x.tags} max={4} mine={mine} /> : null}
              </span>
              <span className="iv-right ivq-right">
                {stateAvailable ? <StateBadge status={x.review.status} /> : null}
                {stateAvailable ? <span className="iv-date">{reviewedLabel(x)}</span> : null}
              </span>
            </Link>
          ))}
        </section>
      )}
      {shown.length > 1 ? (
        <p className="ivq-keys" aria-hidden="true">
          <kbd>j</kbd> <kbd>k</kbd> se déplacer · <kbd>Entrée</kbd> ouvrir · <kbd>/</kbd> chercher
        </p>
      ) : null}
    </>
  );
}
