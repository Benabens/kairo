"use client";

/**
 * « S'entraîner » sur un exercice, dans les conditions du test : la consigne à gauche, l'éditeur
 * Python à droite, un minuteur façon examen, MES tests (chaque fonction `test…`) et l'historique
 * de mes essais. Le code tourne dans ce navigateur (Pyodide, `use-python.ts`) ; il n'est gardé
 * que si j'enregistre un essai. Le brouillon en cours reste sur cet appareil (localStorage).
 */
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { formatDateTime } from "@/lib/format";
import { patchExerciseAction, saveAttemptAction } from "@/lib/interviews/actions";
import { saveInventedAttemptAction, saveInventedTestsAction } from "@/lib/prep/actions";
import type { RunResult } from "@/lib/interviews/harness";
import { ATTEMPT_STATUS_LABELS, type Answer, type Attempt, type Capture, type Exercise } from "@/lib/interviews/model";
import { clock, formatClock, starterCode, type ClockPhase } from "@/lib/interviews/practice";
import { Icon } from "@/components/ui/icons";
import { CodeEditor } from "./code-editor";
import { MetaItems } from "./meta-line";
import { usePython } from "./use-python";
import { read } from "@/lib/read";

const TESTS_TEMPLATE = `# Mes tests : chaque fonction dont le nom commence par test est lancée, dans l'ordre.
# Une assertion fausse fait échouer le test.
#
# def test_cas_simple():
#     assert ma_fonction(...) == ...
`;

interface Draft {
  code: string;
  tests: string;
}

const draftKey = (exerciseId: string) => `kairo-practice:${exerciseId}`;

function readDraft(exerciseId: string): Draft | null {
  try {
    const raw = window.localStorage.getItem(draftKey(exerciseId));
    const d = raw ? (JSON.parse(raw) as Partial<Draft>) : null;
    return d && typeof d.code === "string" && typeof d.tests === "string" ? { code: d.code, tests: d.tests } : null;
  } catch {
    return null;
  }
}

function writeDraft(exerciseId: string, d: Draft) {
  try {
    window.localStorage.setItem(draftKey(exerciseId), JSON.stringify(d));
  } catch {
    // Stockage refusé (navigation privée) : le brouillon vit seulement dans la page.
  }
}

function summaryOf(r: RunResult): string {
  const total = r.results.length;
  switch (r.status) {
    case "passed":
      return `Tous tes tests passent (${total})`;
    case "failed":
      return `${r.passed} test${r.passed > 1 ? "s" : ""} sur ${total} passe${r.passed > 1 ? "nt" : ""}`;
    case "no_tests":
      return "Aucun test écrit : ajoute une fonction test_… dans Mes tests.";
    case "timeout":
      return r.error ?? "Arrêté.";
    default:
      return "Ton code ne s'exécute pas";
  }
}

const PHASE_ANNOUNCE: Partial<Record<ClockPhase, string>> = { last_minutes: "Il reste cinq minutes.", over: "Temps écoulé." };

/** D'où vient l'exercice : un de mes entretiens (privé), ou un exercice inventé — du catalogue public, ou sur le modèle des miens (privé, `variantKey`). */
export type PracticeSource = { kind: "interview"; interviewId: string; exerciseId: string } | { kind: "invented"; exerciseKey: string };

