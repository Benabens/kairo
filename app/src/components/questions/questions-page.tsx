"use client";

/**
 * Entretiens › Questions — la liste : toutes les questions de mes entretiens et tests, avec
 * d'où elles viennent, leurs compétences et leur état. Le filtre et le tri tiennent dans
 * l'adresse ; la recherche filtre sur place. Clavier : j / k (ou flèches) pour se déplacer,
 * Entrée pour ouvrir, / pour chercher, Échap pour sortir de la recherche.
 */
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { formatDateShort } from "@/lib/format";
import { companyHue, companyInitials } from "@/lib/logo";
import { KIND_LABELS } from "@/lib/interviews/model";
import { applyFilter, filterQuery, isFiltered, SERIES_SIZE, sortBank, topicGroups, UNTAGGED } from "@/lib/questions/bank";
import { EMPTY_FILTER, REVIEW_LABELS, type BankFilter, type BankSort, type Question } from "@/lib/questions/model";
import type { Space } from "@/lib/training/plan";
import { TRAINING } from "./space-nav";
import { FilterLink, replaceQuery, useBankFilter } from "./bank-url";
import { onControl, typingIn } from "@/lib/questions/keys";
import { tagLabel } from "@/lib/questions/tags";
import { Icon } from "@/components/ui/icons";
import { MetaItems } from "@/components/interviews/meta-line";
import { KindBadge, StateBadge } from "./badges";
import { TagChips } from "./tag-chips";

const CLOSE = <Icon name="x" size={13} />;

const SORT_LABELS: Record<BankSort, string> = { topic: "Par compétence", recent: "Récentes", review: "À revoir d'abord" };

/** « Infosys · 27 oct. » : l'entretien d'un filtre `?entretien=`, tel que la banque le connaît. */
function interviewLabel(questions: readonly Question[], id: string): string {
  const ref = questions.find((q) => q.interview.id === id)?.interview;
  return ref ? `${ref.company} · ${formatDateShort(`${ref.heldOn}T12:00:00Z`)}` : "introuvable";
}

function reviewedLabel(q: Question): string {
  if (q.training) return q.training.due ? "à revoir aujourd'hui" : `revient le ${formatDateShort(`${q.training.dueOn}T12:00:00Z`)}`;
  return q.review.reviewedAt ? `revue le ${formatDateShort(q.review.reviewedAt)}` : "jamais revue";
}

