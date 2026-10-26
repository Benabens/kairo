"use client";

/**
 * « Mon CV » : chaque ligne du CV et sa Fiche, pour être prêt à parler de tout en entretien.
 * À gauche les lignes, dans l'ordre du CV ; à droite la Fiche de la ligne choisie (dessous sur
 * un écran étroit). Le CV se lit dans le navigateur, le découpage se corrige avant d'être
 * enregistré, les propositions du modèle arrivent par la file.
 */
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Icon } from "@/components/ui/icons";
import { cvPdfLink } from "@/lib/cv/actions";
import { MAX_REQUEST, type CvRow } from "@/lib/cv/db";
import { PRO_ONLY } from "@/lib/paywall";
import { cvMarkdown } from "@/lib/cv/markdown";
import { EMPTY_SHEET, firstLine, personText, sheetView, STORY_PARTS } from "@/lib/cv/sheet";
import { linesFromText, splitCv, type DraftLine } from "@/lib/cv/split";
import { readPdf, UnreadablePdf } from "./read-pdf";
import { SheetPanel } from "./sheet-panel";
import { KIND_LABEL, SplitEditor } from "./split-editor";
import { isPending, useCv } from "./use-cv";
import "@/styles/cv.css";

type LineState = { label: string; tone: "idle" | "ok" | "model" | "wait" | "warn" };

function lineState(line: CvRow, lines: CvRow[]): LineState {
  if (isPending(line)) return { label: "En file", tone: "wait" };
  if (line.proposalError === "quota") return { label: "Quota atteint", tone: "warn" };
  if (line.proposalError === "paywall") return { label: PRO_ONLY, tone: "warn" };
  if (line.proposalError) return { label: line.proposalError === "error" ? "Échec" : "En pause", tone: "warn" };
  const s = line.sheet;
  const mine = personText(s) || s.links.length || s.questions.length || s.pitfalls.length || s.dontClaim.length || s.diagram;
  const view = sheetView(line, line.proposal, lines);
  const proposed =
    STORY_PARTS.some((p) => view.story[p]?.by === "model") ||
    [view.figures, view.questions, view.pitfalls, view.dontClaim].some((list) => list.some((x) => x.by === "model")) ||
    view.diagram?.by === "model";
  if (proposed) return { label: "Proposition à relire", tone: "model" };
  if (mine) return { label: "Préparée", tone: "ok" };
  return { label: "Rien encore", tone: "idle" };
}

