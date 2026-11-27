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
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Icon } from "@/components/ui/icons";
import { tabKeys } from "@/components/ui/tab-keys";
import { cvPdfLink } from "@/lib/cv/actions";
import {
  addManual,
  adaptedVersion,
  battleOf,
  choose,
  chooseInConflict,
  conflictsOf,
  contactsOf,
  digestOf,
  effectiveCorrections,
  isRequest,
  itemTray,
  JUDGES,
  lineMarks,
  MAX_REQUESTS,
  panelItems,
  progressOf,
  restoreLine,
  sortItems,
  changedLines,
  revertMessage,
  targetsSummary,
  TRAYS,
  verdictsOf,
  type Adaptation,
  type AdaptedLine,
  type Choices,
  type Decision,
  type Header,
  type Judge,
  type ManualCorrection,
  type Objection,
  type PanelItem,
  type Tray,
} from "@/lib/cv/adapt";
import {
  applyReviewAction,
  composePdfAction,
  deleteAdaptationAction,
  pdfLinkAction,
  requestMoreAction,
  revertRevisionAction,
  saveChoicesAction,
  saveHeaderAction,
  startJuryFor,
  type AdaptLoad,
  type JuryTarget,
} from "@/lib/cv/adapt-actions";
import { splitCv } from "@/lib/cv/split";
import { ConflictCard, JUDGE_LABEL, JUDGE_ROLE, ObjectionCard, quote, SEVERITY_LABEL } from "./adapt/card";
import { ApplyBar, AskBox, BattleOrder, HeaderInspector, LineInspector, PdfBar, VerdictBand } from "./adapt/panel";
import { Paper } from "./adapt/paper";
import { readPdf } from "./read-pdf";
import "@/styles/cv.css";
import "@/styles/cv-jury.css";
import { read } from "@/lib/read";

const POLL_MS = 4000;
const POLL_FOR_MS = 10 * 60_000;
const NARROW = "(max-width: 1099px)";

