"use client";

/**
 * La fiche d'un entretien : à gauche ses exercices (consigne, règles, captures, mes réponses,
 * « S'entraîner »), ses ressources, mes notes et ce que j'en retiens ; à droite ses propriétés,
 * le résultat modifiable, la candidature rattachée et les actions. Une page, pas une modale.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { formatDateFull } from "@/lib/format";
import { companyHue, companyInitials } from "@/lib/logo";
import {
  addResourceAction,
  deleteInterviewAction,
  deleteResourceAction,
  patchInterviewAction,
} from "@/lib/interviews/actions";
import { KIND_LABELS, OUTCOMES, OUTCOME_LABELS, type InterviewRecord, type Outcome, type Resource } from "@/lib/interviews/model";
import { testDoneSummary } from "@/lib/interviews/outcome";
import { canPractice, hasCode } from "@/lib/interviews/practice";
import { roundByKey } from "@/lib/prep/catalog";
import { useAppState, useAppStore } from "@/lib/store";
import { Icon } from "@/components/ui/icons";
import { KindBadge } from "@/components/questions/badges";
import { EntretiensFrame, TRAINING } from "@/components/questions/space-nav";
import { ExerciseForm, ExerciseItem } from "./exercise-item";
import { InterviewForm } from "./interview-form";
import { CaptureStrip } from "./capture-strip";
import { OfferLink } from "@/components/ui/offer-link";
import { read } from "@/lib/read";

/** Les URL signées vivent 5 minutes : au-delà de 4, on en redemande. */
const URL_FRESH_MS = 4 * 60_000;