async function copy(text: string, file: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast.success("Copié : colle-le dans ton agent IA.");
  } catch {
    const url = URL.createObjectURL(new Blob([text], { type: "text/markdown;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: file });
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Le presse-papiers est fermé : le fichier Markdown est téléchargé.");
  }
}

export function CvPage() {
  const cv = useCv();
  const { state } = cv;
  const router = useRouter();
  const params = useSearchParams();
  const [drafts, setDrafts] = useState<DraftLine[] | null>(null);
  const [reading, setReading] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState("");
  const [saving, setSaving] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);

  const live = useMemo(() => state.lines.filter((l) => !l.retiredAt), [state.lines]);
  const retired = useMemo(() => state.lines.filter((l) => l.retiredAt), [state.lines]);
  const selectedId = params.get("ligne") ?? live[0]?.id ?? null;
  const selected = state.lines.find((l) => l.id === selectedId) ?? live[0] ?? null;
  const toPropose = live.filter((l) => !l.proposal && !isPending(l) && l.kind !== "skills");
  const demo = state.mode === "demo";

  const select = (id: string) => {
    router.replace(`/cv?ligne=${id}`, { scroll: false });
    if (window.matchMedia("(max-width: 1099px)").matches) requestAnimationFrame(() => sheetRef.current?.scrollIntoView({ block: "start" }));
  };

  const fileRef = useRef<HTMLInputElement>(null);
  const readFile = async (file: File | undefined) => {
    if (!file) return;
    setReadError(null);
    setReading(true);
    try {
      if (file.type !== "application/pdf" || file.size > 5 * 1024 * 1024) throw new UnreadablePdf("Il faut un fichier PDF de 5 Mo au plus.");
      setDrafts(splitCv(await readPdf(await file.arrayBuffer())));
    } catch (err) {
      setReadError(err instanceof UnreadablePdf ? err.message : "Ce PDF n'a pas pu être lu. Colle son texte à la place.");
    } finally {
      setReading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };
  const pickFile = (
    <>
      <input ref={fileRef} type="file" accept="application/pdf" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => void readFile(e.currentTarget.files?.[0])} />
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => fileRef.current?.click()} disabled={reading}>
        Lire un PDF de cet appareil
      </button>
    </>
  );

  const readMine = async () => {
    setReadError(null);
    setReading(true);
    try {
      const link = await cvPdfLink();
      if (!link.ok) throw new UnreadablePdf(link.error);
      const res = await fetch(link.url);
      if (!res.ok) throw new UnreadablePdf("Ton CV n'a pas pu être ouvert. Dépose-le à nouveau dans Réglages › Copilote.");
      setDrafts(splitCv(await readPdf(await res.arrayBuffer())));
    } catch (err) {
      setReadError(err instanceof UnreadablePdf ? err.message : "Ton CV n'a pas pu être lu. Colle son texte à la place.");
    } finally {
      setReading(false);
    }
  };

  const fromText = () => {
    const lines = splitCv(linesFromText(pasted));
    if (lines.every((l) => l.kind === "header")) {
      setReadError("Aucune rubrique reconnue (Formation, Expérience, Projets…) : vérifie le texte collé.");
      return;
    }
    setReadError(null);
    setPasting(false);
    setDrafts(lines);
  };

  const saveDrafts = async (lines: DraftLine[]) => {
    if (demo) {
      // Démonstration : le découpage reste à l'écran le temps de la page.
      const rows: CvRow[] = lines
        .filter((l) => l.kind !== "header")
        .map((l, i) => ({ id: l.key, position: i, kind: l.kind as CvRow["kind"], section: l.section, parentId: l.parentKey, text: l.text, retiredAt: null, sheet: EMPTY_SHEET, proposal: null, proposalAt: null, requestedAt: null, proposalError: null, proposalRetryAt: null }));
      cv.setDemoLines(rows);
      setDrafts(null);
      return;
    }
    setSaving(true);
    const ok = await cv.saveSplit(lines);
    setSaving(false);
    if (ok) setDrafts(null);
  };

  useEffect(() => {
    if (!state.ready || !params.get("ligne") || selected) return;
    router.replace("/cv", { scroll: false });
  }, [state.ready, params, selected, router]);

  const header = (
    <header className="cv-head">
      <div>
        <h1>Mon CV</h1>
        <p className="dash-sub">Chaque ligne de ton CV, prête à être racontée en entretien.</p>
      </div>
      {state.lines.length && !drafts && !pasting ? (
        <div className="cv-toolbar">
          {state.hasPdf ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={readMine} disabled={reading}>
              <Icon name="eye" size={14} />
              {reading ? "Lecture…" : "Relire mon CV"}
            </button>
          ) : null}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPasting(true)}>
            <Icon name="pen" size={14} />
            Coller le texte
          </button>
          {pickFile}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => cv.request(toPropose.slice(0, MAX_REQUEST).map((l) => l.id))} disabled={demo || toPropose.length === 0} title={demo ? "La démonstration ne demande pas de proposition à l'IA." : undefined}>
            <Icon name="zap" size={14} />
            Proposer les fiches{toPropose.length ? ` (${Math.min(MAX_REQUEST, toPropose.length)})` : ""}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => copy(cvMarkdown(state.lines.filter((l) => !l.retiredAt), new Map(state.lines.map((l) => [l.id, l.proposal])), { today: new Date().toISOString(), forAgent: true }), "mon-cv.md")}
          >
            <Icon name="copy" size={14} />
            Copier pour un agent IA
          </button>
          {/* Lien plein (pas de navigation du client) : `?theme=light` s'applique au chargement. */}
          <a className="btn btn-ghost btn-sm" href="/cv/imprimer?theme=light">
            <Icon name="printer" size={14} />
            Imprimer ou PDF
          </a>
        </div>
      ) : null}
    </header>
  );

  let body: React.ReactNode;
  if (!state.ready) {
    body = <div className="cv-board" aria-busy="true"><div className="dcard sk cv-sk" /><div className="dcard sk cv-sk" /></div>;
  } else if (state.error) {
    body = <p className="dempty" role="alert">{state.error}</p>;
  } else if (state.mode === "closed") {
    body = (
      <div className="dcard cv-empty-card">
        <p className="dempty">« Mon CV » arrive bientôt sur ton compte. Ton CV déposé t&apos;attend dans Réglages › Copilote.</p>
      </div>
    );
  } else if (drafts) {
    body = <SplitEditor initial={drafts} keepsSheets={state.lines.length > 0} saving={saving} onSave={saveDrafts} onCancel={() => setDrafts(null)} />;
  } else if (state.lines.length === 0 || pasting) {
    body = (
      <div className="dcard cv-empty-card">
        {pasting ? (
          <div className="cv-paste">
            <label className="cv-field">
              <span>Le texte de ton CV, copié depuis ton éditeur ou ton PDF</span>
              <textarea className="field-in cv-text" rows={14} value={pasted} onChange={(e) => setPasted(e.currentTarget.value)} />
            </label>
            <div className="cv-edit-foot">
              <button type="button" className="btn btn-ghost" onClick={() => setPasting(false)}>Annuler</button>
              <button type="button" className="btn btn-primary" onClick={fromText} disabled={!pasted.trim()}>Découper ce texte</button>
            </div>
          </div>
        ) : state.hasPdf ? (
          <>
            <p className="dempty">Ton CV est déposé. Kairo le lit dans ton navigateur et te propose un découpage que tu corriges avant de l&apos;enregistrer.</p>
            <div className="cv-empty-acts">
              <button type="button" className="btn btn-primary" onClick={readMine} disabled={reading}>{reading ? "Lecture…" : "Lire mon CV"}</button>
              <button type="button" className="btn btn-ghost" onClick={() => setPasting(true)}>Coller le texte de mon CV</button>
              {pickFile}
            </div>
          </>
        ) : (
          <>
            <p className="dempty">Ton CV n&apos;est pas encore dans Kairo. Dépose-le en PDF dans Réglages › Copilote : Kairo le découpe ligne par ligne, et tu prépares chaque ligne pour l&apos;entretien.</p>
            <div className="cv-empty-acts">
              <Link className="btn btn-primary" href="/reglages#documents">Déposer mon CV</Link>
              <button type="button" className="btn btn-ghost" onClick={() => setPasting(true)}>Coller le texte de mon CV</button>
              {pickFile}
            </div>
          </>
        )}
        {readError ? <p className="cv-status is-warn" role="alert">{readError}</p> : null}
      </div>
    );
  } else {
    let section: string | null = null;
    body = (
      <>
        {readError ? <p className="cv-status is-warn" role="alert">{readError}</p> : null}
        <div className="cv-board">
          <nav className="dcard cv-lines" aria-label="Les lignes de ton CV">
            <ol>
              {live.map((l) => {
                const title = (l.section ?? "") !== section ? l.section : null;
                section = l.section ?? "";
                const st = lineState(l, state.lines);
                return (
                  <li key={l.id}>
                    {title ? <p className="cv-lines-section">{title}</p> : null}
                    <button type="button" className={`cv-line${l.kind === "bullet" ? " is-bullet" : ""}`} aria-current={selected?.id === l.id ? "true" : undefined} onClick={() => select(l.id)}>
                      <span className="sr-only">{KIND_LABEL[l.kind]} : </span>
                      <span className="cv-line-text">{firstLine(l.text)}</span>
                      <span className={`cv-line-state is-${st.tone}`}>{st.label}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
            {retired.length ? (
              <div className="cv-retired">
                <p className="cv-lines-section">Hors du CV actuel</p>
                <p className="cv-hint">Ces lignes ne sont plus dans ton CV, mais tu les avais préparées : leur fiche est gardée.</p>
                <ol>
                  {retired.map((l) => (
                    <li key={l.id}>
                      <button type="button" className="cv-line" aria-current={selected?.id === l.id ? "true" : undefined} onClick={() => select(l.id)}>
                        <span className="sr-only">{KIND_LABEL[l.kind]} : </span>
                        <span className="cv-line-text">{firstLine(l.text)}</span>
                      </button>
                    </li>
                  ))}
                </ol>
              </div>
            ) : null}
          </nav>
          <div ref={sheetRef} className="cv-sheet-wrap">
            {selected ? (
              <SheetPanel
                line={selected}
                lines={state.lines}
                demo={demo}
                onSave={(sheet) => void cv.saveSheet(selected.id, sheet)}
                onRequest={() => void cv.request([selected.id])}
                onUpdateText={(text) => void cv.updateText(selected.id, text)}
                onDelete={() => {
                  void cv.removeLine(selected.id);
                  router.replace("/cv", { scroll: false });
                }}
              />
            ) : null}
          </div>
        </div>
      </>
    );
  }

  return (
    <div className="scroll">
      <main className="dash cv">
        {header}
        {demo && state.ready ? <p className="cv-demo">Démonstration : un CV fictif, rien n&apos;est enregistré.</p> : null}
        {body}
      </main>
    </div>
  );
}
