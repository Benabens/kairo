"use client";

/**
 * « Mon CV » : chaque ligne du CV et sa Fiche, pour être prêt à parler de tout en entretien.
 * Refonte du 28/10/2026 (audit `docs/cv-ux/AUDIT.md`, choix de Ben dans le labo cv-ux) : le CV en
 * page A4 au centre (le composant de « Mon CV adapté à une offre »), la fiche d'une ligne à droite
 * seulement quand on la choisit (✕ ou Échap la ferme ; sous 1100 px elle monte du bas), une seule
 * action principale en tête, « Exporter » et « Remplacer le CV » au-dessus du document, et un repère
 * dans la marge seulement quand une ligne a quelque chose à dire (à relire, prête, en file, à voir).
 * Le CV se lit dans le navigateur, le découpage se corrige avant d'être enregistré, les
 * propositions du modèle arrivent par la file.
 */
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { useClickOutside } from "@/components/reseau/ui";
import { Icon, type IconName } from "@/components/ui/icons";
import { cvPdfLink } from "@/lib/cv/actions";
import { MAX_REQUEST, type CvRow } from "@/lib/cv/db";
import { PRO_ONLY } from "@/lib/paywall";
import { cvMarkdown } from "@/lib/cv/markdown";
import { EMPTY_SHEET, firstLine, personText, sheetView, STORY_PARTS } from "@/lib/cv/sheet";
import { linesFromText, splitCv, type DraftLine } from "@/lib/cv/split";
import { Paper, type PaperMark } from "./adapt/paper";
import { readPdf, UnreadablePdf } from "./read-pdf";
import { SheetPanel } from "./sheet-panel";
import { SplitEditor } from "./split-editor";
import { isPending, useCv } from "./use-cv";
import "@/styles/cv.css";
import "@/styles/cv-jury.css";