export function InterviewDetail({ initial, initialRound = null }: { initial: InterviewRecord; initialRound?: string | null }) {
  const router = useRouter();
  const state = useAppState();
  const store = useAppStore();
  const [rec, setRec] = useState(initial);
  const [round, setRound] = useState(initialRound);
  const linkedRound = roundByKey(round);
  const [editing, setEditing] = useState(false);
  const [addingExercise, setAddingExercise] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const signedAt = useRef(0);
  const { interview } = rec;

  const refreshUrls = useCallback(async (force = false) => {
    if (rec.captures.length === 0) return;
    if (!force && Date.now() - signedAt.current < URL_FRESH_MS) return;
    signedAt.current = Date.now();
    const res = await read("capture-urls", interview.id);
    if (res.ok) setUrls(res.value);
  }, [interview.id, rec.captures.length]);

  useEffect(() => {
    void refreshUrls(true);
  }, [refreshUrls]);

  const linked = interview.applicationId ? store.applicationById(interview.applicationId) : null;
  const linkedOpp = linked ? state.opportunities[linked.opportunityId] : null;
  const practicable = canPractice(interview.language);

  async function setOutcome(outcome: Outcome) {
    const before = interview;
    setRec((r) => ({ ...r, interview: { ...r.interview, outcome } }));
    const res = await patchInterviewAction(interview.id, { outcome });
    if (!res.ok) {
      setRec((r) => ({ ...r, interview: before }));
      toast.error(res.error);
      return;
    }
    // Un test en ligne rattaché dont le résultat est donné : « à passer » se clôt sur sa candidature.
    if (res.value.applicationId) {
      const done = store.noteTestOutcome(res.value.applicationId, res.value);
      if (done) toast.success(testDoneSummary(done));
    }
  }

  async function remove() {
    if (!confirmDelete) return setConfirmDelete(true);
    const res = await deleteInterviewAction(interview.id);
    if (!res.ok) return toast.error(res.error);
    toast.success("Entretien supprimé.");
    router.push("/entretiens");
    router.refresh();
  }

  const captureProps = {
    interviewId: interview.id,
    onUploaded: (c: InterviewRecord["captures"][number]) => {
      setRec((r) => ({ ...r, captures: [...r.captures, c] }));
      signedAt.current = 0;
    },
    onDeleted: (id: string) => setRec((r) => ({ ...r, captures: r.captures.filter((c) => c.id !== id) })),
    onStale: () => void refreshUrls(),
  };

  // Une capture vient d'arriver : l'URL de sa vignette.
  useEffect(() => {
    if (rec.captures.some((c) => !urls[c.path])) void refreshUrls();
  }, [rec.captures, urls, refreshUrls]);

  return (
    <EntretiensFrame company={interview.company}>
      <nav className="iv-crumbs" aria-label="Fil d'Ariane">
        <Link href="/entretiens">Entretiens</Link>
        <span className="slash" aria-hidden="true">/</span>
        <span aria-current="page">{interview.company}</span>
      </nav>

      {editing ? (
        <section className="panel">
          <InterviewForm
            interview={interview}
            initialRound={round}
            onCancel={() => setEditing(false)}
            onDone={(saved, nextRound) => {
              setEditing(false);
              setRound(nextRound);
              setRec((r) => ({ ...r, interview: saved }));
              router.refresh();
            }}
          />
        </section>
      ) : (
        <header className="iv-header">
          <div className="iv-title">
            <span className="tile tile-38" style={{ ["--th" as string]: companyHue(interview.company) }} aria-hidden="true">
              {companyInitials(interview.company)}
            </span>
            <h1>{interview.company}</h1>
          </div>
          <p className="iv-sub">
            <KindBadge kind={interview.kind} />
            {interview.title || interview.role ? <span>{[interview.title, interview.role].filter(Boolean).join(" · ")}</span> : null}
          </p>
          {/* Réseau › Chemins : qui, dans ton Réseau ou ton carnet, peut te parler de cette entreprise. */}
          <Link className="btn btn-ghost btn-sm iv-find" href={`/reseau/chemins?${new URLSearchParams({ entreprise: interview.company }).toString()}`}>
            Trouver un contact
          </Link>
        </header>
      )}

      <div className="iv-detail">
        <div className="iv-main">
          <section className="dcard" aria-labelledby="iv-ex-h">
            <div className="dcard-head">
              <Icon name="code" size={16} className="dcard-ico" />
              <h2 id="iv-ex-h">Exercices</h2>
              <span className="dcount">{rec.exercises.length}</span>
              <span className="iv-push" />
              {/* Les questions de l'entretien se travaillent dans l'espace Entraînement (série tirée d'elles seules). */}
              {rec.exercises.length ? (
                <Link className="btn btn-ghost btn-sm" href={`${TRAINING}/serie?entretien=${interview.id}`}>
                  <Icon name="play" size={14} /> S&apos;entraîner sur {rec.exercises.length > 1 ? `ces ${rec.exercises.length} questions` : "cette question"}
                </Link>
              ) : null}
              {!addingExercise ? (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAddingExercise(true)}>
                  <Icon name="plus" size={14} /> Ajouter un exercice
                </button>
              ) : null}
            </div>
            {rec.exercises.length === 0 && !addingExercise ? (
              <p className="dempty iv-dempty">
                Aucun exercice noté. Ajoute ceux dont tu te souviens : leur consigne, tes captures, ta réponse — puis entraîne-toi dessus.
              </p>
            ) : null}
            {rec.exercises.map((ex, i) => (
              <ExerciseItem
                key={ex.id}
                exercise={ex}
                index={i}
                open={rec.exercises.length === 1}
                answers={rec.answers.filter((a) => a.exerciseId === ex.id)}
                captures={rec.captures.filter((c) => c.exerciseId === ex.id)}
                urls={urls}
                practiceHref={`/entretiens/${interview.id}/entrainement/${ex.id}`}
                // Le code se retravaille dans S'entraîner ; une question sans code, dans la banque (« Réviser »).
                canPracticeIt={practicable && hasCode(ex)}
                onChanged={(e) => setRec((r) => ({ ...r, exercises: r.exercises.map((x) => (x.id === e.id ? e : x)) }))}
                onDeleted={(id) => setRec((r) => ({ ...r, exercises: r.exercises.filter((x) => x.id !== id), captures: r.captures.filter((c) => c.exerciseId !== id) }))}
                onAnswers={(next) => setRec((r) => ({ ...r, answers: [...r.answers.filter((a) => a.exerciseId !== ex.id), ...next] }))}
                captureProps={captureProps}
              />
            ))}
            {addingExercise ? (
              <div className={rec.exercises.length ? "iv-ex-add" : undefined}>
                <ExerciseForm
                  exercise={null}
                  interviewId={interview.id}
                  position={rec.exercises.length}
                  onCancel={() => setAddingExercise(false)}
                  onSaved={(e) => {
                    setAddingExercise(false);
                    setRec((r) => ({ ...r, exercises: [...r.exercises, e] }));
                  }}
                />
              </div>
            ) : null}
            {!practicable && rec.exercises.length > 0 ? (
              <p className="dcard-foot iv-danger-note">S&apos;entraîner lance du Python dans ton navigateur ; cet entretien est en {interview.language}.</p>
            ) : null}
          </section>

          {rec.captures.some((c) => c.exerciseId === null) ? (
            <section className="dcard" aria-label="Captures de l'entretien">
              <div className="dcard-head"><Icon name="image" size={16} className="dcard-ico" /><h2>Captures de l&apos;entretien</h2></div>
              <div className="iv-pad">
                <CaptureStrip captures={rec.captures.filter((c) => c.exerciseId === null)} urls={urls} exerciseId={null} {...captureProps} />
              </div>
            </section>
          ) : null}

          <Resources
            interviewId={interview.id}
            resources={rec.resources}
            onChange={(resources) => setRec((r) => ({ ...r, resources }))}
          />

          <TextCard
            title="Notes"
            icon="note"
            value={interview.notes}
            placeholder="Déroulé, conditions, ce qui t'a surpris"
            save={(notes) => patchInterviewAction(interview.id, { notes })}
            onSaved={(notes) => setRec((r) => ({ ...r, interview: { ...r.interview, notes } }))}
          />
          <TextCard
            title="Ce que j'en retiens"
            icon="flag"
            value={interview.takeaways}
            placeholder="Ce que tu ferais autrement la prochaine fois"
            save={(takeaways) => patchInterviewAction(interview.id, { takeaways })}
            onSaved={(takeaways) => setRec((r) => ({ ...r, interview: { ...r.interview, takeaways } }))}
          />
        </div>

        <aside className="iv-side" aria-label="Propriétés de l'entretien">
          <section className="dcard">
            <div className="iv-side-body">
              <dl className="iv-props">
                <dt>Date</dt>
                <dd>{formatDateFull(`${interview.heldOn}T12:00:00Z`)}</dd>
                <dt>Type</dt>
                <dd>{KIND_LABELS[interview.kind]}</dd>
                <dt>Plateforme</dt>
                <dd>{interview.platform ?? "—"}</dd>
                <dt>Langage</dt>
                <dd>{interview.language ?? "—"}</dd>
                <dt>Durée</dt>
                <dd>{interview.durationMinutes ? `${interview.durationMinutes} min` : "—"}</dd>
                <dt><label htmlFor="iv-outcome">Résultat</label></dt>
                <dd>
                  <select id="iv-outcome" className="field-in iv-select" value={interview.outcome} onChange={(e) => void setOutcome(e.target.value as Outcome)}>
                    {OUTCOMES.map((o) => <option key={o} value={o}>{OUTCOME_LABELS[o]}</option>)}
                  </select>
                </dd>
                {linkedRound ? (
                  <>
                    <dt>Tour</dt>
                    <dd>
                      <Link className="tlink-btn" href={`/entrainement/preparation/${linkedRound.company.key}`}>
                        {linkedRound.round.title}
                      </Link>
                    </dd>
                  </>
                ) : null}
                <dt>Candidature</dt>
                <dd>
                  {linked && linkedOpp ? (
                    <OfferLink bare id={linked.opportunityId} className="tlink-btn">
                      {linkedOpp.title}
                    </OfferLink>
                  ) : interview.applicationId ? (
                    "Rattachée"
                  ) : (
                    <button type="button" className="tlink-btn" onClick={() => setEditing(true)}>Rattacher</button>
                  )}
                </dd>
              </dl>
            </div>
            <div className="iv-side-actions">
              <button type="button" className="btn btn-ghost btn-block" onClick={() => setEditing(true)} disabled={editing}>Modifier</button>
              <button
                type="button"
                className={`btn btn-block ${confirmDelete ? "btn-ghost iv-danger" : "btn-subtle"}`}
                onClick={() => void remove()}
                onBlur={() => setConfirmDelete(false)}
              >
                {confirmDelete ? "Confirmer la suppression" : "Supprimer l'entretien"}
              </button>
              {confirmDelete ? (
                <p className="iv-danger-note">Ses exercices, captures, réponses et essais seront supprimés. Ta candidature garde son historique.</p>
              ) : null}
            </div>
          </section>
        </aside>
      </div>
    </EntretiensFrame>
  );
}

