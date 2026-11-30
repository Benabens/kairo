"use client";

/**
 * La page d'un sujet, comme une page Obsidian (choix de Ben, labo du 30/11, direction « Note ») :
 * le titre et « S'entraîner » (avec ce qui est à revoir), une ligne de méta, puis la note. Un clic
 * n'importe où dans la note la passe toute en texte brut, même police, sans cadre ; un clic ailleurs
 * ou Échap la rend. Elle s'enregistre toute seule. Les ajouts au cours y sont fondus, sans date ;
 * modifier la note les y fait entrer pour de bon. En bas, repliable : ce qui est tombé en entretien,
 * ce qui t'a manqué, les entretiens, Mon CV.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { formatDateShort } from "@/lib/format";
import { safeHref } from "@/lib/courses/markdown";
import { sourceLabel } from "@/lib/courses/model";
import { KIND_LABELS } from "@/lib/interviews/model";
import { linkLineAction, saveNoteAction, unlinkLineAction } from "@/lib/subjects/actions";
import { noteText, QUESTION_STATE_LABELS, SUBJECT_KIND_LABELS, trainHref, type SubjectView } from "@/lib/subjects/model";
import { CourseMarkdown } from "@/components/courses/course-markdown";
import { Icon } from "@/components/ui/icons";

const day = (d: string) => formatDateShort(`${d}T12:00:00Z`);
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
const SAVE_AFTER = 800;

type SaveState = "idle" | "saving" | "saved" | "error";

/**
 * Où placer le curseur dans le texte brut pour un clic dans la note rendue : le nœud de texte
 * cliqué est un morceau du Markdown (le gras, le code ne sont que des balises autour) ; on le
 * retrouve dans la source. Introuvable : à la fin.
 */
function caretFromClick(e: ReactMouseEvent, source: string): number {
  const doc = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null };
  let node: Node | null = null;
  let offset = 0;
  if (doc.caretPositionFromPoint) {
    const p = doc.caretPositionFromPoint(e.clientX, e.clientY);
    if (p) ({ offsetNode: node, offset } = p);
  } else if (document.caretRangeFromPoint) {
    const r = document.caretRangeFromPoint(e.clientX, e.clientY);
    if (r) ({ startContainer: node, startOffset: offset } = r);
  }
  const text = node?.nodeType === Node.TEXT_NODE ? (node.textContent ?? "") : "";
  if (text.trim().length < 2) return source.length;
  const at = source.indexOf(text);
  return at < 0 ? source.length : at + Math.min(offset, text.length);
}