type Tone = "model" | "ok" | "wait" | "warn";
interface LineState {
  tone: Tone;
  /** Ce qu'en lit un lecteur d'écran, après le texte de la ligne. */
  label: string;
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
  const proposed =
    STORY_PARTS.some((p) => view.story[p]?.by === "model") ||
    [view.figures, view.questions, view.pitfalls, view.dontClaim].some((list) => list.some((x) => x.by === "model")) ||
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

interface MenuItem {
  id: string;
  label: string;
  icon: IconName;
  onSelect: () => void;
}

/** Un lien discret au-dessus du document qui ouvre une courte liste d'actions (↑ ↓, Échap). */
function DocMenu({ label, items, disabled = false }: { label: string; items: MenuItem[]; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useClickOutside(ref, close, open);
  useEffect(() => {
    if (open) menu.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, [open]);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const list = [...(menu.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const i = list.indexOf(document.activeElement as HTMLButtonElement);
      list[(i + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length]?.focus();
    } else if (e.key === "Escape") {
      // Referme le menu, pas la fiche.
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  };

  return (
    <div className="dd" ref={ref}>
      <button ref={trigger} type="button" className="btn btn-text btn-sm" aria-haspopup="menu" aria-expanded={open} disabled={disabled} onClick={() => setOpen((v) => !v)}>
        {label}
        <Icon name="chevron" size={14} />
      </button>
      {open ? (
        <div className="menu cv-menu" role="menu" aria-label={label} ref={menu} onKeyDown={onKey}>
          {items.map((it) => (
            <button
              key={it.id}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                it.onSelect();
              }}
            >
              <Icon name={it.icon} size={15} />
              {it.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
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
  const [dragging, setDragging] = useState(false);

  const live = useMemo(() => state.lines.filter((l) => !l.retiredAt), [state.lines]);
  const retired = useMemo(() => state.lines.filter((l) => l.retiredAt), [state.lines]);
  const selectedId = params.get("ligne");
  const selected = selectedId ? (state.lines.find((l) => l.id === selectedId) ?? null) : null;
  const toPropose = live.filter((l) => !l.proposal && !isPending(l) && l.kind !== "skills");
  const demo = state.mode === "demo";
  const states = useMemo(() => new Map(live.map((l) => [l.id, lineState(l, state.lines)] as const)), [live, state.lines]);
  const tones = new Set([...states.values()].flatMap((s) => (s ? [s.tone] : [])));
  const review = live.filter((l) => states.get(l.id)?.tone === "model");

  const lineMark = (id: string): PaperMark | null => {
    const st = states.get(id);
    if (!st) return null;
    return {
      node: (
        <span className="pp-mark" data-tone={st.tone} aria-hidden="true">
          {MARK_ICON[st.tone]}
        </span>
      ),
      label: st.label,
    };
  };

  const select = useCallback((id: string) => router.replace(`/cv?ligne=${id}`, { scroll: false }), [router]);
  // Sous 1100 px, la fiche monte du bas : une fois ouverte (la page a alors la place de défiler),
  // la ligne choisie remonte en haut, au-dessus d'elle.
  const shownId = selected?.id ?? null;
  useEffect(() => {
    if (!shownId || !window.matchMedia("(max-width: 1099px)").matches) return;
    document.getElementById(`pp-${shownId}`)?.scrollIntoView({ block: "start" });
  }, [shownId]);
  const closeSheet = useCallback(() => {
    router.replace("/cv", { scroll: false });
    // Le focus revient à la ligne du CV qu'on vient de quitter.
    if (selectedId) requestAnimationFrame(() => document.getElementById(`pp-${selectedId}`)?.focus());
  }, [router, selectedId]);

  // Échap ferme la fiche — sauf dans un champ, un menu ou une fenêtre, qui gardent leur Échap.
  useEffect(() => {
    if (!selected) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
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

  const exportItems: MenuItem[] = [
    // Rechargement complet (pas de navigation du client) : `?theme=light` s'applique au chargement.
    { id: "print", label: "Imprimer ou PDF", icon: "printer", onSelect: () => window.location.assign("/cv/imprimer?theme=light") },
    {
      id: "agent",
      label: "Copier pour un agent IA",
      icon: "copy",
      onSelect: () => void copy(cvMarkdown(live, new Map(state.lines.map((l) => [l.id, l.proposal])), { today: new Date().toISOString(), forAgent: true }), "mon-cv.md"),
    },
  ];
  const sourceItems: MenuItem[] = [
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
      {state.lines.length && !drafts && !pasting ? (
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
      <div className="cv-split" aria-busy="true">
        <div className="dcard sk cvj-sk-paper" />
        <div className="dcard sk cv-sk-side" />
      </div>
    );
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
  } else if (pasting) {
    body = (
      <div className="dcard cv-empty-card">
        <div className="cv-paste">
          <label className="cv-field">
            <span>Le texte de ton CV, copié depuis ton éditeur ou ton PDF</span>
            <textarea className="field-in cv-text" rows={14} value={pasted} onChange={(e) => setPasted(e.currentTarget.value)} />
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
    // Premier passage : une seule porte, le PDF déposé ici (lu dans le navigateur, jamais envoyé).
    body = (
      <div className={`cv-drop${dragging ? " is-over" : ""}`} {...dropProps}>
        <Icon name="upload" size={28} strokeWidth={1.5} />
        <h2>{state.hasPdf ? "Ton CV est déjà déposé" : "Dépose ton CV en PDF"}</h2>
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
        <div className={`cv-split${selected ? " has-sheet" : ""}`}>
          <section className="cv-doc" aria-labelledby="cv-doc-title">
            <h2 id="cv-doc-title" className="sr-only">
              Ton CV
            </h2>
            <div className="cv-docbar">
              <p className="cv-legend">
                <span>Clique une ligne pour la préparer.</span>
                {LEGEND.filter(([tone]) => tones.has(tone)).map(([tone, label]) => (
                  <span key={tone} className="cv-key">
                    <span className="cv-key-mark" data-tone={tone} aria-hidden="true">
                      {MARK_ICON[tone]}
                    </span>
                    {label}
                  </span>
                ))}
              </p>
              <div className="cv-docacts">
                <DocMenu label="Exporter" items={exportItems} />
                <DocMenu label={reading ? "Lecture…" : "Remplacer le CV"} items={sourceItems} disabled={reading} />
              </div>
            </div>
            <Paper lines={live} lineMark={lineMark} hot={null} selected={selected?.id ?? null} flash={null} showChanges={false} onSelect={select} />
            {retired.length ? (
              <section className="cv-gone" aria-labelledby="cv-gone-title">
                <h3 id="cv-gone-title">Hors du CV actuel</h3>
                <p className="cv-hint">Ces lignes ne sont plus dans ton CV, mais tu les avais préparées : leur fiche est gardée.</p>
                <ul>
                  {retired.map((l) => (
                    <li key={l.id}>
                      <button type="button" aria-pressed={selected?.id === l.id} onClick={() => select(l.id)}>
                        {firstLine(l.text)}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </section>
          <aside className="cv-side" aria-label={selected ? "Fiche de la ligne" : "Préparer ton CV"}>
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
                onClose={closeSheet}
              />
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
                          <button type="button" onClick={() => select(l.id)}>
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
        {body}
      </main>
    </div>
  );
}
