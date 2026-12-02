"use client";

/**
 * « Mon CV » : chaque ligne du CV et sa Fiche, pour être prêt à parler de tout en entretien.
 * Refonte du 02/11/2026 (brief cv-v3) : le jury en tête (le Crible sans offre, « Adapter à une
 * offre », les CV adaptés), et cliquer une ligne ouvre sa Discussion — la Fiche rangée par Kairo au
 * dessus, la discussion au clavier ou à la voix dessous — à la place des formulaires. Sans la
 * migration 198, l'ancienne fiche reste (onglets Raconter · Questions · Pièges).
 * Refonte du 28/10/2026 (audit `docs/cv-ux/AUDIT.md`, choix de Ben dans le labo cv-ux) : le CV en
 * page A4 au centre (le composant de « Mon CV adapté à une offre »), la fiche d'une ligne à droite
 * seulement quand on la choisit (✕ ou Échap la ferme ; sous 1100 px elle monte du bas), une seule
 * action principale en tête, « Exporter » et « Remplacer le CV » au-dessus du document, et un repère
 * dans la marge seulement quand une ligne a quelque chose à dire (à relire, prête, en file, à voir).
 * Le CV se lit dans le navigateur, le découpage se corrige avant d'être enregistré, les
 * propositions du modèle arrivent par la file.
 */
import { useSearchParams } from "next/navigation";
import type { ChatState } from "@/lib/cv/chat-db";
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { MoreMenu, type MoreItem } from "@/components/modal/more-menu";
import { Icon } from "@/components/ui/icons";
import { cvPdfLink, type CvLoad } from "@/lib/cv/actions";
import { MAX_REQUEST, type CvRow } from "@/lib/cv/db";
import { PRO_ONLY } from "@/lib/paywall";
import { cvMarkdown } from "@/lib/cv/markdown";
import { EMPTY_SHEET, firstLine, personText, sheetView, STORY_PARTS } from "@/lib/cv/sheet";
import { linesFromText, splitCv, type DraftLine } from "@/lib/cv/split";
import { Paper, paperLineId, type PaperMark } from "./adapt/paper";
import { JuryBlock, type JuryPreload } from "./jury-block";
import { LinePanel } from "./line-chat";
import { readPdf, UnreadablePdf } from "./read-pdf";
import { SheetPanel } from "./sheet-panel";
import { KIND_LABEL, SplitEditor } from "./split-editor";
import { isPending, useCv } from "./use-cv";
import "@/styles/cv.css";
import "@/styles/cv-jury.css";

type Tone = "model" | "ok" | "wait" | "warn";
interface LineState {
  tone: Tone;
  /** Ce qu'en lit un lecteur d'écran, après le texte de la ligne. */
  label: string;
}

/**
 * Le repère d'une ligne quand la Discussion est ouverte (198) : un tour en file, un tour qui n'a pas
 * abouti, ou une Fiche qui a du contenu. Rien sinon.
 */
function chatState(line: CvRow, chat: ChatState | undefined): LineState | null {
  if (chat?.status === "queued") return { tone: "wait", label: "Kairo prépare sa question" };
  if (chat?.status === "quota") return { tone: "warn", label: "quota de discussion atteint" };
  if (chat?.status === "error" || chat?.status === "cap" || chat?.status === "closed") return { tone: "warn", label: "discussion en pause" };
  const s = line.sheet;
  const mine = personText(s) || s.links.length || s.questions.length || s.pitfalls.length || s.dontClaim.length || s.items.length;
  if (mine || (chat?.fiche.length ?? 0) > 0) return { tone: "ok", label: "fiche commencée" };
  return null;
}

