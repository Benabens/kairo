"use client";

/**
 * « Mon CV » adapté à une offre (refonte du 26/10) : à gauche le CV, page A4 telle que le PDF la
 * montrera ; à droite le panneau du Jury (Filtre ATS, Recruteur, Manager technique). Les deux se
 * répondent : survoler ou ouvrir une Objection surligne sa ligne et la fait venir à l'écran ;
 * choisir une ligne du CV montre ce que le jury en dit et permet de la corriger à la main.
 *
 * Rien n'est appliqué sans décision ; une décision se voit tout de suite dans l'aperçu ; « Annuler »
 * remonte les décisions une à une (⌘Z). En tête, le verdict de chaque Juge (jamais un score) filtre
 * le panneau. Ce qu'il faut confirmer et ce qui n'a pas de correction possible vont dans des bacs
 * à part. Fin de parcours : N décidées sur M, puis le PDF que le copilote joindra à CETTE
 * candidature. Sous 1100 px, un panneau à la fois (onglets Jury / CV). Textes : docs/cv-jury/COPY.md.
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { toast } from "sonner";
import { Icon } from "@/components/ui/icons";
import { cvPdfLink } from "@/lib/cv/actions";
import {
  adaptedVersion,
  conflictsOf,
  contactsOf,
  decide,
  digestOf,
  effectiveCorrections,
  JUDGES,
  MAX_REQUESTS,
  objectionsByLine,
  progressOf,
  settle,
  SEVERITIES,
  trayOf,
  verdictsOf,
  type Adaptation,
  type AdaptedLine,
  type Decision,
  type Decisions,
  type Header,
  type Judge,
  type ManualCorrection,
  type Objection,
  type Tray,
} from "@/lib/cv/adapt";
import { composePdfAction, deleteAdaptationAction, loadAdaptation, pdfLinkAction, requestMoreAction, saveChoicesAction, saveHeaderAction, startJuryAction, type AdaptLoad } from "@/lib/cv/adapt-actions";
import { splitCv } from "@/lib/cv/split";
import { ConflictCard, JUDGE_LABEL, JUDGE_ROLE, ObjectionCard, quote } from "./adapt/card";
import { AskBox, HeaderInspector, LineInspector, PdfBar, VerdictBand } from "./adapt/panel";
import { Paper, type LineMark } from "./adapt/paper";
import { readPdf } from "./read-pdf";
import "@/styles/cv.css";
import "@/styles/cv-jury.css";

const POLL_MS = 4000;
const POLL_FOR_MS = 10 * 60_000;
const NARROW = "(max-width: 1099px)";

const dateFr = (iso: string | null): string => (iso ? new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long" }) : "le mois prochain");
const severityRank = (o: Objection): number => (o.severity ? SEVERITIES.indexOf(o.severity) + 1 : 0);

type Snap = { decisions: Decisions; manual: ManualCorrection[] };
/** Une entrée de la liste : une Objection, ou un Conflit (ses Corrections réunies). */
type Entry = { key: string; line: string | null; rank: number; members: Objection[]; conflict: boolean };

function statusLine(a: Adaptation, baseChanged: boolean): { text: string; tone: "wait" | "warn" } | null {
  if (a.juryStatus === "queued") return { text: "Le jury lit ton CV. Compte une à deux minutes ; tu peux quitter la page, tout est gardé. En attendant, tu peux corriger une ligne à la main.", tone: "wait" };
  if (a.juryStatus === "quota") return { text: `Quota du mois atteint : pas de nouveau jury avant le ${dateFr(a.juryRetryAt)}. Tu peux corriger ton CV à la main et générer le PDF.`, tone: "warn" };
  if (a.juryStatus === "cap") return { text: "Le jury est en pause pour tout Kairo. Corrige ton CV à la main en attendant : le PDF se génère quand même.", tone: "warn" };
  if (a.juryStatus === "closed") return { text: "Le jury n'est pas ouvert sur ton compte pour l'instant. Corrige ton CV à la main : le PDF se génère quand même.", tone: "warn" };
  if (a.juryStatus === "error") return { text: "Le jury n'a pas pu lire ton CV. Relance-le ; si ça recommence, corrige à la main.", tone: "warn" };
  if (baseChanged) return { text: "Ton CV de base a changé depuis ce jury. Relance-le pour repartir de la version actuelle : tes décisions sur ce jury seront effacées.", tone: "warn" };
  return null;
}

function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(NARROW);
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return narrow;
}

