"use client";

/**
 * « Mon cours » : le cours du sujet de la question, dans un volet à droite qui ne bloque rien (la
 * question reste lisible et notable à côté). Lecture, puis « Modifier » : le Markdown s'écrit en
 * place. Le cours est celui du lien de cours de la question, sinon d'une de ses compétences ; sans
 * l'un ni l'autre, le volet demande de nommer le sujet. Clavier : c ouvre et ferme (depuis la
 * page), Échap ferme (ou annule la modification), ⌘↵ enregistre.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { formatDateShort } from "@/lib/format";
import { linkCourseAction, saveCourseAction } from "@/lib/courses/actions";
import { safeHref } from "@/lib/courses/markdown";
import { courseOf, sourceLabel, type Course, type CourseHolder } from "@/lib/courses/model";
import { subjectHref } from "@/lib/subjects/model";
import { Icon } from "@/components/ui/icons";
import { CourseMarkdown } from "./course-markdown";

const ORIGIN: Record<Course["origin"], string> = { app: "Écrit par toi", mcp: "Complété avec Claude", vault: "Repris de ton vault" };

export function CourseSheet({
  questionId,
  holder,
  courses: initial,
  available,
  open,
  onClose,
}: {
  /** La question (un exercice de la personne) ; null pour une question vue en vrai (pas de lien de cours). */
  questionId: string | null;
  holder: CourseHolder;
  courses: Course[];
  available: boolean;
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [courses, setCourses] = useState(initial);
  const [linked, setLinked] = useState<{ subject: string | null; label: string | null } | undefined>(undefined);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [subjectDraft, setSubjectDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const headRef = useRef<HTMLHeadingElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const before = useRef<Element | null>(null);

  useEffect(() => setCourses(initial), [initial]);
  const found = courseOf(linked === undefined ? holder : { ...holder, courseSubject: linked.subject }, courses);
  // Un sujet qu'on vient de nommer, sans cours encore : son nom tel que tapé (« Fit & motivation »).
  const target = found && !found.course && linked?.subject === found.subject && linked.label ? { ...found, label: linked.label } : found;
  const course = target?.course ?? null;
  const askSubject = renaming || !target;

  // Ouvert : le focus va au titre du volet ; fermé : il revient où il était.
  useEffect(() => {
    if (open) {
      before.current = document.activeElement;
      headRef.current?.focus();
    } else {
      setEditing(false);
      setRenaming(false);
      if (before.current instanceof HTMLElement) before.current.focus();
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      if (editing) setEditing(false);
      else if (renaming) setRenaming(false);
      else onClose();
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, editing, renaming, onClose]);

  function startEdit() {
    setDraft(course?.body ?? "");
    setEditing(true);
    // Le curseur en fin de texte : on complète un cours plus souvent qu'on ne le réécrit.
    requestAnimationFrame(() => {
      const t = textRef.current;
      if (!t) return;
      t.focus();
      t.setSelectionRange(t.value.length, t.value.length);
      t.scrollTop = t.scrollHeight;
    });
  }

  async function save() {
    if (!target || busy) return;
    setBusy(true);
    const res = await saveCourseAction(target.subject, target.label, draft);
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    setCourses((list) => [...list.filter((c) => c.subject !== res.value.subject), res.value]);
    setEditing(false);
    toast("Cours enregistré");
    router.refresh();
  }

  async function relink(e: React.FormEvent) {
    e.preventDefault();
    if (!questionId || busy || !subjectDraft.trim()) return;
    setBusy(true);
    const res = await linkCourseAction(questionId, subjectDraft);
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    setLinked(res.value);
    setRenaming(false);
    setSubjectDraft("");
    router.refresh();
  }

  // La base n'admet que https, http et obsidian ; on le revérifie avant d'en faire un lien.
  const url = safeHref(target?.url ?? course?.sourceUrl ?? "");
  const subjects = [...new Set([...courses.map((c) => c.label), ...holder.tags.map((t) => t.label)])].sort((a, b) => a.localeCompare(b, "fr"));

  return (
    <aside className="crs-sheet" data-open={open} aria-labelledby="crs-h" hidden={!open}>
      <header className="crs-head">
        <div className="crs-titles">
          <h2 id="crs-h" ref={headRef} tabIndex={-1}>
            Mon cours
          </h2>
          {target && !renaming ? <p className="crs-subject">{target.label}</p> : null}
        </div>
        <button type="button" className="btn btn-subtle btn-sm crs-close" onClick={onClose} aria-label="Fermer Mon cours" aria-keyshortcuts="Escape">
          <Icon name="x" size={14} />
        </button>
      </header>

      <div className="crs-body">
        {!available ? (
          <p className="crs-empty" role="status">Les cours ne sont pas encore disponibles. Réessaie plus tard.</p>
        ) : askSubject ? (
          questionId ? (
            <form className="crs-subject-form" onSubmit={(e) => void relink(e)}>
              <label htmlFor="crs-subject-in">
                {target ? "Le sujet de cette question" : "Cette question n'a pas encore de sujet. Nomme-le : son cours s'ouvrira ici, pour toutes les questions du même sujet."}
              </label>
              <input
                id="crs-subject-in"
                className="field-in"
                list="crs-subjects"
                value={subjectDraft}
                placeholder="RAG, Probabilités, Fit & motivation…"
                maxLength={40}
                onChange={(e) => setSubjectDraft(e.target.value)}
                autoFocus
              />
              <datalist id="crs-subjects">
                {subjects.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
              <div className="crs-acts">
                <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !subjectDraft.trim()}>
                  Relier au cours
                </button>
                {target ? (
                  <button type="button" className="btn btn-subtle btn-sm" onClick={() => setRenaming(false)}>
                    Annuler
                  </button>
                ) : null}
              </div>
            </form>
          ) : (
            <p className="crs-empty">Cette question n&apos;a pas de sujet.</p>
          )
        ) : editing ? (
          <div className="crs-edit">
            {course?.origin === "vault" ? (
              <p className="crs-note" role="note">
                Ce cours est repris de ton vault : ce que tu changes ici n&apos;y retourne pas, et la synchro ne l&apos;écrasera pas. Reporte-le dans ta note.
              </p>
            ) : null}
            <label className="sr-only" htmlFor="crs-text">
              Ton cours sur {target!.label}, en Markdown
            </label>
            <textarea
              id="crs-text"
              ref={textRef}
              className="field-in crs-text"
              value={draft}
              maxLength={100000}
              placeholder={"Ce que tu en comprends, avec tes mots.\n\n## Un titre\n- un point\n**gras**, `code`"}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  void save();
                }
              }}
            />
            <div className="crs-acts">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void save()} disabled={busy} aria-keyshortcuts="Meta+Enter">
                Enregistrer <kbd aria-hidden="true">⌘↵</kbd>
              </button>
              <button type="button" className="btn btn-subtle btn-sm" onClick={() => setEditing(false)} disabled={busy}>
                Annuler
              </button>
              <span className="crs-hint">Markdown</span>
            </div>
          </div>
        ) : course && course.body.trim() ? (
          <>
            <CourseMarkdown source={course.body} />
            <p className="crs-meta">
              {ORIGIN[course.origin]}
              {course.updatedAt ? ` · ${formatDateShort(course.updatedAt)}` : ""}
            </p>
          </>
        ) : (
          <div className="crs-empty">
            <p>
              Tu n&apos;as pas encore écrit ton cours sur <b>{target!.label}</b>. Écris-le avec tes mots : c&apos;est contre lui que
              Claude juge tes réponses en séance.
            </p>
            <button type="button" className="btn btn-primary btn-sm" onClick={startEdit}>
              <Icon name="pen" size={14} /> Écrire mon cours
            </button>
          </div>
        )}
      </div>

      {available && target && !askSubject && !editing ? (
        <footer className="crs-foot">
          {course && course.body.trim() ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={startEdit}>
              <Icon name="pen" size={14} /> Modifier
            </button>
          ) : null}
          {url ? (
            <a className="btn btn-ghost btn-sm" href={url} {...(url.startsWith("obsidian:") ? {} : { target: "_blank", rel: "noopener noreferrer" })}>
              <Icon name="external" size={14} /> {sourceLabel(url)}
            </a>
          ) : null}
          {/* La page n'existe que pour un sujet écrit ou une compétence de question (sinon, 404). */}
          {course || holder.tags.some((t) => t.key === target.subject) ? (
            <Link className="btn btn-ghost btn-sm" href={subjectHref(target.subject)}>
              <Icon name="book" size={14} /> Ouvrir dans Mes compétences
            </Link>
          ) : null}
          {questionId ? (
            <button type="button" className="ivq-linkbtn crs-push" onClick={() => setRenaming(true)}>
              Changer de sujet
            </button>
          ) : null}
        </footer>
      ) : null}
    </aside>
  );
}