export function QuestionsPage({
  questions,
  space,
  stateAvailable,
  profileKeys,
  title = "Questions",
  summary = "Les questions qui te sont vraiment tombées, en test en ligne comme en entretien, rangées par compétence. Choisis-en une, puis entraîne-toi.",
  standing,
  sessionCount,
  empty,
  children,
}: {
  questions: Question[];
  /** L'espace du chemin (`/entrainement/fit`) ; le reste du filtre et le tri se lisent dans l'adresse. */
  space?: Space;
  stateAvailable: boolean;
  /** Les compétences du profil candidat : mises en avant sur chaque question. */
  profileKeys: string[];
  title?: string;
  summary?: string;
  /** Sous le titre d'un espace : ce qui revient aujourd'hui, ce qui est fragile. */
  standing?: ReactNode;
  /** Les questions d'une séance (les miennes ET celles vues en vrai) ; sinon les miennes montrées. */
  sessionCount?: number;
  /** Ce que dit un espace encore vide. */
  empty?: ReactNode;
  /** Sous la liste : les questions vues en vrai de l'espace. */
  children?: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { filter, sort } = useBankFilter(space);
  const [q, setQ] = useState(filter.q);
  const [sel, setSel] = useState(-1);
  const search = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLElement>(null);
  const live = { ...filter, q };
  const mine = useMemo(() => new Set(profileKeys), [profileKeys]);
  // Rangées par topic (défaut) : chaque question une fois, sous sa compétence principale ; `shown`
  // suit l'ordre de l'écran (j / k parcourent les groupes dans l'ordre).
  const groups = useMemo(() => {
    const listed = sortBank(applyFilter(questions, { ...filter, q }), sort);
    return sort === "topic" ? topicGroups(listed, mine, filter.tag) : [{ key: "all", label: "", mine: false, questions: listed }];
  }, [questions, filter, q, sort, mine]);
  const shown = useMemo(() => groups.flatMap((g) => g.questions), [groups]);
  const rank = useMemo(() => new Map(shown.map((x, i) => [x.id, i])), [shown]);
  const at = (id: string) => rank.get(id) ?? -1;
  const query = filterQuery(live, sort);
  // Les liens de la page : l'espace est dans le chemin (`/entrainement/fit`), pas dans la requête ; sur
  // « Toutes les questions », un `?espace=` reçu reste (il fixe la colonne rendue au serveur ; le
  // changer, c'est une navigation ordinaire : `FilterLink`).
  const here = (f: BankFilter, s: BankSort) => `${pathname}${filterQuery({ ...f, space: space ? null : f.space }, s)}`;
  const hrefOf = useCallback((id: string) => `${TRAINING}/questions/${id}${query}`, [query]);
  const seriesCount = Math.min(sessionCount ?? shown.length, SERIES_SIZE);
  // Un autre filtre ou un autre tri : la liste se fond (opacité, --t-med) au lieu de sauter. La
  // frappe dans la recherche, elle, ne rejoue rien ; le premier affichage non plus.
  const listKey = filterQuery({ ...filter, q: "" }, sort);
  const [firstListKey] = useState(listKey);

  // La recherche suit l'adresse (partageable, gardée au retour d'une fiche), sans recharger ni
  // redemander la page : la banque entière est là.
  useEffect(() => {
    const t = setTimeout(() => {
      if (q !== filter.q) replaceQuery(`${pathname}${filterQuery({ ...filter, space: space ? null : filter.space, q }, sort)}`);
    }, 250);
    return () => clearTimeout(t);
  }, [q, filter, sort, pathname, space]);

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
    filter.interview ? { key: "entretien", label: "Entretien", value: interviewLabel(questions, filter.interview), next: { interview: null } } : null,
  ].filter((c): c is NonNullable<typeof c> => c !== null);

  const total = filter.space ? questions.filter((x) => x.space === filter.space).length : questions.length;
  return (
    <>
      <header className="iv-head ivq-head">
        <div>
          <h1>
            {title} {total ? <span className="n">{shown.length === total ? total : `${shown.length} sur ${total}`}</span> : null}
          </h1>
          <p className="page-sum">{summary}</p>
          {standing}
        </div>
        {seriesCount ? (
          // La séance se tire des questions montrées (filtres ET recherche), à revoir d'abord.
          <Link className="btn btn-primary" href={`${TRAINING}/serie${query}`}>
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

      {total || isFiltered(live) ? (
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
            {(["topic", "recent", "review"] as const).map((s) => (
              <FilterLink key={s} href={here(live, s)} className={sort === s ? "on" : undefined} aria-current={sort === s ? "true" : undefined}>
                {SORT_LABELS[s]}
              </FilterLink>
            ))}
          </div>
        </div>
      ) : null}

      {chips.length ? (
        <div className="fchips" role="group" aria-label="Filtres actifs">
          {chips.map((c) => (
            <span key={c.key} className="fchip">
              {c.label} <b>{c.value}</b>
              <FilterLink className="x" aria-label={`Retirer le filtre ${c.label}`} href={here({ ...live, ...c.next }, sort)}>
                {CLOSE}
              </FilterLink>
            </span>
          ))}
          <FilterLink className="tiers-reset" href={here(EMPTY_FILTER, sort)}>
            Effacer les filtres
          </FilterLink>
        </div>
      ) : null}

      {total === 0 && empty ? (
        empty
      ) : total === 0 ? (
        <section className="dcard">
          <p className="dempty">
            Aucune question pour l&apos;instant. Chaque exercice d&apos;un test et chaque question posée en entretien que tu notes dans
            Entretiens arrive ici, rangé par compétence.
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
        <section key={listKey} className={`panel feed ivq-list${listKey === firstListKey ? "" : " swap-in"}`} ref={listRef} aria-label="Questions">
          {groups.map((g) => (
            <div key={g.key} role="group" aria-label={g.label || "Questions"}>
              {g.label ? (
                <div className="group-head ivq-topic">
                  <span aria-hidden="true">{g.label}</span>
                  <span className="n" aria-hidden="true">{g.questions.length}</span>
                  {g.mine ? <span className="ivq-mine">ton profil</span> : null}
                  {g.questions.length > 1 ? (
                    <Link className="ivq-topic-go" href={`${TRAINING}/serie${filterQuery({ ...live, tag: g.key }, sort)}`}>
                      S&apos;entraîner<span className="sr-only"> sur {g.label}</span>
                    </Link>
                  ) : null}
                </div>
              ) : null}
              {g.questions.map((x) => (
                <Link
                  key={x.id}
                  data-row
                  href={hrefOf(x.id)}
                  className={`feed-row iv-row ivq-row${at(x.id) === sel ? " sel" : ""}`}
                  aria-current={at(x.id) === sel ? "true" : undefined}
                  onFocus={() => setSel(at(x.id))}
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
            </div>
          ))}
        </section>
      )}
      {children}
      {shown.length > 1 ? (
        <p className="ivq-keys" aria-hidden="true">
          <kbd>j</kbd> <kbd>k</kbd> se déplacer · <kbd>Entrée</kbd> ouvrir · <kbd>/</kbd> chercher
        </p>
      ) : null}
    </>
  );
}
