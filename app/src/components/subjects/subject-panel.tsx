"use client";

/**
 * La page d'un sujet, en onglets (choix de Ben, labo du 26/11) : en-tête (sorte, nom, ligne
 * d'état), l'état de répétition de ses questions et « S'entraîner », puis Cours · Questions ·
 * Entretiens · Mon CV. Le cours s'écrit en place (Markdown, ⌘↵ enregistre, Échap annule) ; les
 * ajouts au cours s'empilent dessous, datés, sans jamais le réécrire.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { formatDateShort } from "@/lib/format";
import { saveCourseAction } from "@/lib/courses/actions";
import { safeHref } from "@/lib/courses/markdown";
import { sourceLabel } from "@/lib/courses/model";
import { KIND_LABELS } from "@/lib/interviews/model";
import { addEntryAction, linkLineAction, unlinkLineAction } from "@/lib/subjects/actions";
import {
  ENTRY_MAX,
  QUESTION_STATE_LABELS,
  statsLine,
  SUBJECT_KIND_LABELS,
  trainHref,
  type CourseEntry,
  type QuestionState,
  type SubjectView,
} from "@/lib/subjects/model";
import { CourseMarkdown } from "@/components/courses/course-markdown";
import { Icon } from "@/components/ui/icons";

export type Tab = "cours" | "questions" | "entretiens" | "cv";

const TABS: Tab[] = ["cours", "questions", "entretiens", "cv"];
const day = (d: string) => formatDateShort(`${d}T12:00:00Z`);
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
const MISSED_SHOWN = 6;

/** Enregistrer au clavier (⌘↵ ou Ctrl+↵), annuler par Échap. */
function editKeys(e: ReactKeyboardEvent, save: () => void, cancel: () => void) {
  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
    e.preventDefault();
    save();
  } else if (e.key === "Escape") {
    e.preventDefault();
    cancel();
  }
}

function Section({ title, aside, children }: { title: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="sbj-sec">
      <div className="sbj-sec-h">
        <h3>{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** Le cours du sujet, lu ou modifié en place. */
function CourseBlock({ view, available }: { view: SubjectView; available: boolean }) {
  const router = useRouter();
  const [course, setCourse] = useState(view.course);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const textRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => setCourse(view.course), [view.course]);

  const body = course?.body.trim() ? course.body : "";
  const title = view.kind === "project" ? "Ce que j'en dis" : "Mon cours";
  const source = course?.origin === "vault" ? safeHref(course.sourceUrl ?? "") : null;

  function start() {
    setDraft(course?.body ?? "");
    setEditing(true);
    requestAnimationFrame(() => {
      const t = textRef.current;
      if (!t) return;
      t.focus();
      t.setSelectionRange(t.value.length, t.value.length);
    });
  }

  async function save() {
    if (busy) return;
    setBusy(true);
    const res = await saveCourseAction(view.key, course?.label ?? view.label, draft);
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    setCourse({ ...res.value, kind: view.kind });
    setEditing(false);
    toast("Cours enregistré");
    router.refresh();
  }

  const meta = course?.origin === "vault" ? (
    <span className="sbj-src">
      Repris de ta note Obsidian{course.updatedAt ? ` · ${formatDateShort(course.updatedAt)}` : ""}
      {source ? (
        <>
          {" · "}
          <a href={source} {...(source.startsWith("obsidian:") ? {} : { target: "_blank", rel: "noopener noreferrer" })}>
            {sourceLabel(source)}
          </a>
        </>
      ) : null}
    </span>
  ) : course && body ? (
    <span className="sbj-src">
      {course.origin === "mcp" ? "Complété avec Claude" : "Écrit par toi"}
      {course.updatedAt ? ` · ${formatDateShort(course.updatedAt)}` : ""}
    </span>
  ) : null;

  return (
    <Section
      title={title}
      aside={
        <>
          {meta}
          {available && body && !editing ? (
            <button type="button" className="btn btn-subtle btn-sm sbj-push" onClick={start}>
              <Icon name="pen" size={14} /> Modifier
            </button>
          ) : null}
        </>
      }
    >
      {!available ? (
        <p className="sbj-mute" role="status">
          Les cours ne sont pas encore disponibles. Réessaie plus tard.
        </p>
      ) : editing ? (
        <div className="sbj-edit">
          {course?.origin === "vault" ? (
            <p className="crs-note" role="note">
              Ce cours est repris de ton vault : ce que tu changes ici n&apos;y retourne pas, et la synchro ne l&apos;écrasera pas. Reporte-le
              dans ta note.
            </p>
          ) : null}
          <label className="sr-only" htmlFor="sbj-course-text">
            Ton cours sur {view.label}, en Markdown
          </label>
          <textarea
            id="sbj-course-text"
            ref={textRef}
            className="field-in sbj-text"
            value={draft}
            maxLength={100000}
            placeholder={"Ce que tu en comprends, avec tes mots.\n\n## Un titre\n- un point\n**gras**, `code`"}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => editKeys(e, () => void save(), () => setEditing(false))}
          />
          <div className="sbj-acts">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void save()} disabled={busy} aria-keyshortcuts="Meta+Enter">
              Enregistrer <kbd aria-hidden="true">⌘↵</kbd>
            </button>
            <button type="button" className="btn btn-subtle btn-sm" onClick={() => setEditing(false)} disabled={busy}>
              Annuler
            </button>
            <span className="sbj-hint">Markdown</span>
          </div>
        </div>
      ) : body ? (
        <CourseMarkdown source={body} />
      ) : (
        <div className="sbj-empty">
          <p>
            <strong>Pas encore écrit.</strong>{" "}
            {view.kind === "project"
              ? "Écris ce que tu dis de ce projet en entretien, avec tes mots : c'est contre ce texte que Claude juge tes réponses en séance."
              : "Écris ce que tu en comprends, avec tes mots : c'est contre ce texte que Claude juge tes réponses en séance."}
          </p>
          <button type="button" className="btn btn-primary btn-sm" onClick={start}>
            <Icon name="pen" size={14} /> Écrire mon cours
          </button>
        </div>
      )}
    </Section>
  );
}