const dateFr = (iso: string | null): string => (iso ? new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long" }) : "le mois prochain");
/** Le temps de poser la souris sur une objection avant que sa ligne vienne à l'écran. */
const DWELL_MS = 280;

/** L'état du jury, en une phrase. Le CV de base changé depuis le jury se dit à part (`BASE_CHANGED`). */
function statusLine(a: Adaptation): { text: string; tone: "wait" | "warn" } | null {
  // Le Crible n'a pas de PDF : la correction à la main y change le CV de base, sur confirmation.
  const still = a.scope === "base" ? "Tu peux corriger ton CV à la main en attendant." : "Tu peux corriger ton CV à la main et générer le PDF.";
  if (a.juryStatus === "queued") return { text: "Le jury lit ton CV. Compte une à deux minutes ; tu peux quitter la page, tout est gardé. En attendant, tu peux corriger une ligne à la main.", tone: "wait" };
  if (a.juryStatus === "quota") return { text: `Quota du mois atteint : pas de nouveau jury avant le ${dateFr(a.juryRetryAt)}. ${still}`, tone: "warn" };
  if (a.juryStatus === "cap") return { text: `Le jury est en pause pour tout Kairo. ${still}`, tone: "warn" };
  if (a.juryStatus === "closed") return { text: `Le jury n'est pas ouvert sur ton compte pour l'instant. ${still}`, tone: "warn" };
  if (a.juryStatus === "error") return { text: "Le jury n'a pas pu lire ton CV. Relance-le ; si ça recommence, corrige à la main.", tone: "warn" };
  return null;
}
const BASE_CHANGED = "Ton CV de base a changé depuis ce jury. Relance-le pour repartir de la version actuelle : tes décisions sur ce jury seront effacées.";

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
const typing = (el: EventTarget | null): boolean => el instanceof HTMLElement && el.matches("input, textarea, select, [contenteditable], [contenteditable] *");

/** Le premier Juge (dans l'ordre du jury) qui porte une Objection : sous lui qu'elle se range. */
const firstJudge = (x: PanelItem): Judge | null => JUDGES.find((j) => x.members.some((m) => m.judges.includes(j))) ?? null;

/**
 * La page du jury, pour une offre (`/cv/offre/<offre>` : Version adaptée puis PDF) ou pour le CV de
 * base contre les Cibles (`/cv/jury`, le Crible : ses Corrections gardées s'appliquent au CV de base,
 * sur confirmation). Même jury, mêmes cartes, même relecture.
 */
export function AdaptPage({ target }: { target: JuryTarget }) {
  const onBase = target.kind === "base";
  const opportunityId = target.kind === "offer" ? target.opportunityId : "";
  const [load, setLoad] = useState<Extract<AdaptLoad, { ok: true }> | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [a, setA] = useState<Adaptation | null>(null);
  const [busy, setBusy] = useState<"jury" | "more" | "pdf" | "delete" | "apply" | null>(null);
  const [request, setRequest] = useState("");
  const [confirm, setConfirm] = useState<"relaunch" | "delete" | "apply" | null>(null);
  const [pdf, setPdf] = useState<{ url: string; digest: string } | null>(null);
  const [overflow, setOverflow] = useState<string | null>(null);
  // La relecture : ce que montre le CV, le bac, le filtre et le tri du panneau, ce qui est surligné.
  const [view, setView] = useState<"adapted" | "base">("adapted");
  const [tray, setTray] = useState<Tray>("decide");
  const [judge, setJudge] = useState<Judge | null>(null);
  // Par juge d'abord (le rendu du 20/10 : chaque Juge, son verdict, puis ses objections).
  const [order, setOrder] = useState<"judge" | "severity" | "cv">("judge");
  const [hover, setHover] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const [inspect, setInspect] = useState<string | null>(null);
  const [pane, setPane] = useState<"jury" | "cv">("jury");
  const [flash, setFlash] = useState<string | null>(null);
  const [scrollTo, setScrollTo] = useState<string | null>(null);
  const [hist, setHist] = useState<{ past: Choices[]; future: Choices[] }>({ past: [], future: [] });
  // Ce qu'un lecteur d'écran entend après une décision (la carte change, l'aperçu aussi).
  const [said, setSaid] = useState("");
  const pollUntil = useRef(0);
  const flashTimer = useRef<number | undefined>(undefined);
  const dwellTimer = useRef<number | undefined>(undefined);
  const panelBody = useRef<HTMLDivElement>(null);
  // Les écritures partent dans l'ordre des gestes (chacune enregistre l'état entier) : jamais une plus ancienne après une plus récente.
  const saves = useRef<Promise<void>>(Promise.resolve());
  const confirmBox = useRef<HTMLDivElement>(null);
  const confirmFrom = useRef<HTMLElement | null>(null);
  const narrow = useNarrow();
  const demo = load?.mode === "demo";

  const refresh = useCallback(
    async (full: boolean) => {
      const got = await read("cv-jury", onBase ? { kind: "base" } : { kind: "offer", opportunityId }, new URLSearchParams(window.location.search).get("etat") ?? undefined).catch(
        () => ({ ok: false as const, error: "Lecture impossible pour l'instant. Réessaie dans un instant." }),
      );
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
    [onBase, opportunityId],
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
  // Retirées : celles qui sortent de la Version adaptée ; une puce partie avec son entrée se remet avec elle.
  const removedTop = useMemo(() => removed.filter((l) => !(l.parentId && removed.some((r) => r.id === l.parentId))), [removed]);
  const conflicts = useMemo(() => conflictsOf(all), [all]);
  const verdicts = useMemo(() => (a ? verdictsOf(a) : []), [a]);
  const progress = useMemo(() => (a ? progressOf(a) : { decided: 0, total: 0 }), [a]);
  const marks = useMemo(() => lineMarks(all, a?.decisions ?? {}, conflicts), [all, a, conflicts]);

  // L'en-tête montré : celui de l'Adaptation, sinon celui du profil (pré-rempli, pas encore enregistré).
  const shownHeader = useCallback((x: Adaptation): Header => (x.header.name || x.header.contacts.length ? x.header : load?.headerDefault ?? x.header), [load]);
  const digest = useMemo(() => (a ? digestOf(version, shownHeader(a)) : ""), [a, version, shownHeader]);

  // --- écrire : une décision à la fois, et l'historique pour « Annuler » --------------------------

  /**
   * Enregistrer les choix (l'écran les montre tout de suite). Une écriture refusée : l'écran se
   * recale sur ce que la base tient vraiment, plutôt que de défaire à l'aveugle les gestes suivants.
   */
  const persist = (id: string, next: Choices) => {
    setA((prev) => (prev && prev.id === id ? { ...prev, ...next } : prev));
    saves.current = saves.current.then(async () => {
      const res = await saveChoicesAction(id, next.decisions, next.manual);
      if (!res.ok) {
        toast.error(res.error);
        setHist({ past: [], future: [] });
        await refresh(true);
      }
    });
  };
  const commit = (next: Choices, line: string | null, what?: string) => {
    if (!a) return;
    const p = progressOf({ ...a, ...next });
    setSaid(`${what ?? "Enregistré."} ${p.total ? `${p.decided} décidée${p.decided > 1 ? "s" : ""} sur ${p.total}.` : ""}`);
    setHist((h) => ({ past: [...h.past, { decisions: a.decisions, manual: a.manual }].slice(-80), future: [] }));
    persist(a.id, next);
    if (line) {
      // La ligne touchée s'éclaire un instant dans l'aperçu : la décision s'y voit tout de suite. La
      // durée de l'éclair est dans le CSS (cv-jury.css) ; ici, seulement le nettoyage, bien après.
      setFlash(null);
      window.clearTimeout(flashTimer.current);
      window.requestAnimationFrame(() => setFlash(line));
      flashTimer.current = window.setTimeout(() => setFlash(null), 1500);
    }
  };
  const travel = (dir: "undo" | "redo") => {
    if (!a) return;
    const from = dir === "undo" ? hist.past : hist.future;
    const snap = from.at(-1);
    if (!snap) return;
    const here = { decisions: a.decisions, manual: a.manual };
    setHist((h) => (dir === "undo" ? { past: h.past.slice(0, -1), future: [...h.future, here] } : { past: [...h.past, here], future: h.future.slice(0, -1) }));
    persist(a.id, snap);
    toast(dir === "undo" ? "Décision annulée." : "Décision rétablie.", { id: "cvj-history" });
  };

  const lineOf = (id: string) => all.find((o) => o.id === id)?.line ?? null;
  const DECIDED: Record<Decision["choice"], string> = { keep: "Correction gardée : l'aperçu est à jour.", edit: "Ta version est gardée.", dismiss: "Correction écartée." };
  const onDecide = (id: string, d: Decision | null) => {
    if (!a) return;
    commit(choose(a, all, id, d), lineOf(id), d ? DECIDED[d.choice] : "Décision annulée.");
  };
  const onSettle = (members: Objection[], id: string, d: Decision) => {
    if (!a) return;
    commit(chooseInConflict(a, all, members, id, d), lineOf(id), "Conflit tranché : l'autre correction est écartée.");
  };
  const onDismissAll = (ids: string[]) => {
    if (!a || ids.length === 0) return;
    commit({ decisions: { ...a.decisions, ...Object.fromEntries(ids.map((id) => [id, { choice: "dismiss" as const }])) }, manual: a.manual }, lineOf(ids[0]), "Corrections écartées : la ligne reste telle quelle.");
  };
  const MANUAL: Record<ManualCorrection["correction"]["action"], string> = { remove: "Ligne retirée.", move: "Ligne déplacée.", rewrite: "Ligne modifiée.", clarify: "Ligne modifiée." };
  const onManual = (m: ManualCorrection) => {
    if (!a) return;
    commit(addManual(a, all, m), m.line, MANUAL[m.correction.action]);
  };
  const onRestore = (lineId: string) => {
    if (!a) return;
    commit(restoreLine(a, all, a.base, lineId), lineId, "Ligne remise comme dans ton CV de base.");
  };

  const saveHeader = async (header: Header) => {
    if (!a) return;
    const id = a.id;
    const before = a.header;
    setA((prev) => (prev && prev.id === id ? { ...prev, header } : prev));
    const res = await saveHeaderAction(id, header);
    if (!res.ok) {
      setA((prev) => (prev && prev.id === id ? { ...prev, header: before } : prev));
      toast.error(res.error);
    }
  };

  const startJury = async () => {
    setBusy("jury");
    setConfirm(null);
    const got = await startJuryFor(onBase ? { kind: "base" } : { kind: "offer", opportunityId });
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
    const asked = request.trim();
    setRequest("");
    setA((prev) => (prev && prev.id === a.id ? { ...prev, request: asked, requestStatus: "queued", requestCount: prev.requestCount + 1 } : prev));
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
    setA((prev) => (prev && prev.id === a.id ? { ...prev, header, pdfAt: new Date().toISOString(), pdfDigest: got.digest } : prev));
    toast.success("PDF généré : une page.");
  };

  const download = async () => {
    if (!a) return;
    if (pdf && pdf.digest === a.pdfDigest) return void window.open(pdf.url, "_blank", "noopener");
    const got = await pdfLinkAction(a.id);
    if (!got.ok) return void toast.error(got.error);
    window.open(got.url, "_blank", "noopener");
  };

  /** « Appliquer à mon CV de base » (Crible) : la base calcule la version d'après ses décisions et garde la trace. */
  const apply = async () => {
    if (!a) return;
    setBusy("apply");
    setConfirm(null);
    // Les dernières décisions sont écrites avant que la base calcule la version.
    await saves.current;
    const got = await applyReviewAction(a.id);
    setBusy(null);
    if (!got.ok) return void toast.error(got.error);
    if (got.load.ok) {
      setLoad(got.load);
      setA(got.load.adaptation);
    }
    setHist({ past: [], future: [] });
    setSaid("Appliqué à ton CV de base.");
    toast.success("Appliqué à ton CV de base. Tu peux annuler ici ou depuis Mon CV.");
  };

  const revert = async () => {
    const revision = load?.revision;
    if (!revision) return;
    setBusy("apply");
    const got = await revertRevisionAction(revision.id);
    setBusy(null);
    if (!got.ok) return void toast.error(got.error);
    toast.success(revertMessage(got.restored, got.kept));
    await refresh(true);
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
  /**
   * Survoler une objection (ou y poser le focus) : sa ligne s'éclaire ; après un court arrêt, elle
   * vient à l'écran si elle n'y est pas (le panneau est collant : la carte ne bouge pas sous la souris).
   */
  const hoverLine = (line: string | null) => {
    setHover(line);
    window.clearTimeout(dwellTimer.current);
    if (!line || narrow) return;
    dwellTimer.current = window.setTimeout(() => {
      document.getElementById(`pp-${line}`)?.scrollIntoView({ block: "nearest", behavior: reduced() ? "auto" : "smooth" });
    }, DWELL_MS);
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

  const items = useMemo(() => panelItems(all, conflicts), [all, conflicts]);
  const byJudge = (x: PanelItem, j: Judge | null) => !j || x.members.some((m) => m.judges.includes(j));
  const countsFor = (j: Judge | null) => {
    const out: Record<Tray, number> = { decide: 0, confirm: 0, none: 0 };
    for (const x of items) if (byJudge(x, j)) out[itemTray(x)] += 1;
    return out;
  };
  const counts = countsFor(judge);
  /** Choisir un Juge : ses objections, dans le premier bac où il en a. */
  const chooseJudge = (j: Judge | null) => {
    setJudge(j);
    setInspect(null);
    const c = countsFor(j);
    if (c[tray] === 0) setTray(TRAYS.find((t) => c[t] > 0) ?? "decide");
  };
  const listed = sortItems(
    items.filter((x) => byJudge(x, judge) && itemTray(x) === tray),
    order === "judge" ? "severity" : order,
    a?.base ?? [],
  );
  const requested = listed.filter(isRequest);
  const juried = listed.filter((x) => !isRequest(x));
  /** Les autres objections d'une ligne (hors conflit) : la carte le dit et mène à la ligne. */
  const othersOn = (x: PanelItem) => (x.line ? items.filter((y) => y !== x && y.line === x.line).reduce((n, y) => n + y.members.length, 0) : 0);

  /** `inGroup` : sous le titre « Ta demande », la carte ne le redit pas. */
  const renderItem = (x: PanelItem, inGroup = false) => {
    const hot = (hover ?? pinned) === x.line && x.line !== null;
    if (x.conflict)
      return (
        <ConflictCard
          key={x.key}
          members={x.members}
          decisions={a!.decisions}
          base={a!.base}
          hot={hot}
          onSettle={(id, d) => onSettle(x.members, id, d)}
          onDecide={onDecide}
          onDismissAll={onDismissAll}
          onHover={hoverLine}
          onShow={showLine}
        />
      );
    const o = x.members[0];
    return (
      <ObjectionCard
        key={x.key}
        o={o}
        decision={a!.decisions[o.id]}
        base={a!.base}
        hot={hot}
        hideHead={inGroup && o.severity === null}
        others={inspect ? 0 : othersOn(x)}
        onOthers={() => x.line && selectLine(x.line)}
        onDecide={(d) => onDecide(o.id, d)}
        onHover={hoverLine}
        onShow={showLine}
      />
    );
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
      if (e.key === "Escape" && confirm) {
        closeConfirm();
        return;
      }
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
      // « g » ne garde que ce qui se garde d'un geste : jamais « Je confirme », jamais une option de conflit.
      const act = { g: "keep", e: "dismiss", m: "edit" }[e.key];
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

  /** Ouvrir la confirmation en ligne (relancer, supprimer) : le focus y va, Échap la ferme et le rend. */
  const openConfirm = (what: "relaunch" | "delete" | "apply") => {
    confirmFrom.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setConfirm(what);
  };
  const closeConfirm = () => {
    setConfirm(null);
    confirmFrom.current?.focus();
  };
  useEffect(() => {
    if (confirm) confirmBox.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, [confirm]);

  const offer = load?.offer;
  const status = a ? statusLine(a) : null;
  const battle = useMemo(() => (a && a.juryStatus === "done" ? battleOf(a) : []), [a]);
  const wanted = a?.scope === "base" ? targetsSummary(a.targets) : load?.targetsNow ? targetsSummary(load.targetsNow) : "";
  /** Aller à une Objection depuis l'ordre de bataille : son bac, sa carte, sa ligne. */
  const goTo = (objectionId: string, line: string | null) => {
    const item = items.find((x) => x.members.some((m) => m.id === objectionId));
    if (!item) return;
    setJudge(null);
    setInspect(null);
    setTray(itemTray(item));
    if (line) showLine(line);
    window.requestAnimationFrame(() => {
      const card = document.querySelector<HTMLElement>(`[data-card~="${objectionId}"]`);
      card?.scrollIntoView({ block: "nearest", behavior: reduced() ? "auto" : "smooth" });
      card?.focus();
    });
  };
  const pdfStale = Boolean(a?.pdfAt && a.pdfDigest !== digest);
  // La Demande en plus appartient à une passe lue (et comptée) : jamais sans jury.
  const canAsk = Boolean(a && !demo && a.juryStatus === "done" && a.requestCount < MAX_REQUESTS && a.requestStatus !== "queued");
  const shown: AdaptedLine[] = useMemo(() => (view === "base" && a ? a.base.map((l) => ({ ...l, change: null })) : version), [view, a, version]);
  // Le Crible compte aussi les Lignes déplacées (ce que l'application changera vraiment).
  const changedCount = a && onBase ? changedLines(a).length : version.filter((l) => l.change).length + removed.length;
  const inspectItems = inspect && inspect !== "header" ? items.filter((x) => x.line === inspect) : [];
  const pdfBar = (className: string) =>
    a && onBase ? (
      <ApplyBar
        className={className}
        decided={progress.decided}
        total={progress.total}
        changes={changedCount}
        appliedAt={a.appliedAt}
        revision={load?.revision ?? null}
        busy={busy === "apply"}
        onApply={() => openConfirm("apply")}
        onRevert={() => void revert()}
      />
    ) : a ? (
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
            <h1>{onBase ? "Le jury sur ton CV" : "Adapter mon CV à cette offre"}</h1>
            {onBase ? (
              <p className="dash-sub">{wanted ? `Contre tes cibles : ${wanted}` : "Sans cibles dites : le jury lit ton CV pour les postes qu'il décrit."}</p>
            ) : offer ? (
              <p className="dash-sub">
                {offer.title}
                <span className="sep" aria-hidden="true">·</span>
                {offer.company}
              </p>
            ) : null}
          </div>
          {a && !demo ? (
            <div className="cv-toolbar">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => openConfirm("relaunch")} disabled={busy !== null || a.juryStatus === "queued"}>
                Relancer le jury
              </button>
              {onBase ? null : (
                <button type="button" className="btn btn-subtle btn-sm cv-danger" onClick={() => openConfirm("delete")} disabled={busy !== null}>
                  <Icon name="trash" size={14} />
                  Supprimer cette adaptation
                </button>
              )}
            </div>
          ) : null}
        </header>
        {demo ? <p className="cv-demo">Démonstration : un CV fictif, rien n&apos;est enregistré.</p> : null}

        {confirm ? (
          <div
            ref={confirmBox}
            className="cvj-confirm"
            role="alertdialog"
            aria-label={confirm === "relaunch" ? "Relancer le jury" : confirm === "apply" ? "Appliquer à mon CV de base" : "Supprimer cette adaptation"}
            aria-describedby="cvj-confirm-text"
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                closeConfirm();
              }
            }}
          >
            <p id="cvj-confirm-text">
              {confirm === "relaunch"
                ? `Relancer efface les corrections et décisions de ce jury, et repart de ton CV de base actuel.${onBase && load?.revision && !load.revision.revertedAt ? ` L'application du ${dateFr(load.revision.createdAt)} reste annulable.` : ""}`
                : confirm === "apply"
                  ? `Appliquer ces corrections à ton CV de base ? ${changedCount} ligne${changedCount > 1 ? "s" : ""} change${changedCount > 1 ? "nt" : ""} ; une ligne retirée passe « hors du CV actuel » avec sa fiche. Tu pourras annuler.`
                  : "Le copilote reprendra ton CV de base pour cette offre."}
            </p>
            <div className="jc-acts is-end">
              <button type="button" className="btn btn-ghost btn-sm" onClick={closeConfirm}>
                Annuler
              </button>
              <button
                type="button"
                className={`btn btn-sm ${confirm === "delete" ? "btn-ghost cvj-danger" : "btn-primary"}`}
                onClick={() => void (confirm === "relaunch" ? startJury() : confirm === "apply" ? apply() : remove())}
                disabled={busy !== null}
              >
                {confirm === "relaunch" ? "Relancer" : confirm === "apply" ? "Appliquer à mon CV de base" : "Supprimer"}
              </button>
            </div>
          </div>
        ) : null}

        {!load && !loadError ? (
          <div className="cvj-sk" aria-busy="true" aria-label="Chargement">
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
              <p>
                {onBase ? "Ils lisent ton CV de base contre ce que tu vises et cherchent une raison de te rejeter." : "Ils lisent ton CV de base contre cette offre et cherchent une raison de te rejeter."} Chaque objection vise une ligne et propose une correction ; tu la gardes, la modifies ou l&apos;écartes. Rien n&apos;est changé sans toi, et rien n&apos;est inventé : une correction qui ajouterait un chiffre ou une compétence sans preuve est mise de côté.
              </p>
              {onBase ? (
                <p className="cv-hint">
                  {wanted ? `Tes cibles : ${wanted}.` : "Tu n'as pas encore dit ce que tu vises : le jury lira ton CV pour les postes qu'il décrit."}{" "}
                  <Link className="cv-back" href="/reglages">
                    {wanted ? "Les changer dans Réglages" : "Ajoute tes cibles dans Réglages"}
                  </Link>
                </p>
              ) : null}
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
              </div>
            ) : null}
            {load!.baseChanged ? (
              <div className="cvj-status is-warn" role="status">
                <Icon name="flag" size={14} />
                <p>{BASE_CHANGED}</p>
                {a.juryStatus !== "queued" && !demo ? (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => openConfirm("relaunch")} disabled={busy !== null}>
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
                      {onBase ? "Après corrections" : "Version adaptée"}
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
                        : `${changedCount} ligne${changedCount > 1 ? "s" : ""} changée${changedCount > 1 ? "s" : ""}, surlignée${changedCount > 1 ? "s" : ""}. ${onBase ? "C'est ce que deviendra ton CV de base, si tu l'appliques." : "C'est ce que le PDF montrera."}`}
                  </p>
                </div>
                <Paper lines={shown} header={onBase ? undefined : shownHeader(a)} marks={marks} hot={hover ?? pinned} selected={inspect} flash={flash} showChanges={view === "adapted"} onSelect={selectLine} />
                {view === "adapted" && removedTop.length ? (
                  <div className="cvj-removed">
                    <h3>Retirées de la version adaptée</h3>
                    <ul>
                      {removedTop.map((l) => (
                        <li key={l.id}>
                          <del>
                            {quote(l.text, 90)}
                            {removed.some((r) => r.parentId === l.id) ? " (et ses puces)" : ""}
                          </del>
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
                  {inspect || items.length === 0 ? null : (
                    <div className="seg jp-order" role="group" aria-label="Ordre des objections">
                      <button type="button" className={order === "judge" ? "on" : ""} aria-pressed={order === "judge"} onClick={() => setOrder("judge")}>
                        Par juge
                      </button>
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
                      {inspectItems.length ? <ol className="jp-list">{inspectItems.map((x) => renderItem(x))}</ol> : <p className="jp-empty">Le jury n&apos;a rien relevé sur cette ligne.</p>}
                    </LineInspector>
                  ) : (
                    <>
                      {items.length ? (
                        <div className="jp-trays" role="tablist" aria-label="Bacs" onKeyDown={tabKeys}>
                          {(
                            [
                              ["decide", "Corrections"],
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
                      <div id="jp-list" role={items.length ? "tabpanel" : undefined} aria-labelledby={items.length ? `jp-tray-${tray}` : undefined}>
                        {tray !== "decide" ? (
                          <p className="jp-tray-hint">
                            {tray === "confirm"
                              ? "Ces corrections ajoutent un mot que rien dans tes sources ne prouve. Garde-les seulement si c'est vrai : « Je confirme » en fait ta parole."
                              : "Le jury a raison, mais rien dans tes sources ne permet de corriger sans inventer. Si c'est vrai, écris-le dans Mon CV, ou corrige la ligne toi-même."}
                          </p>
                        ) : null}
                        {tray === "decide" && (requested.length || a.requestStatus === "queued") ? (
                          <div className="jp-group">
                            <h3 className="jp-group-title">Ta demande{a.request ? <span className="jp-request"> : « {quote(a.request, 80)} »</span> : null}</h3>
                            {a.requestStatus === "queued" ? <div className="sk jp-sk" aria-hidden="true" /> : null}
                            <ol className="jp-list">{requested.map((x) => renderItem(x, true))}</ol>
                          </div>
                        ) : null}
                        {a.juryStatus === "queued" ? (
                          <div className="jp-wait" aria-hidden="true">
                            <div className="sk jp-sk" />
                            <div className="sk jp-sk" />
                            <div className="sk jp-sk" />
                          </div>
                        ) : juried.length && order === "judge" && !judge ? (
                          JUDGES.map((j) => {
                            const mine = juried.filter((x) => firstJudge(x) === j);
                            // Une objection fondue a UNE carte, sous son premier Juge ; les autres la rappellent avec LEUR raison.
                            const also = juried.filter((x) => firstJudge(x) !== j && x.members.some((m) => m.judges.includes(j)));
                            if (mine.length === 0 && also.length === 0) return null;
                            const v = verdicts.find((x) => x.judge === j);
                            return (
                              <div key={j} className="jp-group jp-judge">
                                <h3 className="jp-group-title">
                                  {JUDGE_LABEL[j]}
                                  {v?.said ? <span className="jp-said"> : {v.said}</span> : null}
                                </h3>
                                {mine.length ? <ol className="jp-list">{mine.map((x) => renderItem(x))}</ol> : null}
                                {also.length ? (
                                  <ul className="jp-also" aria-label={`${JUDGE_LABEL[j]} le dit aussi`}>
                                    {also.map((x) => {
                                      const o = x.members.find((m) => m.judges.includes(j)) ?? x.members[0];
                                      const said = o.reasons.find((r) => r.judge === j);
                                      const sev = said?.severity ?? o.severity;
                                      const line = o.line ? a.base.find((l) => l.id === o.line) : undefined;
                                      return (
                                        <li key={x.key}>
                                          <button type="button" className="jp-also-btn" onClick={() => goTo(o.id, o.line)}>
                                            <span className="jp-also-what">
                                              {sev ? <span className="jb-sev" data-sev={sev}>{SEVERITY_LABEL[sev]}</span> : null}
                                              Aussi : {line ? `« ${quote(line.text, 60)} »` : "tout le CV"}
                                            </span>
                                            {said ? <span className="jp-also-why">{said.reason}</span> : null}
                                            <span className="sr-only">, carte sous {JUDGE_LABEL[firstJudge(x) ?? j]}</span>
                                          </button>
                                        </li>
                                      );
                                    })}
                                  </ul>
                                ) : null}
                              </div>
                            );
                          })
                        ) : juried.length ? (
                          <ol className="jp-list">{juried.map((x) => renderItem(x))}</ol>
                        ) : (
                          <p className="jp-empty">
                            {a.juryStatus !== "done"
                              ? "Pas d'objection sur cette passe. Choisis une ligne dans le CV pour la corriger à la main : le PDF se génère quand même."
                              : all.length === 0
                                ? "Aucun des trois ne trouve de raison de te rejeter sur cette offre. Tu peux générer le PDF tel quel, ou choisir une ligne du CV pour la retoucher."
                                : judge && counts[tray] === 0
                                  ? `${JUDGE_LABEL[judge]} : rien dans ce bac.`
                                  : tray === "decide"
                                    ? "Rien d'autre à décider ici."
                                    : "Rien dans ce bac."}
                          </p>
                        )}
                      </div>
                      {tray === "decide" && a.juryStatus === "done" && !judge ? <BattleOrder steps={battle} scope={a.scope} base={a.base} onGo={goTo} /> : null}
                      {tray === "decide" && a.juryStatus === "done" ? (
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
                      {items.length ? (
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