/** Le repère d'une ligne, ou rien : une ligne sans fiche ni proposition n'a rien à dire. */
function lineState(line: CvRow, lines: CvRow[]): LineState | null {
  if (isPending(line)) return { tone: "wait", label: "proposition en file" };
  if (line.proposalError === "quota") return { tone: "warn", label: "quota de propositions atteint" };
  if (line.proposalError === "paywall") return { tone: "warn", label: PRO_ONLY };
  if (line.proposalError) return { tone: "warn", label: line.proposalError === "error" ? "proposition échouée" : "propositions en pause" };
  const s = line.sheet;
  const mine = personText(s) || s.links.length || s.questions.length || s.pitfalls.length || s.dontClaim.length || s.diagram;
  const view = sheetView(line, line.proposal, lines);
  // À relire : ce qui attend une décision (proposition du modèle, lien lu dans le CV) — comme le point des onglets de la fiche.
  const proposed =
    STORY_PARTS.some((p) => view.story[p]?.by === "model") ||
    [view.figures, view.questions, view.pitfalls, view.dontClaim].some((list) => list.some((x) => x.by === "model")) ||
    view.links.some((x) => x.by !== "you") ||
    view.diagram?.by === "model";
  if (proposed) return { tone: "model", label: "proposition à relire" };
  if (mine) return { tone: "ok", label: "prête" };
  return null;
}

const MARK_ICON: Record<Tone, ReactNode> = {
  model: null, // un point, dessiné en CSS
  ok: <Icon name="check" size={11} strokeWidth={2.4} />,
  wait: <Icon name="clock" size={11} strokeWidth={2.2} />,
  warn: <Icon name="flag" size={11} strokeWidth={2.2} />,
};
const LEGEND: [Tone, string][] = [
  ["model", "à relire"],
  ["ok", "prête"],
  ["wait", "en file"],
  ["warn", "à voir"],
];
const CHAT_LEGEND: [Tone, string][] = [
  ["ok", "fiche commencée"],
  ["wait", "Kairo prépare sa question"],
  ["warn", "à voir"],
];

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

/** Les lectures de l'écran, lancées par la page serveur (`app/(shell)/cv/page.tsx`). */
export type CvPreload = { cv: Promise<CvLoad> } & JuryPreload;

