"use client";

/**
 * « Mes compétences », le Carnet (choix de Ben, labo du 26/11) : la liste des sujets à gauche
 * (recherche, rubriques Compétences puis Projets), le sujet ouvert à droite. Clavier : j / k
 * changent de sujet, / va à la recherche. Sur un téléphone : la liste, puis le sujet en plein
 * écran avec un retour.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { createSubjectAction } from "@/lib/subjects/actions";
import { filterSubjects, subjectHref, subjectOrder, type SubjectKind, type SubjectList, type SubjectRow, type SubjectView } from "@/lib/subjects/model";
import { typingIn } from "@/lib/questions/keys";
import { Icon } from "@/components/ui/icons";
import { SubjectPanel, type Tab } from "./subject-panel";

function Rubric({ title, rows, current }: { title: string; rows: SubjectRow[]; current: string | null }) {
  if (!rows.length) return null;
  return (
    <section className="sbj-rubric" aria-label={title}>
      <h2>
        {title} <span className="n">{rows.length}</span>
      </h2>
      <ul>
        {rows.map((r) => (
          <li key={r.key}>
            <Link href={subjectHref(r.key)} className={r.key === current ? "on" : undefined} aria-current={r.key === current ? "page" : undefined}>
              <span className="t">{r.label}</span>
              <span className="m">{r.meta}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function NewSubject({ subjectsAvailable, onDone }: { subjectsAvailable: boolean; onDone: () => void }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<SubjectKind>("skill");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    const res = await createSubjectAction(name, kind);
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    if (!res.value.created) toast("Ce sujet existe déjà : le voici.");
    onDone();
    router.push(subjectHref(res.value.key));
    router.refresh();
  }

  return (
    <form className="sbj-new" onSubmit={(e) => void submit(e)}>
      <label htmlFor="sbj-new-name">Nom du sujet</label>
      <input
        id="sbj-new-name"
        className="field-in"
        value={name}
        maxLength={40}
        placeholder="Probabilités, Biosynex…"
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") onDone();
        }}
        autoFocus
      />
      <fieldset className="sbj-kinds">
        <legend className="sr-only">Sorte de sujet</legend>
        <label>
          <input type="radio" name="sbj-kind" checked={kind === "skill"} onChange={() => setKind("skill")} /> Compétence
        </label>
        <label>
          <input type="radio" name="sbj-kind" checked={kind === "project"} onChange={() => setKind("project")} disabled={!subjectsAvailable} /> Projet
        </label>
      </fieldset>
      {!subjectsAvailable ? <p className="sbj-mute">Les projets ne sont pas encore disponibles.</p> : null}
      <div className="sbj-acts">
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !name.trim()}>
          Créer
        </button>
        <button type="button" className="btn btn-subtle btn-sm" onClick={onDone}>
          Annuler
        </button>
      </div>
    </form>
  );
}

export function SubjectsPage({
  list,
  view,
  explicit,
  coursesAvailable,
  subjectsAvailable,
  cvAvailable,
}: {
  list: SubjectList;
  view: SubjectView | null;
  /** Un sujet nommé dans l'adresse : sur un téléphone, il s'ouvre en plein écran. */
  explicit: boolean;
  coursesAvailable: boolean;
  subjectsAvailable: boolean;
  cvAvailable: boolean;
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const [tab, setTab] = useState<Tab>("cours");
  const searchRef = useRef<HTMLInputElement>(null);
  const shown = useMemo(() => filterSubjects(list, q), [list, q]);
  const order = useMemo(() => subjectOrder(list), [list]);
  const total = order.length;
  const current = view?.key ?? null;

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || typingIn(e.target)) return;
      if (e.key === "/") {
        e.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if ((e.key === "j" || e.key === "k") && order.length > 1) {
        e.preventDefault();
        const at = current ? order.indexOf(current) : -1;
        const next = order[(at + (e.key === "j" ? 1 : order.length - 1) + order.length) % order.length];
        router.push(subjectHref(next), { scroll: false });
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [order, current, router]);

  const nothing = shown.skills.length + shown.projects.length === 0;

  // Le shell bloque le document : la page défile dans son propre `.scroll`, comme les autres écrans
  // (sans lui, rien ne bougeait à la molette ni au trackpad, retour de Ben du 29/11).
  return (
    <div className="scroll">
      <div className={`page sbj-page${explicit ? " is-subject" : ""}`}>
        <header className="iv-head sbj-head">
          <div>
            <h1>
              Mes compétences {total ? <span className="n">{total}</span> : null}
            </h1>
            <p className="page-sum">Ce que tu prépares pour tes entretiens : tes cours, tes questions, où c&apos;est tombé.</p>
          </div>
        </header>

        <div className="sbj-grid">
          <nav className="sbj-list" aria-label="Mes sujets">
            {total ? (
              <label className="sbj-search">
                <span className="sr-only">Chercher un sujet</span>
                <Icon name="search" size={14} />
                <input
                  ref={searchRef}
                  type="search"
                  value={q}
                  placeholder="Chercher un sujet"
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      setQ("");
                      e.currentTarget.blur();
                    }
                  }}
                />
                <kbd aria-hidden="true">/</kbd>
              </label>
            ) : null}
            <Rubric title="Compétences" rows={shown.skills} current={current} />
            <Rubric title="Projets" rows={shown.projects} current={current} />
            {total && nothing ? <p className="sbj-mute sbj-none">Aucun sujet ne porte ce nom.</p> : null}
            {creating ? (
              <NewSubject subjectsAvailable={subjectsAvailable} onDone={() => setCreating(false)} />
            ) : coursesAvailable ? (
              <button type="button" className="sbj-link" onClick={() => setCreating(true)}>
                <Icon name="plus" size={14} /> Nouveau sujet
              </button>
            ) : null}
          </nav>

          <main className="sbj-detail" aria-label={view ? view.label : "Sujet"}>
            <Link className="sbj-back" href="/competences">
              <Icon name="chevron" size={14} className="sbj-back-i" /> Mes compétences
            </Link>
            {view ? (
              <SubjectPanel
                key={view.key}
                view={view}
                tab={tab}
                onTab={setTab}
                coursesAvailable={coursesAvailable}
                subjectsAvailable={subjectsAvailable}
                cvAvailable={cvAvailable}
              />
            ) : (
              <div className="sbj-empty">
                <p>
                  <strong>Pas encore de sujet.</strong> Note un entretien : ses questions apportent leurs compétences ici. Ou crée un sujet
                  toi-même, une compétence (RAG, Probabilités) ou un projet dont tu parles en entretien.
                </p>
                {coursesAvailable ? (
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => setCreating(true)}>
                    <Icon name="plus" size={14} /> Nouveau sujet
                  </button>
                ) : null}
              </div>
            )}
          </main>
        </div>
        {total > 1 ? (
          <p className="sbj-keys" aria-hidden="true">
            <kbd>j</kbd>
            <kbd>k</kbd> changer de sujet · <kbd>/</kbd> chercher
          </p>
        ) : null}
      </div>
    </div>
  );
}