export function PracticeWorkspace({
  source,
  exercise,
  language,
  defaultMinutes,
  crumbs,
  meta,
  badge = null,
  next,
  captures,
  answers,
  initialAttempts,
}: {
  source: PracticeSource;
  exercise: Exercise;
  language: string | null;
  defaultMinutes: number;
  crumbs: { label: string; href?: string }[];
  meta: string[];
  /** D'où vient un exercice inventé : « Inventé par Kairo » (catalogue), « … pour toi » (variante). */
  badge?: string | null;
  next: { href: string; title: string } | null;
  captures: Capture[];
  answers: Answer[];
  initialAttempts: Attempt[];
}) {
  const { engine, run, stop, retry } = usePython();
  const [tab, setTab] = useState<"solution" | "tests">("solution");
  const draftId = source.kind === "interview" ? source.exerciseId : `invented:${source.exerciseKey}`;
  const [code, setCode] = useState(() => initialAttempts[0]?.code ?? starterCode(exercise, language));
  const [tests, setTests] = useState(() => initialAttempts[0]?.tests ?? exercise.tests ?? TESTS_TEMPLATE);
  const [limit, setLimit] = useState(String(defaultMinutes));
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [result, setResult] = useState<RunResult | null>(null);
  const [running, setRunning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [attempts, setAttempts] = useState(initialAttempts);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [announce, setAnnounce] = useState("");
  const openedAt = useRef(Date.now());
  const savedTests = useRef(exercise.tests ?? "");
  const lastPhase = useRef<ClockPhase>("running");

  // Le brouillon de cet appareil passe avant le dernier essai (lu après l'hydratation).
  useEffect(() => {
    const d = readDraft(draftId);
    if (d) {
      setCode(d.code);
      setTests(d.tests);
    }
  }, [draftId]);

  useEffect(() => {
    const t = window.setTimeout(() => writeDraft(draftId, { code, tests }), 500);
    return () => window.clearTimeout(t);
  }, [draftId, code, tests]);

  useEffect(() => {
    if (startedAt === null) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [startedAt]);

  // URL signées de 5 minutes : redemandées à l'arrivée, puis quand une image ne se charge plus (au plus une fois par minute).
  const signedAt = useRef(0);
  const refreshUrls = useCallback(() => {
    if (captures.length === 0 || Date.now() - signedAt.current < 60_000) return;
    signedAt.current = Date.now();
    if (source.kind === "interview") void read("capture-urls", source.interviewId).then((res) => res.ok && setUrls(res.value));
  }, [captures.length, source]);
  useEffect(() => refreshUrls(), [refreshUrls]);

  const limitMinutes = Number.parseInt(limit, 10);
  const limitSeconds = Number.isInteger(limitMinutes) && limitMinutes >= 1 && limitMinutes <= 600 ? limitMinutes * 60 : null;
  const c = startedAt === null ? null : clock(startedAt, limitSeconds, now);

  useEffect(() => {
    if (!c || c.phase === lastPhase.current) return;
    lastPhase.current = c.phase;
    setAnnounce(PHASE_ANNOUNCE[c.phase] ?? "");
  }, [c]);

  const execute = useCallback(async (): Promise<RunResult | null> => {
    if (engine.status !== "ready" || running) return null;
    setRunning(true);
    const res = await run(code, tests);
    setRunning(false);
    setResult(res);
    if (tests !== savedTests.current) {
      savedTests.current = tests;
      const saving = source.kind === "interview" ? patchExerciseAction(source.exerciseId, { tests }) : saveInventedTestsAction(source.exerciseKey, tests);
      void saving.then((r) => {
        if (!r.ok) toast.error("Tes tests n'ont pas pu être gardés. Réessaie.");
      });
    }
    return res;
  }, [engine.status, running, run, code, tests, source]);

  async function saveAttempt() {
    if (saving) return;
    setSaving(true);
    const res = await execute();
    if (!res) {
      setSaving(false);
      return;
    }
    const started = startedAt ?? openedAt.current;
    const input = {
      startedAt: new Date(started).toISOString(),
      finishedAt: new Date().toISOString(),
      timeLimitSeconds: startedAt !== null ? limitSeconds : null,
      code,
      tests,
      status: res.status,
      output: res.output,
      results: res.results,
    };
    const saved = source.kind === "interview" ? await saveAttemptAction(source.exerciseId, input) : await saveInventedAttemptAction(source.exerciseKey, input);
    setSaving(false);
    if (!saved.ok) return toast.error("L'essai n'a pas pu être enregistré. Réessaie.");
    setAttempts((a) => [saved.value, ...a].slice(0, 50));
    toast.success("Essai enregistré.");
  }

  function resume(a: Attempt) {
    const before = { code, tests };
    setCode(a.code);
    setTests(a.tests ?? TESTS_TEMPLATE);
    toast("Code de l'essai repris.", { action: { label: "Annuler", onClick: () => { setCode(before.code); setTests(before.tests); } } });
  }

  return (
    <div className="pr">
      <div className="pr-bar">
        <nav className="iv-crumbs" aria-label="Fil d'Ariane">
          {crumbs.map((c, i) => (
            <span key={`${c.label}-${i}`} className="iv-crumb">
              {i > 0 ? <span className="slash" aria-hidden="true">/</span> : null}
              {c.href ? <Link href={c.href}>{c.label}</Link> : <b aria-current="page">{c.label}</b>}
            </span>
          ))}
        </nav>
        <span className="spacer" />
        <div className="pr-clock">
          {c ? (
            <>
              <span className={`time ${c.phase}`} role="timer" aria-label={c.remainingSeconds === null ? "Temps passé" : "Temps restant"}>
                <Icon name="timer" size={14} />
                {formatClock(c.remainingSeconds ?? c.elapsedSeconds)}
              </span>
              {c.phase === "over" ? <span className="over-note">Temps écoulé</span> : null}
              <button type="button" className="btn btn-subtle btn-sm" onClick={() => { setStartedAt(null); lastPhase.current = "running"; }}>Recommencer</button>
            </>
          ) : (
            <>
              <label>
                Temps
                <input className="field-in" inputMode="numeric" value={limit} onChange={(e) => setLimit(e.target.value)} aria-label="Temps en minutes (vide : sans limite)" placeholder="—" />
                min
              </label>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => { setStartedAt(Date.now()); setNow(Date.now()); }}>
                Commencer
              </button>
            </>
          )}
        </div>
        <span className={`pr-engine ${engine.status}`} role="status">
          <span className="dot" aria-hidden="true" />
          {engine.status === "ready"
            ? `Python ${engine.versions.python} · pandas ${engine.versions.pandas.split(".").slice(0, 2).join(".")} · numpy ${engine.versions.numpy.split(".").slice(0, 2).join(".")}`
            : engine.status === "loading"
              ? "Python se charge… La première fois, compte quelques secondes."
              : "Python n'a pas pu se charger."}
          {engine.status === "failed" ? <button type="button" className="tlink-btn" onClick={retry}>Réessayer</button> : null}
        </span>
        <span className="sr-only" aria-live="assertive">{announce}</span>
      </div>

      <div className="pr-split">
        <article className="pr-brief" aria-labelledby="pr-title">
          <header>
            <h1 id="pr-title">{exercise.title}</h1>
            {badge ? <span className="prep-badge">{badge}</span> : null}
            <p className="meta"><MetaItems items={meta} /></p>
          </header>
          {exercise.summary ? <p className="iv-prose">{exercise.summary}</p> : null}
          {exercise.signature ? (
            <div className="iv-block"><h3>Signature</h3><code className="iv-sig">{exercise.signature}</code></div>
          ) : null}
          {exercise.statement ? <div className="iv-block"><h3>Consigne</h3><p>{exercise.statement}</p></div> : null}
          {exercise.rules.length ? (
            <div className="iv-block"><h3>Règles</h3><ul>{exercise.rules.map((r, i) => <li key={i}>{r}</li>)}</ul></div>
          ) : null}
          {exercise.oralPrompt ? <div className="iv-block"><h3>Question orale</h3><p>{exercise.oralPrompt}</p></div> : null}
          {captures.length ? (
            <div className="iv-block">
              <h3>Captures</h3>
              <div className="iv-shots">
                {captures.map((cap, i) =>
                  urls[cap.path] ? (
                    <a key={cap.id} className="iv-shot" href={urls[cap.path]} target="_blank" rel="noopener noreferrer" aria-label={`Capture ${i + 1}${cap.caption ? ` : ${cap.caption}` : ""} (nouvel onglet)`}>
                      {/* eslint-disable-next-line @next/next/no-img-element -- URL signée courte du bucket privé. */}
                      <img src={urls[cap.path]} alt="" loading="lazy" onError={refreshUrls} />
                      {cap.caption ? <figcaption>{cap.caption}</figcaption> : null}
                    </a>
                  ) : (
                    <span key={cap.id} className="iv-shot"><span className="ph"><Icon name="image" size={18} /></span></span>
                  ),
                )}
              </div>
            </div>
          ) : null}
          {exercise.pitfalls.length || exercise.toPractice.length || answers.length ? (
            <details className="iv-block pr-spoilers">
              <summary className="btn btn-subtle btn-sm">Mes notes et ma réponse (à ouvrir après)</summary>
              {exercise.pitfalls.length ? <><h3>Pièges</h3><ul>{exercise.pitfalls.map((r, i) => <li key={i}>{r}</li>)}</ul></> : null}
              {exercise.toPractice.length ? <><h3>À retravailler</h3><ul>{exercise.toPractice.map((r, i) => <li key={i}>{r}</li>)}</ul></> : null}
              {answers.map((a) => (
                <div key={a.id} className="iv-answer">
                  <div className="iv-answer-head"><b>{a.label ?? "Réponse"}</b>{a.note ? <span className="note">· {a.note}</span> : null}</div>
                  <pre className="iv-code" tabIndex={0}>{a.code}</pre>
                </div>
              ))}
            </details>
          ) : null}
          {next ? (
            <p className="pr-next">
              <Link className="btn btn-ghost btn-sm" href={next.href}>
                Exercice suivant : {next.title} <Icon name="chevronRight" size={14} />
              </Link>
            </p>
          ) : null}
        </article>

        <section className="pr-work" aria-label="Ton code">
          <div className="pr-tabs" role="tablist" aria-label="Fichiers">
            <button type="button" role="tab" id="tab-solution" aria-controls="panel-code" aria-selected={tab === "solution"} onClick={() => setTab("solution")}>Solution</button>
            <button type="button" role="tab" id="tab-tests" aria-controls="panel-code" aria-selected={tab === "tests"} onClick={() => setTab("tests")}>Mes tests</button>
          </div>
          <div className="pr-editor-wrap" id="panel-code" role="tabpanel" aria-labelledby={tab === "solution" ? "tab-solution" : "tab-tests"}>
            {tab === "solution" ? (
              <CodeEditor id="ed-solution" label="Solution (Python)" value={code} onChange={setCode} onRun={() => void execute()} describedBy="pr-keys" />
            ) : (
              <CodeEditor id="ed-tests" label="Mes tests (Python)" value={tests} onChange={setTests} onRun={() => void execute()} describedBy="pr-keys" />
            )}
          </div>
          <div className="pr-actions">
            {running ? (
              <button type="button" className="btn btn-ghost" onClick={stop}><Icon name="square" size={13} /> Arrêter</button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={() => void execute()} disabled={engine.status !== "ready"}>
                <Icon name="play" size={13} /> Lancer les tests
              </button>
            )}
            <button type="button" className="btn btn-ghost" onClick={() => void saveAttempt()} disabled={engine.status !== "ready" || running || saving}>
              Enregistrer l&apos;essai
            </button>
            <span className="hint" id="pr-keys">Tab indente · Échap puis Tab pour sortir de l&apos;éditeur · ⌘ Entrée lance les tests</span>
          </div>

          <div aria-live="polite">
            {running ? <p className="pr-privacy" role="status">Exécution…</p> : null}
            {result && !running ? (
              <div className="panel pr-results">
                <p className={`pr-sum ${result.status}`}>
                  <Icon name={result.status === "passed" ? "check" : result.status === "no_tests" ? "note" : "x"} size={15} />
                  {summaryOf(result)}
                  {result.status === "timeout" || result.status === "error" ? null : <small>{result.durationMs} ms</small>}
                </p>
                {result.error && result.status === "error" ? <pre className="pr-error">{result.error}</pre> : null}
                {result.results.map((t) => (
                  <div key={t.name} className={`pr-test ${t.status}`}>
                    <Icon name={t.status === "passed" ? "check" : "x"} size={14} className="mark" />
                    <div>
                      <b>{t.name}</b>
                      {t.message ? <pre>{t.message}</pre> : null}
                    </div>
                  </div>
                ))}
                {result.output ? (
                  <div className="pr-out"><h3>Sortie</h3><pre>{result.output}</pre></div>
                ) : null}
              </div>
            ) : null}
          </div>
          <p className="pr-privacy">
            Ton code tourne dans ce navigateur. Ton brouillon reste sur cet appareil ; tes tests et les essais que tu enregistres
            vont dans ton compte, visibles de toi seul.
          </p>

          <section className="dcard pr-history" aria-labelledby="pr-hist-h">
            <div className="dcard-head">
              <Icon name="clock" size={16} className="dcard-ico" />
              <h2 id="pr-hist-h">Mes essais</h2>
              <span className="dcount">{attempts.length}</span>
              {attempts.length >= 50 ? <span className="dcard-hint">Les 50 derniers sont gardés</span> : null}
            </div>
            {attempts.length === 0 ? (
              <p className="dempty iv-dempty">Pas encore d&apos;essai enregistré. Lance tes tests, puis enregistre ton essai.</p>
            ) : (
              <div className="dlist">
                {attempts.map((a) => (
                  <div key={a.id} className="ag-row pr-attempt">
                    <span className={`iv-outcome ${a.status === "passed" ? "passed" : a.status === "no_tests" ? "" : "rejected"}`}>{ATTEMPT_STATUS_LABELS[a.status]}</span>
                    <span className="pr-attempt-meta">
                      <span>{formatDateTime(a.createdAt)}</span>
                      {a.passed + a.failed > 0 ? (
                        <span><span className="sep" aria-hidden="true">· </span><span className="mono">{a.passed}/{a.passed + a.failed}</span> tests</span>
                      ) : null}
                      <span>
                        <span className="sep" aria-hidden="true">· </span>
                        <span className="mono">{formatClock(a.elapsedSeconds)}</span>
                        {a.timeLimitSeconds ? <> sur <span className="mono">{formatClock(a.timeLimitSeconds)}</span></> : null}
                      </span>
                    </span>
                    <button type="button" className="btn btn-subtle btn-sm" onClick={() => resume(a)}>Reprendre ce code</button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </section>
      </div>
    </div>
  );
}