export function CvPage({ preload }: { preload?: CvPreload }) {
  const cv = useCv(preload?.cv);
  const { state } = cv;
  const params = useSearchParams();
  const [lineId, setLineId] = useState<string | null>(() => params.get("ligne"));
  const [drafts, setDrafts] = useState<DraftLine[] | null>(null);
  const [reading, setReading] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState("");
  const [saving, setSaving] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const pasteRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (pasting) pasteRef.current?.focus();
  }, [pasting]);

  const live = useMemo(() => state.lines.filter((l) => !l.retiredAt), [state.lines]);
  const retired = useMemo(() => state.lines.filter((l) => l.retiredAt), [state.lines]);
  const selected = lineId ? (state.lines.find((l) => l.id === lineId) ?? null) : null;
  const toPropose = live.filter((l) => !l.proposal && !isPending(l) && l.kind !== "skills");
  const demo = state.mode === "demo";
  const chatOpen = state.chatOpen;
  const states = useMemo(
    () => new Map(live.map((l) => [l.id, chatOpen ? chatState(l, state.chats[l.id]) : lineState(l, state.lines)] as const)),
    [live, state.lines, state.chats, chatOpen],
  );
  const tones = new Set([...states.values()].flatMap((s) => (s ? [s.tone] : [])));
  const review = live.filter((l) => states.get(l.id)?.tone === "model");

  const kinds = useMemo(() => new Map(live.map((l) => [l.id, KIND_LABEL[l.kind]] as const)), [live]);
  // Un lecteur d'écran entend le type de la ligne et son état ; la marge ne dessine que l'état.
  const lineMark = (id: string): PaperMark => {
    const st = states.get(id);
    return { tone: st?.tone ?? null, icon: st ? MARK_ICON[st.tone] : null, label: [kinds.get(id), st?.label].filter(Boolean).join(", ") };
  };

  /** La ligne ouverte. L'adresse suit par l'historique natif : une navigation de Next relancerait le rendu
   *  serveur du shell et rendrait le focus au conteneur de la page (la personne au clavier perdrait sa ligne). */
  const showLine = useCallback((id: string | null) => {
    setLineId(id);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("ligne", id);
    else url.searchParams.delete("ligne");
    window.history.replaceState(window.history.state, "", url);
  }, []);
  const select = showLine;
  // Sous 1100 px, la fiche monte du bas : une fois ouverte (la page a alors la place de défiler),
  // la ligne choisie remonte en haut, au-dessus d'elle.
  const shownId = selected?.id ?? null;
  useEffect(() => {
    if (!shownId || !window.matchMedia("(max-width: 1099px)").matches) return;
    document.getElementById(paperLineId(shownId))?.scrollIntoView({ block: "start" });
  }, [shownId]);
  /** Le focus va à une ligne : dans la page A4, ou parmi les lignes hors du CV actuel. */
  const focusLine = (id: string) => requestAnimationFrame(() => (document.getElementById(paperLineId(id)) ?? document.getElementById(`cv-oldline-${id}`))?.focus());
  const closeSheet = useCallback(() => {
    showLine(null);
    // Le focus revient à la ligne qu'on vient de quitter.
    if (lineId) focusLine(lineId);
  }, [showLine, lineId]);

  // Échap ferme la fiche — sauf dans un champ, un menu ou une fenêtre, qui gardent leur Échap.
  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable], [role=menu], [role=dialog]")) return;
      closeSheet();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [selected, closeSheet]);

  const fileRef = useRef<HTMLInputElement>(null);
  const chooseFile = () => fileRef.current?.click();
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

  const readMine = async () => {
    setReadError(null);
    setReading(true);
    try {
      const link = await cvPdfLink();
      if (!link.ok) throw new UnreadablePdf(link.error);
      const res = await fetch(link.url);
      if (!res.ok) throw new UnreadablePdf("Ton CV n'a pas pu être ouvert. Dépose-le à nouveau dans Réglages › Profil candidat.");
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

  // Une ligne demandée par l'adresse qui n'existe pas (ou plus) : la page s'ouvre sans fiche.
  useEffect(() => {
    if (!state.ready || !lineId || selected) return;
    showLine(null);
  }, [state.ready, lineId, selected, showLine]);

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    void readFile(e.dataTransfer.files?.[0]);
  };
  const dropProps = {
    onDragOver: (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setDragging(true);
    },
    onDragLeave: (e: DragEvent<HTMLDivElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
    },
    onDrop,
  };

  const exportItems: MoreItem[] = [
    // Lien plein (pas de navigation du client) : `?theme=light` s'applique au chargement.
    { id: "print", label: "Imprimer ou PDF", icon: "printer", href: "/cv/imprimer?theme=light" },
    {
      id: "agent",
      label: "Copier pour un agent IA",
      icon: "copy",
      onSelect: () => void copy(cvMarkdown(live, new Map(state.lines.map((l) => [l.id, l.proposal])), { today: new Date().toISOString(), forAgent: true }), "mon-cv.md"),
    },
  ];
  const sourceItems: MoreItem[] = [
    ...(state.hasPdf ? [{ id: "reread", label: "Relire mon CV déposé", icon: "eye" as const, onSelect: () => void readMine() }] : []),
    { id: "file", label: "Lire un PDF de cet appareil", icon: "upload", onSelect: chooseFile },
    { id: "paste", label: "Coller le texte", icon: "pen", onSelect: () => setPasting(true) },
  ];

  const header = (
    <header className="cv-head">
      <div>
        <h1>Mon CV</h1>
        <p className="dash-sub">Chaque ligne de ton CV, prête à être racontée en entretien.</p>
      </div>
      {state.lines.length && !drafts && !pasting && !chatOpen ? (
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => cv.request(toPropose.slice(0, MAX_REQUEST).map((l) => l.id))}
          disabled={demo || toPropose.length === 0}
          title={demo ? "La démonstration ne demande pas de proposition à l'IA." : undefined}
        >
          <Icon name="zap" size={14} />
          Proposer les fiches{toPropose.length ? ` (${Math.min(MAX_REQUEST, toPropose.length)})` : ""}
        </button>
      ) : null}
    </header>
  );

  let body: ReactNode;
  if (!state.ready) {
    body = (
      <div className="cv-layout" aria-busy="true">
        <div className="dcard sk cvj-sk-paper" />
        <div className="dcard sk cv-sk-side" />
      </div>
    );
  } else if (state.error) {
    body = <p className="dempty" role="alert">{state.error}</p>;
  } else if (state.mode === "closed") {
    body = (
      <div className="dcard cv-empty-card">
        <p className="dempty">« Mon CV » arrive bientôt sur ton compte. Ton CV déposé t&apos;attend dans Réglages › Profil candidat.</p>
      </div>
    );
  } else if (drafts) {
    body = <SplitEditor initial={drafts} keepsSheets={state.lines.length > 0} saving={saving} onSave={saveDrafts} onCancel={() => setDrafts(null)} />;
  } else if (pasting) {
    body = (
      <div className="dcard cv-empty-card">
        <div className="cv-paste">
          <label className="cv-field">
            <span>Le texte de ton CV, copié depuis ton éditeur ou ton PDF</span>
            <textarea ref={pasteRef} className="field-in cv-text" rows={14} value={pasted} onChange={(e) => setPasted(e.currentTarget.value)} />
          </label>
          <div className="cv-edit-foot">
            <button type="button" className="btn btn-ghost" onClick={() => setPasting(false)}>
              Annuler
            </button>
            <button type="button" className="btn btn-primary" onClick={fromText} disabled={!pasted.trim()}>
              Découper ce texte
            </button>
          </div>
        </div>
        {readError ? <p className="cv-status is-warn" role="alert">{readError}</p> : null}
      </div>
    );
  } else if (state.lines.length === 0) {
    // Premier passage : une seule porte, le PDF déposé ici (lu dans le navigateur, jamais envoyé ni
    // gardé : le document du compte reste celui de Réglages › Profil candidat).
    body = (
      <div className={`cv-drop${dragging ? " is-over" : ""}`} {...dropProps}>
        <Icon name="upload" size={28} strokeWidth={1.5} />
        <h2>{state.hasPdf ? "Ton CV déposé dans Réglages t'attend" : "Dépose ton CV en PDF"}</h2>
        <p>Kairo le lit dans ton navigateur et le découpe ligne par ligne ; tu corriges le découpage avant de l&apos;enregistrer.</p>
        <div className="cv-drop-acts">
          {state.hasPdf ? (
            <>
              <button type="button" className="btn btn-primary" onClick={readMine} disabled={reading}>
                {reading ? "Lecture…" : "Lire mon CV"}
              </button>
              <button type="button" className="btn btn-ghost" onClick={chooseFile} disabled={reading}>
                Choisir un autre PDF
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-primary" onClick={chooseFile} disabled={reading}>
              {reading ? "Lecture…" : "Choisir un PDF"}
            </button>
          )}
          <button type="button" className="btn btn-text" onClick={() => setPasting(true)}>
            ou colle son texte
          </button>
        </div>
        {readError ? <p className="cv-status is-warn" role="alert">{readError}</p> : null}
      </div>
    );
  } else {
    body = (
      <>
        {readError ? <p className="cv-status is-warn" role="alert">{readError}</p> : null}
        <div className={`cv-layout${selected ? " has-sheet" : ""}`}>
          <section className="cv-doc" aria-labelledby="cv-doc-title">
            <h2 id="cv-doc-title" className="sr-only">
              Ton CV
            </h2>
            <div className="cv-docbar">
              <p className="cv-legend">
                <span>{chatOpen ? "Clique une ligne pour en parler avec Kairo." : "Clique une ligne pour la préparer."}</span>
                {(chatOpen ? CHAT_LEGEND : LEGEND).filter(([tone]) => tones.has(tone)).map(([tone, label]) => (
                  <span key={tone} className="cv-key">
                    <span className="cv-key-mark" data-tone={tone} aria-hidden="true">
                      {MARK_ICON[tone]}
                    </span>
                    {label}
                  </span>
                ))}
              </p>
              <div className="cv-docacts">
                <MoreMenu label="Exporter" items={exportItems} triggerClassName="btn btn-text btn-sm" />
                <MoreMenu label={reading ? "Lecture…" : "Remplacer le CV"} items={sourceItems} triggerClassName="btn btn-text btn-sm" disabled={reading} />
              </div>
            </div>
            <Paper lines={live} lineMark={lineMark} selected={selected?.id ?? null} onSelect={select} />
            {retired.length ? (
              <section className="cv-oldlines" aria-labelledby="cv-oldlines-title">
                <h3 id="cv-oldlines-title">Hors du CV actuel</h3>
                <p className="cv-hint">Ces lignes ne sont plus dans ton CV, mais tu les avais préparées : leur fiche est gardée.</p>
                <ul>
                  {retired.map((l) => (
                    <li key={l.id}>
                      <button type="button" id={`cv-oldline-${l.id}`} aria-pressed={selected?.id === l.id} onClick={() => select(l.id)}>
                        {firstLine(l.text)}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </section>
          <aside className="cv-side" aria-label={selected ? "Fiche de la ligne" : "Préparer ton CV"}>
            {selected && chatOpen ? (
              <LinePanel
                line={selected}
                lines={state.lines}
                chat={state.chats[selected.id] ?? null}
                demo={demo}
                onChat={cv.setChat}
                onSaveSheet={(sheet) => void cv.saveSheet(selected.id, sheet)}
                onUpdateText={(text) => void cv.updateText(selected.id, text)}
                onDelete={() => {
                  void cv.removeLine(selected.id);
                  showLine(null);
                  requestAnimationFrame(() => document.querySelector<HTMLElement>(".pp [data-pline][tabindex='0']")?.focus());
                }}
                onClose={closeSheet}
              />
            ) : selected ? (
              <SheetPanel
                line={selected}
                lines={state.lines}
                demo={demo}
                onSave={(sheet) => void cv.saveSheet(selected.id, sheet)}
                onRequest={() => void cv.request([selected.id])}
                onUpdateText={(text) => void cv.updateText(selected.id, text)}
                onDelete={() => {
                  void cv.removeLine(selected.id);
                  showLine(null);
                  requestAnimationFrame(() => document.querySelector<HTMLElement>(".pp [data-pline][tabindex='0']")?.focus());
                }}
                onClose={closeSheet}
              />
            ) : chatOpen ? (
              <div className="dcard cv-intro">
                <h2>Parle de tes lignes à Kairo</h2>
                <p>Clique une ligne de ton CV : Kairo te pose les questions d&apos;un recruteur, à l&apos;écrit ou à la voix, et range tes réponses dans sa fiche — contexte, ce que tu as fait, résultats, stack, questions probables, pièges.</p>
                <p className="cv-hint">Depuis Claude, le connecteur Kairo peut aussi y ajouter le résumé d&apos;un dépôt, d&apos;un document ou d&apos;une conversation.</p>
              </div>
            ) : (
              <div className="dcard cv-intro">
                <h2>Prépare ce que tu en diras</h2>
                <p>Clique une ligne de ton CV : tu y notes l&apos;histoire, les chiffres et les questions qu&apos;un recruteur te posera dessus.</p>
                {review.length ? (
                  <>
                    <h3>À relire</h3>
                    <ul className="cv-todo">
                      {review.map((l) => (
                        <li key={l.id}>
                          <button
                            type="button"
                            onClick={() => {
                              select(l.id);
                              // La carte laisse place à la fiche : le focus passe à la ligne, dans la page.
                              focusLine(l.id);
                            }}
                          >
                            <span className="cv-key-mark" data-tone="model" aria-hidden="true" />
                            <span className="cv-todo-text">{firstLine(l.text)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : null}
              </div>
            )}
          </aside>
        </div>
      </>
    );
  }

  return (
    <div className="scroll">
      <main className="dash cv">
        <input ref={fileRef} type="file" accept="application/pdf" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => void readFile(e.currentTarget.files?.[0])} />
        {header}
        {demo && state.ready ? <p className="cv-demo">Démonstration : un CV fictif, rien n&apos;est enregistré.</p> : null}
        {state.ready && !state.error && state.mode !== "closed" && !drafts && !pasting ? <JuryBlock hasCv={live.length > 0} demo={demo} preload={preload} /> : null}
        {body}
      </main>
    </div>
  );
}