function Resources({ interviewId, resources, onChange }: { interviewId: string; resources: Resource[]; onChange: (r: Resource[]) => void }) {
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const res = await addResourceAction(interviewId, { title, url, note }, resources.length);
    if (!res.ok) return setError(res.error);
    onChange([...resources, res.value]);
    setAdding(false);
    setTitle("");
    setUrl("");
    setNote("");
    setError(null);
  }

  async function remove(r: Resource) {
    const res = await deleteResourceAction(r.id);
    if (!res.ok) return toast.error(res.error);
    onChange(resources.filter((x) => x.id !== r.id));
  }

  const host = (u: string) => {
    try {
      return new URL(u).host;
    } catch {
      return u;
    }
  };

  return (
    <section className="dcard" aria-labelledby="iv-res-h">
      <div className="dcard-head">
        <Icon name="link" size={16} className="dcard-ico" />
        <h2 id="iv-res-h">Ressources</h2>
        <span className="iv-push" />
        {!adding ? (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAdding(true)}>
            <Icon name="plus" size={14} /> Ajouter un lien
          </button>
        ) : null}
      </div>
      {resources.length === 0 && !adding ? (
        <p className="dempty iv-dempty">Aucun lien. Garde ici la documentation et les plateformes pour t&apos;entraîner.</p>
      ) : null}
      {resources.length > 0 ? (
        <div className="dlist">
          {resources.map((r) => (
            <div key={r.id} className="iv-res">
              <Icon name="link" size={15} className="ico" />
              <span className="iv-min0">
                <a href={r.url} target="_blank" rel="noopener noreferrer">{r.title}<span className="sr-only"> (nouvel onglet)</span></a>
                <small>{host(r.url)}{r.note ? ` · ${r.note}` : ""}</small>
              </span>
              <button type="button" className="btn btn-subtle btn-sm" onClick={() => void remove(r)} aria-label={`Supprimer le lien « ${r.title} »`}>
                <Icon name="trash" size={14} />
              </button>
            </div>
          ))}
        </div>
      ) : null}
      {adding ? (
        <form className="iv-inline-form" onSubmit={submit} noValidate>
          <div className="row">
            <label className="iv-field">
              <span>Titre <i>facultatif</i></span>
              <input className="field-in" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} autoFocus />
            </label>
            <label className="iv-field">
              <span>Adresse</span>
              <input className="field-in" type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" aria-invalid={error ? true : undefined} aria-describedby={error ? "iv-res-err" : undefined} />
              {error ? <span className="err" id="iv-res-err">{error}</span> : null}
            </label>
          </div>
          <label className="iv-field">
            <span>Note <i>facultatif</i></span>
            <input className="field-in" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
          </label>
          <div className="acts">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setAdding(false); setError(null); }}>Annuler</button>
            <button type="submit" className="btn btn-primary btn-sm">Ajouter le lien</button>
          </div>
        </form>
      ) : null}
    </section>
  );
}