/** Les ajouts au cours, datés, et le formulaire pour en écrire un. */
function Entries({ view, available }: { view: SubjectView; available: boolean }) {
  const router = useRouter();
  const [entries, setEntries] = useState<CourseEntry[]>(view.entries);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => setEntries(view.entries), [view.entries]);

  async function add() {
    if (busy || !draft.trim()) return;
    setBusy(true);
    const res = await addEntryAction(view.key, view.course?.label ?? view.label, draft);
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    setEntries((l) => [...l, res.value]);
    setDraft("");
    setOpen(false);
    toast("Ajouté au cours");
    router.refresh();
  }

  return (
    <div className="sbj-adds">
      {entries.length ? (
        <>
          <h4>Ajouts</h4>
          <ol className="sbj-add-list">
            {entries.map((e) => (
              <li key={e.id} className="sbj-add">
                <p className="sbj-add-when">
                  <time dateTime={e.createdAt}>{formatDateShort(e.createdAt)}</time>
                  <span>{e.origin === "mcp" ? "ajouté avec Claude, en séance" : "ajouté par toi"}</span>
                </p>
                <CourseMarkdown source={e.body} />
              </li>
            ))}
          </ol>
        </>
      ) : null}
      {!available ? (
        <p className="sbj-mute">Les ajouts au cours ne sont pas encore disponibles.</p>
      ) : open ? (
        <div className="sbj-edit sbj-add-form">
          <label htmlFor="sbj-add-text">Ce que tu ajoutes, daté d&apos;aujourd&apos;hui</label>
          <textarea
            id="sbj-add-text"
            className="field-in sbj-text sbj-text-s"
            value={draft}
            maxLength={ENTRY_MAX}
            placeholder="Ce que tu viens de comprendre, ou de rater. Markdown."
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => editKeys(e, () => void add(), () => setOpen(false))}
            autoFocus
          />
          <div className="sbj-acts">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void add()} disabled={busy || !draft.trim()} aria-keyshortcuts="Meta+Enter">
              Ajouter <kbd aria-hidden="true">⌘↵</kbd>
            </button>
            <button type="button" className="btn btn-subtle btn-sm" onClick={() => setOpen(false)} disabled={busy}>
              Annuler
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="sbj-link" onClick={() => setOpen(true)}>
          <Icon name="plus" size={14} /> Ajouter au cours
        </button>
      )}
    </div>
  );
}

function Missed({ view }: { view: SubjectView }) {
  const [all, setAll] = useState(false);
  if (!view.missed.length) return null;
  const shown = all ? view.missed : view.missed.slice(0, MISSED_SHOWN);
  return (
    <Section title="Ce qui t'a manqué" aside={<span className="sbj-src">tiré de « À retravailler » de chaque question</span>}>
      <ul className="sbj-miss">
        {shown.map((m, i) => (
          <li key={`${m.questionId}-${i}`}>
            <p>{m.text}</p>
            <Link href={`/entrainement/questions/${m.questionId}`}>{m.questionTitle}</Link>
          </li>
        ))}
      </ul>
      {view.missed.length > MISSED_SHOWN && !all ? (
        <button type="button" className="sbj-link" onClick={() => setAll(true)}>
          Voir les {view.missed.length - MISSED_SHOWN} autres
        </button>
      ) : null}
    </Section>
  );
}