const reduced = (): boolean => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Onglets (motif ARIA) : ← / → passent à l'onglet voisin et l'ouvrent ; un seul arrêt de tabulation. */
function tabKeys(e: ReactKeyboardEvent<HTMLElement>): void {
  if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" && e.key !== "Home" && e.key !== "End") return;
  const tabs = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("[role=tab]")];
  const at = tabs.indexOf(document.activeElement as HTMLButtonElement);
  if (at < 0) return;
  e.preventDefault();
  const next = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : (at + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
  tabs[next].focus();
  tabs[next].click();
}
const typing = (el: EventTarget | null): boolean => el instanceof HTMLElement && el.matches("input, textarea, select, [contenteditable], [contenteditable] *");

export function AdaptPage({ opportunityId }: { opportunityId: string }) {
  const [load, setLoad] = useState<Extract<AdaptLoad, { ok: true }> | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [a, setA] = useState<Adaptation | null>(null);
  const [busy, setBusy] = useState<"jury" | "more" | "pdf" | "delete" | null>(null);
  const [request, setRequest] = useState("");
  const [confirm, setConfirm] = useState<"relaunch" | "delete" | null>(null);
  const [pdf, setPdf] = useState<{ url: string; digest: string } | null>(null);
  const [overflow, setOverflow] = useState<string | null>(null);
  // La relecture : ce que montre le CV, le bac, le filtre et le tri du panneau, ce qui est surligné.
  const [view, setView] = useState<"adapted" | "base">("adapted");
  const [tray, setTray] = useState<Tray>("fix");
  const [judge, setJudge] = useState<Judge | null>(null);
  const [order, setOrder] = useState<"severity" | "cv">("severity");
  const [hover, setHover] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const [inspect, setInspect] = useState<string | null>(null);
  const [pane, setPane] = useState<"jury" | "cv">("jury");
  const [flash, setFlash] = useState<string | null>(null);
  const [scrollTo, setScrollTo] = useState<string | null>(null);
  const [hist, setHist] = useState<{ past: Snap[]; future: Snap[] }>({ past: [], future: [] });
  // Ce qu'un lecteur d'écran entend après une décision (la carte change, l'aperçu aussi).
  const [said, setSaid] = useState("");
  const pollUntil = useRef(0);
  const flashTimer = useRef<number | undefined>(undefined);
  const panelBody = useRef<HTMLDivElement>(null);
  const narrow = useNarrow();
  const demo = load?.mode === "demo";

  const refresh = useCallback(
    async (full: boolean) => {
      const got = await loadAdaptation(opportunityId, new URLSearchParams(window.location.search).get("etat") ?? undefined);
      if (!got.ok) {
        if (full) setLoadError(got.error);
        return;
      }
      setLoad(got);
      // Les gestes de la personne restent ceux de l'écran (déjà enregistrés un par un) ; le reste vient de la base.
      setA((prev) =>
        full || !prev || !got.adaptation || prev.id !== got.adaptation.id
          ? got.adaptation
          : { ...got.adaptation, decisions: prev.decisions, manual: prev.manual, header: prev.header },
      );
    },
    [opportunityId],
  );

  useEffect(() => {
    void refresh(true);
  }, [refresh]);

  const waiting = a?.juryStatus === "queued" || a?.requestStatus === "queued";
  useEffect(() => {
    if (!waiting) return;
    if (pollUntil.current === 0) pollUntil.current = Date.now() + POLL_FOR_MS;
    if (Date.now() > pollUntil.current) return;
    const t = window.setTimeout(() => void refresh(false), POLL_MS);
    return () => window.clearTimeout(t);
  }, [waiting, a, refresh]);

  const all = useMemo(() => (a ? [...a.objections, ...a.requestCorrections] : []), [a]);
  const applied = useMemo(() => (a ? effectiveCorrections(a) : []), [a]);
  const version = useMemo(() => (a ? adaptedVersion(a.base, applied) : []), [a, applied]);
  const removed = useMemo(() => (a ? a.base.filter((b) => !version.some((v) => v.id === b.id)) : []), [a, version]);
  const conflicts = useMemo(() => conflictsOf(all), [all]);
  const inConflict = useMemo(() => new Set([...conflicts.values()].flat().map((o) => o.id)), [conflicts]);
  const verdicts = useMemo(() => (a ? verdictsOf(a) : []), [a]);
  const progress = useMemo(() => (a ? progressOf(a) : { decided: 0, total: 0 }), [a]);
  const byLine = useMemo(() => objectionsByLine(all), [all]);
  const marks = useMemo(() => {
    const out = new Map<string, LineMark>();
    for (const [line, os] of byLine) {
      const worst = SEVERITIES.find((s) => os.some((o) => o.severity === s)) ?? null;
      const open = os.filter((o) => trayOf(o) !== "none" && !a?.decisions[o.id]).length;
      out.set(line, { count: os.length, worst, open, conflict: os.some((o) => inConflict.has(o.id)) });
    }
    return out;
  }, [byLine, a, inConflict]);

  // L'en-tête montré : celui de l'Adaptation, sinon celui du profil (pré-rempli, pas encore enregistré).
  const shownHeader = useCallback((x: Adaptation): Header => (x.header.name || x.header.contacts.length ? x.header : load?.headerDefault ?? x.header), [load]);
  const digest = useMemo(() => (a ? digestOf(version, shownHeader(a)) : ""), [a, version, shownHeader]);

  // --- écrire : une décision à la fois, et l'historique pour « Annuler » --------------------------

  const persist = async (next: Adaptation, before: Adaptation) => {
    setA(next);
    const res = await saveChoicesAction(next.id, next.decisions, next.manual);
    if (!res.ok) {
      setA(before);
      toast.error(res.error);
    }
  };
  const commit = (next: Adaptation, line: string | null, what?: string) => {
    if (!a) return;
    const p = progressOf(next);
    setSaid(`${what ?? "Enregistré."} ${p.total ? `${p.decided} décidée${p.decided > 1 ? "s" : ""} sur ${p.total}.` : ""}`);
    setHist((h) => ({ past: [...h.past, { decisions: a.decisions, manual: a.manual }].slice(-80), future: [] }));
    void persist(next, a);
    if (line) {
      // La ligne touchée s'éclaire un instant dans l'aperçu : la décision s'y voit tout de suite.
      setFlash(line);
      window.clearTimeout(flashTimer.current);
      flashTimer.current = window.setTimeout(() => setFlash(null), 900);
    }
  };
  const travel = (dir: "undo" | "redo") => {
    if (!a) return;
    const from = dir === "undo" ? hist.past : hist.future;
    const snap = from.at(-1);
    if (!snap) return;
    const here = { decisions: a.decisions, manual: a.manual };
    setHist((h) => (dir === "undo" ? { past: h.past.slice(0, -1), future: [...h.future, here] } : { past: [...h.past, here], future: h.future.slice(0, -1) }));
    void persist({ ...a, ...snap }, a);
    toast(dir === "undo" ? "Décision annulée." : "Décision rétablie.", { id: "cvj-history" });
  };

  const lineOf = (id: string) => all.find((o) => o.id === id)?.line ?? null;
  const onDecide = (id: string, d: Decision | null) => {
    if (!a) return;
    const decisions = d ? decide(a.decisions, all, id, d) : Object.fromEntries(Object.entries(a.decisions).filter(([k]) => k !== id));
    commit({ ...a, decisions }, lineOf(id), !d ? "Décision annulée." : d.choice === "dismiss" ? "Correction écartée." : d.choice === "edit" ? "Ta version est gardée." : "Correction gardée : l'aperçu est à jour.");
  };
  const onSettle = (members: Objection[], id: string, d: Decision) => {
    if (!a) return;
    commit({ ...a, decisions: settle(a.decisions, all, members, id, d) }, lineOf(id), "Conflit tranché : l'autre correction est écartée.");
  };
  const onDismissAll = (ids: string[]) => {
    if (!a || ids.length === 0) return;
    commit({ ...a, decisions: { ...a.decisions, ...Object.fromEntries(ids.map((id) => [id, { choice: "dismiss" as const }])) } }, lineOf(ids[0]), "Corrections écartées : la ligne reste telle quelle.");
  };
  const onManual = (m: ManualCorrection) => {
    if (!a) return;
    commit({ ...a, manual: [...a.manual, m] }, m.line, m.correction.action === "remove" ? "Ligne retirée." : m.correction.action === "move" ? "Ligne déplacée." : "Ligne modifiée.");
  };
  const onRestore = (lineId: string) => {
    if (!a) return;
    // Remettre une ligne : tes corrections à la main sur elle s'en vont, ses retraits gardés redeviennent à décider.
    const decisions = Object.fromEntries(Object.entries(a.decisions).filter(([id]) => !all.some((o) => o.id === id && o.line === lineId && o.correction?.action === "remove")));
    commit({ ...a, decisions, manual: a.manual.filter((m) => m.line !== lineId) }, lineId, "Ligne remise comme dans ton CV de base.");
  };

  const saveHeader = async (header: Header) => {
    if (!a) return;
    const before = a;
    setA({ ...a, header });
    const res = await saveHeaderAction(a.id, header);
    if (!res.ok) {
      setA(before);
      toast.error(res.error);
    }
  };

  const startJury = async () => {
    setBusy("jury");
    setConfirm(null);
    const got = await startJuryAction(opportunityId);
    setBusy(null);
    if (!got.ok) return void toast.error(got.error);
    pollUntil.current = 0;
    setLoad(got);
    setA(got.adaptation);
    setPdf(null);
    setHist({ past: [], future: [] });
    setInspect(null);
    setJudge(null);
    toast.success("Jury lancé.");
  };

  const sendRequest = async () => {
    if (!a || !request.trim()) return;
    setBusy("more");
    const res = await requestMoreAction(a.id, request.trim());
    setBusy(null);
    if (!res.ok) return void toast.error(res.error);
    pollUntil.current = 0;
    setRequest("");
    setA({ ...a, request: request.trim(), requestStatus: "queued", requestCount: a.requestCount + 1 });
    toast.success("Demande envoyée à l'IA.");
  };

  const compose = async () => {
    if (!a) return;
    const header = shownHeader(a);
    if (!header.name.trim()) {
      // Sans nom, pas de PDF : on ouvre l'en-tête plutôt que de refuser sec.
      setInspect("header");
      if (narrow) setPane("jury");
      toast.error("Écris ton nom dans l'en-tête du PDF.");
      return;
    }
    setBusy("pdf");
    setOverflow(null);
    const got = await composePdfAction(a.id, opportunityId, header, demo ? { decisions: a.decisions, manual: a.manual } : undefined);
    setBusy(null);
    if (!got.ok) {
      if (got.overflow) setOverflow(`${got.error} Retire une ligne ou deux (les moins utiles pour cette offre), puis régénère.`);
      else toast.error(got.error);
      return;
    }
    setPdf({ url: got.url, digest: got.digest });
    setA({ ...a, header, pdfAt: new Date().toISOString(), pdfDigest: got.digest });
    toast.success("PDF généré : une page.");
  };

  const download = async () => {
    if (!a) return;
    if (pdf && pdf.digest === a.pdfDigest) return void window.open(pdf.url, "_blank", "noopener");
    const got = await pdfLinkAction(a.id);
    if (!got.ok) return void toast.error(got.error);
    window.open(got.url, "_blank", "noopener");
  };

  const remove = async () => {
    if (!a) return;
    setBusy("delete");
    const res = await deleteAdaptationAction(a.id);
    setBusy(null);
    setConfirm(null);
    if (!res.ok) return void toast.error(res.error);
    setA(null);
    setPdf(null);
    setHist({ past: [], future: [] });
    toast.success("Adaptation supprimée.");
  };

  const readHeaderFromCv = async () => {
    if (!a) return;
    try {
      const link = await cvPdfLink();
      if (!link.ok) throw new Error(link.error);
      const res = await fetch(link.url);
      if (!res.ok) throw new Error("Ton CV n'a pas pu être ouvert.");
      const head = splitCv(await readPdf(await res.arrayBuffer())).filter((d) => d.kind === "header").map((d) => d.text);
      if (head.length === 0) throw new Error("Aucun en-tête reconnu dans ton CV : écris-le ici.");
      await saveHeader({ name: head[0], contacts: contactsOf(head.slice(1).join(" · ")) });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ton CV n'a pas pu être lu.");
    }
  };

  // --- le lien entre le panneau et le CV ----------------------------------------------------------

  /** Montrer une ligne dans le CV (depuis une Objection) : surlignée, et à l'écran. */
  const showLine = (line: string) => {
    setPinned(line);
    if (narrow) setPane("cv");
    setScrollTo(line);
  };
  /** Choisir une ligne dans le CV : le panneau montre ce que le jury en dit. */
  const selectLine = (line: string) => {
    setInspect(line);
    setPinned(line === "header" ? null : line);
    if (narrow) setPane("jury");
    panelBody.current?.scrollTo({ top: 0 });
  };
  useEffect(() => {
    if (!scrollTo) return;
    const el = document.getElementById(`pp-${scrollTo}`);
    el?.scrollIntoView({ block: "center", behavior: reduced() ? "auto" : "smooth" });
    setScrollTo(null);
  }, [scrollTo, pane]);
  useEffect(() => {
    if (narrow && inspect && pane === "jury") document.querySelector(".cvj-side")?.scrollIntoView({ block: "start" });
  }, [inspect, narrow, pane]);

  // --- ce que montre le panneau ---------------------------------------------------------------------

  const linePos = useMemo(() => new Map((a?.base ?? []).map((l, i) => [l.id, i])), [a]);
  const entries = useMemo(() => {
    const out: Entry[] = [];
    const seen = new Set<string>();
    for (const o of all) {
      if (seen.has(o.id)) continue;
      const members = o.line && inConflict.has(o.id) ? conflicts.get(o.line)! : [o];
      members.forEach((m) => seen.add(m.id));
      out.push({ key: members.map((m) => m.id).join("+"), line: o.line, rank: Math.max(...members.map(severityRank)), members, conflict: members.length > 1 });
    }
    return out;
  }, [all, conflicts, inConflict]);
  const trayOfEntry = (e: Entry): Tray => (e.conflict ? "fix" : trayOf(e.members[0]));
  const byJudge = (e: Entry) => !judge || e.members.some((m) => m.judges.includes(judge));
  const sorted = (list: Entry[]) =>
    [...list].sort((x, y) =>
      order === "cv" ? (linePos.get(x.line ?? "") ?? -1) - (linePos.get(y.line ?? "") ?? -1) : (x.rank || 9) - (y.rank || 9) || (linePos.get(x.line ?? "") ?? -1) - (linePos.get(y.line ?? "") ?? -1),
    );
  const countsFor = (j: Judge | null) => {
    const out: Record<Tray, number> = { fix: 0, confirm: 0, none: 0 };
    for (const e of entries) if (!j || e.members.some((m) => m.judges.includes(j))) out[trayOfEntry(e)] += 1;
    return out;
  };
  const counts = countsFor(judge);
  /** Choisir un Juge : ses objections, dans le premier bac où il en a. */
  const chooseJudge = (j: Judge | null) => {
    setJudge(j);
    setInspect(null);
    const c = countsFor(j);
    if (c[tray] === 0) setTray((["fix", "confirm", "none"] as const).find((t) => c[t] > 0) ?? "fix");
  };
  const listed = sorted(entries.filter((e) => byJudge(e) && trayOfEntry(e) === tray));
  const requested = listed.filter((e) => e.members[0].judges.includes("request"));
  const juried = listed.filter((e) => !e.members[0].judges.includes("request"));

  const renderEntry = (e: Entry, grouped = false) => {
    const hot = (hover ?? pinned) === e.line && e.line !== null;
    if (e.conflict)
      return (
        <ConflictCard
          key={e.key}
          members={e.members}
          decisions={a!.decisions}
          base={a!.base}
          hot={hot}
          onSettle={(id, d) => onSettle(e.members, id, d)}
          onDecide={onDecide}
          onDismissAll={onDismissAll}
          onHover={setHover}
          onShow={showLine}
        />
      );
    const o = e.members[0];
    return <ObjectionCard key={e.key} o={o} decision={a!.decisions[o.id]} base={a!.base} hot={hot} bare={grouped && o.severity === null} onDecide={(d) => onDecide(o.id, d)} onHover={setHover} onShow={showLine} />;
  };

  // --- clavier : j / k d'une objection à l'autre, g garder, e écarter, m modifier, ⌘Z annuler ---------
  useEffect(() => {
    if (!a) return;
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target) || e.altKey) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        travel(e.shiftKey ? "redo" : "undo");
        return;
      }
      if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        travel("redo");
        return;
      }
      if (mod) return;
      if (e.key === "Escape" && inspect) {
        setInspect(null);
        return;
      }
      // Raccourcis d'une lettre : seulement quand le focus est déjà dans le CV ou le panneau (WCAG 2.1.4).
      if (!(document.activeElement instanceof HTMLElement && document.activeElement.closest(".cvj-split"))) return;
      const cards = [...document.querySelectorAll<HTMLElement>(".cvj-side [data-card]")].filter((el) => el.offsetParent !== null);
      const current = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>("[data-card]") ?? null;
      if (e.key === "j" || e.key === "k") {
        if (cards.length === 0) return;
        e.preventDefault();
        const at = current ? cards.indexOf(current) : -1;
        const next = cards[e.key === "j" ? Math.min(cards.length - 1, at + 1) : Math.max(0, at < 0 ? 0 : at - 1)];
        next.focus();
        next.scrollIntoView({ block: "nearest" });
        return;
      }
      const act = { g: "keep", e: "dismiss", m: "edit", u: "undo" }[e.key];
      if (act && current) {
        const button = current.querySelector<HTMLButtonElement>(`[data-act="${act}"]`);
        if (button && !button.disabled) {
          e.preventDefault();
          button.click();
          window.setTimeout(() => current.isConnected && act !== "edit" && current.focus(), 0);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const offer = load?.offer;
  const status = a && load ? statusLine(a, load.baseChanged) : null;
  const pdfStale = Boolean(a?.pdfAt && a.pdfDigest !== digest);
  // La Demande en plus appartient à une passe lue (et comptée) : jamais sans jury.
  const canAsk = Boolean(a && !demo && a.juryStatus === "done" && a.requestCount < MAX_REQUESTS && a.requestStatus !== "queued");
  const shown: AdaptedLine[] = useMemo(() => (view === "base" && a ? a.base.map((l) => ({ ...l, change: null })) : version), [view, a, version]);
  const changedCount = version.filter((l) => l.change).length + removed.length;
  const inspectObjections = inspect && inspect !== "header" ? entries.filter((e) => e.line === inspect) : [];
  const pdfBar = (className: string) =>
    a ? (
      <PdfBar
        className={className}
        decided={progress.decided}
        total={progress.total}
        hasPdf={Boolean(a.pdfAt)}
        stale={pdfStale}
        overflow={overflow}
        busy={busy === "pdf"}
        canCompose={busy === null && version.length > 0}
        onCompose={() => void compose()}
        onDownload={() => void download()}
      />
    ) : null;

  return (
    <div className="scroll">
      <main className="dash cv cvj">
        <p className="sr-only" aria-live="polite">
          {said}
        </p>
        <header className="cv-head">
          <div>
            <p className="cv-crumb">
              <Link className="cv-back" href="/cv">
                Mon CV
              </Link>
            </p>
            <h1>Adapter mon CV à cette offre</h1>
            {offer ? (
              <p className="dash-sub">
                {offer.title}
                <span className="sep" aria-hidden="true">·</span>
                {offer.company}
              </p>
            ) : null}
          </div>
          {a && !demo ? (
            <div className="cv-toolbar">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirm("relaunch")} disabled={busy !== null || a.juryStatus === "queued"}>
                Relancer le jury
              </button>
              <button type="button" className="btn btn-subtle btn-sm cv-danger" onClick={() => setConfirm("delete")} disabled={busy !== null}>
                <Icon name="trash" size={14} />
                Supprimer cette adaptation
              </button>
            </div>
          ) : null}
        </header>
        {demo ? <p className="cv-demo">Démonstration : un CV fictif, rien n&apos;est enregistré.</p> : null}

        {confirm ? (
          <div className="cvj-confirm" role="alertdialog" aria-label={confirm === "relaunch" ? "Relancer le jury" : "Supprimer cette adaptation"}>
            <p>{confirm === "relaunch" ? "Relancer efface les corrections et décisions de ce jury, et repart de ton CV de base actuel." : "Le copilote reprendra ton CV de base pour cette offre."}</p>
            <div className="jc-acts is-end">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirm(null)}>
                Annuler
              </button>
              <button type="button" className={`btn btn-sm ${confirm === "delete" ? "btn-ghost cvj-danger" : "btn-primary"}`} onClick={() => void (confirm === "relaunch" ? startJury() : remove())} disabled={busy !== null}>
                {confirm === "relaunch" ? "Relancer" : "Supprimer"}
              </button>
            </div>
          </div>
        ) : null}

        {!load && !loadError ? (
          <div className="cvj-sk" aria-busy="true" aria-label="Chargement">
            <div className="sk cvj-sk-band" />
            <div className="cvj-sk-split">
              <div className="sk cvj-sk-paper" />
              <div className="sk cvj-sk-side" />
            </div>
          </div>
        ) : loadError ? (
          <p className="dempty" role="alert">
            {loadError}
          </p>
        ) : load!.mode === "closed" ? (
          <div className="dcard cv-empty-card">
            <p className="dempty">L&apos;adaptation du CV arrive bientôt sur ton compte.</p>
          </div>
        ) : !a ? (
          <section className="dcard cvj-start" aria-labelledby="cvj-start">
            <div className="cvj-start-text">
              <h2 id="cvj-start">Trois juges, et c&apos;est toi qui tranches</h2>
              <p>Ils lisent ton CV de base contre cette offre et cherchent une raison de te rejeter. Chaque objection vise une ligne et propose une correction ; tu la gardes, la modifies ou l&apos;écartes. Rien n&apos;est changé sans toi, et rien n&apos;est inventé : une correction qui ajouterait un chiffre ou une compétence sans preuve est mise de côté.</p>
            </div>
            <ol className="cvj-judges">
              {JUDGES.map((j) => (
                <li key={j}>
                  <span className="cvj-judge-name">{JUDGE_LABEL[j]}</span>
                  <span className="cvj-judge-role">{JUDGE_ROLE[j as Exclude<Judge, "request">]}</span>
                </li>
              ))}
            </ol>
            {load!.baseCount === 0 ? (
              <p className="cvj-start-foot">
                Ton CV n&apos;est pas encore découpé. Enregistre-le dans{" "}
                <Link className="cv-back" href="/cv">
                  Mon CV
                </Link>
                , puis reviens ici.
              </p>
            ) : (
              <div className="cvj-start-foot">
                <button type="button" className="btn btn-primary" onClick={() => void startJury()} disabled={busy !== null}>
                  {busy === "jury" ? "Lancement…" : "Lancer le jury"}
                </button>
                <p className="cv-hint">Kairo part de ton CV de base ({load!.baseCount} lignes de Mon CV), jamais d&apos;une version déjà adaptée. Une passe compte une fiche de ton quota du mois.</p>
              </div>
            )}
          </section>
        ) : (
          <>
            {status ? (
              <div className={`cvj-status${status.tone === "warn" ? " is-warn" : ""}`} role="status" aria-live="polite">
                <Icon name={status.tone === "wait" ? "clock" : "flag"} size={14} />
                <p>{status.text}</p>
                {load!.baseChanged && a.juryStatus === "done" && !demo ? (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirm("relaunch")} disabled={busy !== null}>
                    Relancer le jury
                  </button>
                ) : null}
              </div>
            ) : null}

            <div className="cvj-panes" role="tablist" aria-label="Panneau affiché" onKeyDown={tabKeys}>
              <button type="button" role="tab" id="cvj-tab-jury" aria-controls="cvj-side" aria-selected={pane === "jury"} tabIndex={pane === "jury" ? 0 : -1} onClick={() => setPane("jury")}>
                Jury
                {progress.total - progress.decided > 0 ? <span className="cvj-panes-n">{progress.total - progress.decided}</span> : null}
              </button>
              <button type="button" role="tab" id="cvj-tab-cv" aria-controls="cvj-doc" aria-selected={pane === "cv"} tabIndex={pane === "cv" ? 0 : -1} onClick={() => setPane("cv")}>
                CV
              </button>
            </div>

            <div className="cvj-split" data-pane={pane}>
              <section className="cvj-doc" id="cvj-doc" aria-label={narrow ? undefined : "Le CV"} role={narrow ? "tabpanel" : undefined} aria-labelledby={narrow ? "cvj-tab-cv" : undefined}>
                <h2 className="sr-only">Le CV</h2>
                <div className="cvj-doc-bar">
                  <div className="seg" role="group" aria-label="Version montrée">
                    <button type="button" className={view === "adapted" ? "on" : ""} aria-pressed={view === "adapted"} onClick={() => setView("adapted")}>
                      Version adaptée
                    </button>
                    <button type="button" className={view === "base" ? "on" : ""} aria-pressed={view === "base"} onClick={() => setView("base")}>
                      CV de base
                    </button>
                  </div>
                  <p className="cvj-doc-legend">
                    {view === "base"
                      ? "Ton CV tel que le jury l'a lu."
                      : changedCount === 0
                        ? "Rien de changé pour l'instant. Choisis une ligne pour la corriger à la main."
                        : `${changedCount} ligne${changedCount > 1 ? "s" : ""} changée${changedCount > 1 ? "s" : ""}, surlignée${changedCount > 1 ? "s" : ""}. C'est ce que le PDF montrera.`}
                  </p>
                </div>
                <Paper lines={shown} header={shownHeader(a)} marks={marks} hot={hover ?? pinned} selected={inspect} flash={flash} showChanges={view === "adapted"} onSelect={selectLine} />
                {view === "adapted" && removed.length ? (
                  <div className="cvj-removed">
                    <h3>Retirées de la version adaptée</h3>
                    <ul>
                      {removed.map((l) => (
                        <li key={l.id}>
                          <del>{quote(l.text, 90)}</del>
                          <button type="button" className="btn btn-subtle btn-sm" onClick={() => onRestore(l.id)}>
                            Remettre
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {pdfBar("jf-pane")}
              </section>

              <section className="cvj-side" id="cvj-side" aria-labelledby="cvj-side-title" role={narrow ? "tabpanel" : undefined}>
                <div className="jp-head">
                  <h2 id="cvj-side-title">Le jury</h2>
                  {inspect || entries.length === 0 ? null : (
                    <div className="seg jp-order" role="group" aria-label="Ordre des objections">
                      <button type="button" className={order === "severity" ? "on" : ""} aria-pressed={order === "severity"} onClick={() => setOrder("severity")}>
                        Gravité
                      </button>
                      <button type="button" className={order === "cv" ? "on" : ""} aria-pressed={order === "cv"} onClick={() => setOrder("cv")}>
                        Ordre du CV
                      </button>
                    </div>
                  )}
                  <div className="jp-history">
                    <button type="button" className="iconbtn" onClick={() => travel("undo")} disabled={hist.past.length === 0} aria-label="Annuler la dernière décision (⌘Z)" title="Annuler (⌘Z)">
                      <Icon name="undo" size={15} />
                    </button>
                    <button type="button" className="iconbtn" onClick={() => travel("redo")} disabled={hist.future.length === 0} aria-label="Rétablir (⇧⌘Z)" title="Rétablir (⇧⌘Z)">
                      <Icon name="redo" size={15} />
                    </button>
                  </div>
                </div>
                <VerdictBand verdicts={verdicts} status={a.juryStatus} judge={judge} onJudge={chooseJudge} />
                <div className="jp-body" ref={panelBody}>
                  {inspect === "header" ? (
                    <HeaderInspector header={shownHeader(a)} onSave={(h) => void saveHeader(h)} onFromCv={demo ? null : () => void readHeaderFromCv()} onClose={() => setInspect(null)} />
                  ) : inspect ? (
                    <LineInspector lineId={inspect} base={a.base} version={version} manual={a.manual} onManual={onManual} onRestore={onRestore} onClose={() => (setInspect(null), setPinned(null))}>
                      {inspectObjections.length ? <ol className="jp-list">{inspectObjections.map((e) => renderEntry(e))}</ol> : <p className="jp-empty">Le jury n&apos;a rien relevé sur cette ligne.</p>}
                    </LineInspector>
                  ) : (
                    <>
                      {entries.length ? (
                        <div className="jp-trays" role="tablist" aria-label="Bacs" onKeyDown={tabKeys}>
                          {(
                            [
                              ["fix", "Corrections"],
                              ["confirm", "À confirmer"],
                              ["none", "Sans correction"],
                            ] as const
                          ).map(([key, label]) => (
                            <button key={key} type="button" role="tab" id={`jp-tray-${key}`} aria-selected={tray === key} tabIndex={tray === key ? 0 : -1} aria-controls="jp-list" onClick={() => setTray(key)}>
                              {label}
                              <span className="jp-tray-n">{counts[key]}</span>
                            </button>
                          ))}
                        </div>
                      ) : null}
                      {judge ? (
                        <div className="jp-tools">
                          <button type="button" className="jp-chip" onClick={() => setJudge(null)} aria-label={`Filtre : ${JUDGE_LABEL[judge]}. Retirer le filtre`}>
                            Seulement : {JUDGE_LABEL[judge]}
                            <Icon name="x" size={12} />
                          </button>
                        </div>
                      ) : null}
                      <div id="jp-list" role={entries.length ? "tabpanel" : undefined} aria-labelledby={entries.length ? `jp-tray-${tray}` : undefined}>
                        {tray !== "fix" ? (
                          <p className="jp-tray-hint">
                            {tray === "confirm"
                              ? "Ces corrections ajoutent un mot que rien dans tes sources ne prouve. Garde-les seulement si c'est vrai : « Je confirme » en fait ta parole."
                              : "Le jury a raison, mais rien dans tes sources ne permet de corriger sans inventer. Si c'est vrai, écris-le dans Mon CV, ou corrige la ligne toi-même."}
                          </p>
                        ) : null}
                        {tray === "fix" && a.juryStatus === "done" ? (
                          <AskBox
                            value={request}
                            onChange={setRequest}
                            onSend={() => void sendRequest()}
                            canAsk={canAsk && busy === null}
                            sending={busy === "more"}
                            demo={demo}
                            juryStatus={a.juryStatus}
                            requestStatus={a.requestStatus}
                            requestCount={a.requestCount}
                          />
                        ) : null}
                        {tray === "fix" && (requested.length || a.requestStatus === "queued") ? (
                          <div className="jp-group">
                            <h3 className="jp-group-title">Ta demande{a.request ? <span className="jp-request"> : « {quote(a.request, 80)} »</span> : null}</h3>
                            {a.requestStatus === "queued" ? <div className="sk jp-sk" aria-hidden="true" /> : null}
                            <ol className="jp-list">{requested.map((e) => renderEntry(e, true))}</ol>
                          </div>
                        ) : null}
                        {a.juryStatus === "queued" ? (
                          <div className="jp-wait" aria-hidden="true">
                            <div className="sk jp-sk" />
                            <div className="sk jp-sk" />
                            <div className="sk jp-sk" />
                          </div>
                        ) : juried.length ? (
                          <ol className="jp-list">{juried.map((e) => renderEntry(e))}</ol>
                        ) : (
                          <p className="jp-empty">
                            {a.juryStatus !== "done"
                              ? "Pas d'objection sur cette passe. Choisis une ligne dans le CV pour la corriger à la main : le PDF se génère quand même."
                              : all.length === 0
                                ? "Aucun des trois ne trouve de raison de te rejeter sur cette offre. Tu peux générer le PDF tel quel, ou choisir une ligne du CV pour la retoucher."
                                : judge && counts[tray] === 0
                                  ? `${JUDGE_LABEL[judge]} : rien dans ce bac.`
                                  : tray === "fix"
                                    ? "Rien d'autre à décider ici."
                                    : "Rien dans ce bac."}
                          </p>
                        )}
                      </div>
                      {entries.length ? (
                        <p className="jp-keys" aria-hidden="true">
                          <kbd>j</kbd> <kbd>k</kbd> d&apos;une objection à l&apos;autre · <kbd>g</kbd> garder · <kbd>e</kbd> écarter · <kbd>m</kbd> modifier · <kbd>⌘Z</kbd> annuler
                        </p>
                      ) : null}
                    </>
                  )}
                </div>
                {pdfBar("jf-side")}
              </section>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