/** Un texte libre enregistré quand on quitte le champ (s'il a changé). */
export function TextCard({
  title,
  icon,
  value,
  placeholder,
  save,
  onSaved,
}: {
  title: string;
  icon: "note" | "flag" | "check";
  value: string | null;
  placeholder: string;
  save: (v: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  onSaved: (v: string | null) => void;
}) {
  const [text, setText] = useState(value ?? "");
  const [saved, setSaved] = useState(false);
  const id = `iv-text-${icon}`;
  async function commit() {
    if (text.trim() === (value ?? "").trim()) return;
    const res = await save(text);
    if (!res.ok) return toast.error(`${title} : non enregistré. Réessaie.`);
    onSaved(text.trim() || null);
    setSaved(true);
  }
  return (
    <section className="dcard">
      <div className="dcard-head">
        <Icon name={icon} size={16} className="dcard-ico" />
        <h2><label htmlFor={id}>{title}</label></h2>
        {saved ? <span className="iv-saved iv-push" role="status">Enregistré</span> : null}
      </div>
      <div className="iv-notes">
        <textarea id={id} className="field-in" value={text} placeholder={placeholder} onChange={(e) => { setText(e.target.value); setSaved(false); }} onBlur={() => void commit()} maxLength={20000} />
      </div>
    </section>
  );
}