function StateChip({ state }: { state: QuestionState }) {
  return <span className={`sbj-state s-${state}`}>{QUESTION_STATE_LABELS[state]}</span>;
}

function Questions({ view }: { view: SubjectView }) {
  if (!view.questions.length) {
    return (
      <p className="sbj-mute">
        Aucune question reliée. Pose la compétence « {view.label} » sur une question depuis sa fiche dans Entraînement, ou demande-le à Claude
        en séance.
      </p>
    );
  }
  const q = `?competence=${encodeURIComponent(view.key)}`;
  return (
    <ul className="sbj-qs">
      {view.questions.map((x) => (
        <li key={x.id}>
          <Link href={`/entrainement/questions/${x.id}${q}`}>
            <span className="t">{x.title}</span>
            <span className="m">
              {x.company} · {day(x.heldOn)}
            </span>
            <StateChip state={x.state} />
          </Link>
        </li>
      ))}
    </ul>
  );
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase() || "?";

function Interviews({ view }: { view: SubjectView }) {
  if (!view.interviews.length) return <p className="sbj-mute">Pas encore tombé en entretien.</p>;
  return (
    <ul className="sbj-ivs">
      {view.interviews.map((i) => (
        <li key={i.id}>
          <Link href={`/entretiens/${i.id}`}>
            <span className="tile" aria-hidden="true">
              {initials(i.company)}
            </span>
            <span className="who">
              <b>{i.company}</b>
              <em>
                {i.title ?? KIND_LABELS[i.kind]} · {day(i.heldOn)}
              </em>
            </span>
            <span className="n">{plural(i.questions, "question", "questions")}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function CvLines({ view, available, cvAvailable }: { view: SubjectView; available: boolean; cvAvailable: boolean }) {
  const router = useRouter();
  const [lines, setLines] = useState(view.lines);
  const [choosing, setChoosing] = useState(false);
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => setLines(view.lines), [view.lines]);
  const linked = new Set(lines.map((l) => l.id));
  const choices = [...view.choices, ...view.lines].filter((l) => !linked.has(l.id) && !l.retired);

  async function link() {
    if (busy || !pick) return;
    setBusy(true);
    const res = await linkLineAction(view.key, view.course?.label ?? view.label, pick);
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    const line = choices.find((c) => c.id === pick);
    if (line) setLines((l) => [...l, line]);
    setPick("");
    setChoosing(false);
    router.refresh();
  }

  async function unlink(id: string) {
    if (busy) return;
    setBusy(true);
    const res = await unlinkLineAction(view.key, id);
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    setLines((l) => l.filter((x) => x.id !== id));
    router.refresh();
  }

  if (!cvAvailable) return <p className="sbj-mute">Mon CV n&apos;est pas encore disponible.</p>;
  return (
    <>
      {lines.length ? (
        <ul className="sbj-cv">
          {lines.map((l) => (
            <li key={l.id}>
              <div>
                <b>{l.text}</b>
                <span>
                  {l.context}
                  {l.retired ? `${l.context ? " · " : ""}retirée de ton CV` : ""}
                </span>
              </div>
              <button type="button" className="btn btn-subtle btn-sm" onClick={() => void unlink(l.id)} disabled={busy} aria-label={`Retirer le lien avec « ${l.text} »`}>
                Retirer
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="sbj-mute">Aucune ligne liée. Relie celles où tu t&apos;en es servi : elles te reviendront ici avant un entretien.</p>
      )}
      {!available ? (
        <p className="sbj-mute">Relier une ligne de Mon CV n&apos;est pas encore disponible.</p>
      ) : choosing ? (
        <div className="sbj-edit sbj-link-form">
          <label htmlFor="sbj-cv-pick">Une ligne de Mon CV</label>
          <select id="sbj-cv-pick" className="field-in" value={pick} onChange={(e) => setPick(e.target.value)} autoFocus>
            <option value="">Choisis une ligne</option>
            {choices.map((c) => (
              <option key={c.id} value={c.id}>
                {c.context ? `${c.context} · ` : ""}
                {c.text}
              </option>
            ))}
          </select>
          <div className="sbj-acts">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void link()} disabled={busy || !pick}>
              Relier
            </button>
            <button type="button" className="btn btn-subtle btn-sm" onClick={() => setChoosing(false)} disabled={busy}>
              Annuler
            </button>
          </div>
        </div>
      ) : choices.length ? (
        <button type="button" className="sbj-link" onClick={() => setChoosing(true)}>
          <Icon name="plus" size={14} /> Relier une ligne de Mon CV
        </button>
      ) : (
        <p className="sbj-mute">
          Toutes tes lignes sont déjà reliées, ou ton CV est vide : <Link href="/cv">ouvre Mon CV</Link>.
        </p>
      )}
    </>
  );
}

export function SubjectPanel({
  view,
  tab,
  onTab,
  coursesAvailable,
  subjectsAvailable,
  cvAvailable,
}: {
  view: SubjectView;
  tab: Tab;
  onTab: (t: Tab) => void;
  coursesAvailable: boolean;
  subjectsAvailable: boolean;
  cvAvailable: boolean;
}) {
  const tabRefs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  const n = view.questions.length;
  const label: Record<Tab, string> = {
    cours: view.kind === "project" ? "Ce que j'en dis" : "Cours",
    questions: `Questions · ${n}`,
    entretiens: `Entretiens · ${view.interviews.length}`,
    cv: `Mon CV${view.lines.length ? ` · ${view.lines.length}` : ""}`,
  };
  const states: { key: QuestionState; one: string; many: string }[] = [
    { key: "new", one: "nouvelle", many: "nouvelles" },
    { key: "due", one: "à revoir", many: "à revoir" },
    { key: "weak", one: "faible", many: "faibles" },
    ...(view.counts.learning ? [{ key: "learning" as const, one: "en cours", many: "en cours" }] : []),
    { key: "mastered", one: "maîtrisée", many: "maîtrisées" },
  ];

  // Flèches gauche / droite, Début et Fin entre les onglets (motif ARIA des onglets).
  function onTabKey(e: ReactKeyboardEvent, at: number) {
    const to = e.key === "ArrowRight" ? at + 1 : e.key === "ArrowLeft" ? at - 1 : e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    const next = TABS[(to + TABS.length) % TABS.length];
    onTab(next);
    tabRefs.current[next]?.focus();
  }

  return (
    <article className="sbj-panel">
      <header className="sbj-hero">
        <div className="sbj-hero-t">
          <p className="sbj-kind">{SUBJECT_KIND_LABELS[view.kind]}</p>
          <h2>{view.label}</h2>
          <p className="sbj-stats">{statsLine(view)}</p>
        </div>
        {n ? (
          <Link className="btn btn-primary" href={trainHref(view.key, n)}>
            <Icon name="play" size={14} /> S&apos;entraîner · {plural(n, "question", "questions")}
          </Link>
        ) : null}
      </header>

      {n ? (
        <ul className="sbj-states" aria-label="Où en sont ses questions">
          {states.map((s) => (
            <li key={s.key} className={view.counts[s.key] ? undefined : "z"}>
              <b>{view.counts[s.key]}</b> {view.counts[s.key] > 1 ? s.many : s.one}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="sbj-tabs" role="tablist" aria-label={`${view.label} : sections`}>
        {TABS.map((t, i) => (
          <button
            key={t}
            ref={(el) => {
              tabRefs.current[t] = el;
            }}
            type="button"
            role="tab"
            id={`sbj-tab-${t}`}
            aria-selected={tab === t}
            aria-controls={`sbj-panel-${t}`}
            tabIndex={tab === t ? 0 : -1}
            className={tab === t ? "on" : undefined}
            onClick={() => onTab(t)}
            onKeyDown={(e) => onTabKey(e, i)}
          >
            {label[t]}
          </button>
        ))}
      </div>

      <div className="sbj-tabpanel" role="tabpanel" id={`sbj-panel-${tab}`} aria-labelledby={`sbj-tab-${tab}`}>
        {tab === "cours" ? (
          <>
            <CourseBlock view={view} available={coursesAvailable} />
            <Entries view={view} available={coursesAvailable && subjectsAvailable} />
            <Missed view={view} />
          </>
        ) : tab === "questions" ? (
          <Questions view={view} />
        ) : tab === "entretiens" ? (
          <Interviews view={view} />
        ) : (
          <CvLines view={view} available={coursesAvailable && subjectsAvailable} cvAvailable={cvAvailable} />
        )}
      </div>
    </article>
  );
}