/** La note du sujet : lue, ou toute en texte brut le temps de l'écrire. */
function Note({ view, available, onState }: { view: SubjectView; available: boolean; onState: (s: SaveState) => void }) {
  const router = useRouter();
  const fromView = noteText(view.course?.body ?? "", view.entries);
  const [text, setText] = useState(fromView);
  const [editing, setEditing] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const caret = useRef(0);
  // Ce que la base a ; les ajouts encore à part (ils entrent dans le cours au premier enregistrement).
  const saved = useRef(fromView);
  const folded = useRef(view.entries.map((e) => e.id));
  const draft = useRef(fromView);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busy = useRef<Promise<void> | null>(null);
  const label = view.course?.label ?? view.label;

  // La page relue par le serveur (après un enregistrement, ou un ajout de Claude) : hors écriture seulement.
  useEffect(() => {
    if (editing) return;
    setText(fromView);
    saved.current = fromView;
    draft.current = fromView;
    folded.current = view.entries.map((e) => e.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromView]);

  const save = useCallback((): Promise<void> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const run = async (): Promise<void> => {
      const body = draft.current;
      if (body === saved.current) return;
      onState("saving");
      const ids = folded.current;
      const res = await saveNoteAction(view.key, label, body, ids);
      if (!res.ok) {
        onState("error");
        toast.error(res.error);
        return;
      }
      saved.current = body;
      folded.current = folded.current.filter((id) => !ids.includes(id));
      onState(draft.current === body ? "saved" : "saving");
      // Des frappes pendant l'enregistrement : on repart.
      if (draft.current !== body) await run();
    };
    // Un enregistrement à la fois, dans l'ordre.
    const next = (busy.current ?? Promise.resolve()).then(run);
    busy.current = next;
    return next;
  }, [view.key, label, onState]);

  // En quittant le sujet (autre sujet, autre page) : ce qui n'est pas encore parti part.
  useEffect(
    () => () => {
      if (draft.current !== saved.current) void saveNoteAction(view.key, label, draft.current, folded.current);
    },
    [view.key, label],
  );

  useEffect(() => {
    if (!editing) return;
    const warn = (e: BeforeUnloadEvent) => {
      if (draft.current !== saved.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [editing]);

  const fit = () => {
    const t = area.current;
    if (!t) return;
    t.style.height = "auto";
    t.style.height = `${t.scrollHeight}px`;
  };

  useLayoutEffect(() => {
    if (!editing || !area.current) return;
    fit();
    area.current.focus({ preventScroll: true });
    area.current.setSelectionRange(caret.current, caret.current);
  }, [editing]);

  function open(at: number) {
    if (!available) return;
    caret.current = at;
    draft.current = text;
    setEditing(true);
  }

  async function close() {
    setText(draft.current);
    setEditing(false);
    const changed = draft.current !== saved.current;
    await save();
    if (changed) router.refresh();
  }

  function onRenderedClick(e: ReactMouseEvent) {
    // Un lien s'ouvre ; une sélection de texte se copie : ni l'un ni l'autre n'ouvre l'écriture.
    if ((e.target as HTMLElement).closest("a") || window.getSelection()?.toString()) return;
    open(caretFromClick(e, text));
  }

  if (!available) {
    return (
      <p className="sbj-mute" role="status">
        Les cours ne sont pas encore disponibles. Réessaie plus tard.
      </p>
    );
  }

  if (editing) {
    return (
      <div className="sbj-writing">
        {view.course?.origin === "vault" ? (
          <p className="crs-note" role="note">
            Repris de ton vault : ce que tu changes ici n&apos;y retourne pas, et la synchro ne l&apos;écrasera plus. Reporte-le dans ta
            note.
          </p>
        ) : null}
        <label className="sr-only" htmlFor="sbj-note-text">
          Ta note sur {view.label}, en Markdown
        </label>
        <textarea
          id="sbj-note-text"
          ref={area}
          className="sbj-raw"
          defaultValue={text}
          maxLength={100000}
          spellCheck
          placeholder={"Titres, listes, `code` : du Markdown, comme dans Obsidian."}
          onChange={(e) => {
            draft.current = e.target.value;
            fit();
            onState("idle");
            if (timer.current) clearTimeout(timer.current);
            timer.current = setTimeout(() => void save(), SAVE_AFTER);
          }}
          onBlur={() => void close()}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
        />
      </div>
    );
  }

  if (!text) {
    return (
      <button type="button" className="sbj-ph" onClick={() => open(0)}>
        {view.kind === "project"
          ? "Écris ici ce que tu dis de ce projet en entretien, avec tes mots : c'est contre ce texte que Claude juge tes réponses en séance."
          : "Écris ici ce que tu en comprends, avec tes mots : c'est contre ce texte que Claude juge tes réponses en séance."}
      </button>
    );
  }

  return (
    <div className="sbj-reading">
      <button type="button" className="sbj-edit-skip" onClick={() => open(text.length)}>
        Modifier la note
      </button>
      {/* La note se clique comme une page Obsidian ; au clavier, « Modifier la note » juste avant. */}
      <div className="sbj-md" onClick={onRenderedClick}>
        <CourseMarkdown source={text} />
      </div>
    </div>
  );
}

/** Un repli du bas de la page : titre, compte, contenu. */
function Fold({ title, count, open = false, children }: { title: string; count?: number; open?: boolean; children: ReactNode }) {
  return (
    <details className="sbj-fold" open={open}>
      <summary>
        <Icon name="chevron" size={12} className="sbj-fold-i" />
        {title}
        {count ? <span className="n">{count}</span> : null}
      </summary>
      <div className="sbj-fold-in">{children}</div>
    </details>
  );
}

function Questions({ view }: { view: SubjectView }) {
  const q = `?competence=${encodeURIComponent(view.key)}`;
  return (
    <ul className="sbj-qs">
      {view.questions.map((x) => (
        <li key={x.id}>
          <Link href={`/entrainement/questions/${x.id}${q}`}>
            <span className="t">{x.title}</span>
            <span className="m">
              {x.company}
              {x.state !== "new" ? <span className={`sbj-st s-${x.state}`}> · {QUESTION_STATE_LABELS[x.state].toLowerCase()}</span> : null}
            </span>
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

function CvLines({ view, available }: { view: SubjectView; available: boolean }) {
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
              <button
                type="button"
                className="btn btn-subtle btn-sm"
                onClick={() => void unlink(l.id)}
                disabled={busy}
                aria-label={`Retirer le lien avec « ${l.text} »`}
              >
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

const SAVE_LABELS: Record<Exclude<SaveState, "idle">, string> = { saving: "Enregistrement…", saved: "Enregistré", error: "Pas enregistré" };

export function SubjectPanel({
  view,
  coursesAvailable,
  subjectsAvailable,
  cvAvailable,
}: {
  view: SubjectView;
  coursesAvailable: boolean;
  subjectsAvailable: boolean;
  cvAvailable: boolean;
}) {
  const [state, setState] = useState<SaveState>("idle");
  const n = view.questions.length;
  const due = view.counts.due;
  const course = view.course;
  const source = course?.origin === "vault" ? safeHref(course.sourceUrl ?? "") : null;
  const missed = view.missed;

  return (
    <article className="sbj-note">
      <header className="sbj-title">
        <h2>{view.label}</h2>
        {n ? (
          <Link
            className="btn btn-subtle btn-sm sbj-train"
            href={trainHref(view.key, n)}
            aria-label={`S'entraîner sur ${plural(n, "question", "questions")}${due ? `, dont ${due} à revoir` : ""}`}
          >
            <Icon name="play" size={12} /> S&apos;entraîner
            {due ? <span className="sbj-due"> · {due} à revoir</span> : null}
          </Link>
        ) : null}
      </header>
      <p className="sbj-meta">
        <span>{SUBJECT_KIND_LABELS[view.kind]}</span>
        {course?.origin === "vault" ? (
          <>
            <span aria-hidden="true"> · </span>
            <span>repris d&apos;Obsidian</span>
            {source ? (
              <>
                <span aria-hidden="true"> · </span>
                <a href={source} {...(source.startsWith("obsidian:") ? {} : { target: "_blank", rel: "noopener noreferrer" })}>
                  {source.startsWith("obsidian:") ? "Ouvrir" : sourceLabel(source)} <Icon name="external" size={11} />
                </a>
              </>
            ) : null}
          </>
        ) : course?.origin === "mcp" ? (
          <>
            <span aria-hidden="true"> · </span>
            <span>écrit avec Claude</span>
          </>
        ) : null}
        {view.hidden ? (
          <>
            <span aria-hidden="true"> · </span>
            <span>retiré de ta liste</span>
          </>
        ) : null}
        <span className={`sbj-saved${state === "error" ? " err" : ""}`} role="status" aria-live="polite">
          {state === "idle" ? "" : SAVE_LABELS[state]}
        </span>
      </p>

      <Note view={view} available={coursesAvailable} onState={setState} />

      <div className="sbj-linked">
        {n ? (
          <>
            <Fold title="Tombé en entretien" count={n} open>
              <Questions view={view} />
            </Fold>
            {missed.length ? (
              <Fold title="Ce qui t'a manqué" count={missed.length}>
                <ul className="sbj-miss">
                  {missed.map((m, i) => (
                    <li key={`${m.questionId}-${i}`}>
                      <p>{m.text}</p>
                      <Link href={`/entrainement/questions/${m.questionId}`}>{m.questionTitle}</Link>
                    </li>
                  ))}
                </ul>
              </Fold>
            ) : null}
            <Fold title="Entretiens" count={view.interviews.length}>
              <Interviews view={view} />
            </Fold>
          </>
        ) : (
          <p className="sbj-mute sbj-noq">
            Aucune question d&apos;entretien reliée. Pose la compétence « {view.label} » sur une question depuis Entraînement, ou demande-le
            à Claude en séance.
          </p>
        )}
        {cvAvailable ? (
          <Fold title="Mon CV" count={view.lines.length}>
            <CvLines view={view} available={coursesAvailable && subjectsAvailable} />
          </Fold>
        ) : null}
      </div>
    </article>
  );
}
