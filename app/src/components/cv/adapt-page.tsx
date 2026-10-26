"use client";

/**
 * « Mon CV » adapté à une offre : le Jury (Filtre ATS, Recruteur, Manager technique) lit le CV
 * de base contre l'offre ; la personne décide de chaque Correction (rien n'est appliqué sans
 * elle), ajoute sa Demande en plus, corrige à la main, voit la Version adaptée et compose le
 * PDF que le copilote joindra à cette candidature. À gauche la relecture, à droite l'aperçu
 * (dessous sur un écran étroit). Textes : docs/cv-jury/COPY.md.
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Icon } from "@/components/ui/icons";
import { cvPdfLink } from "@/lib/cv/actions";
import {
  adaptedVersion,
  contactsOf,
  decide,
  digestOf,
  effectiveCorrections,
  groupsOf,
  isText,
  JUDGES,
  MAX_REQUESTS,
  readyToKeep,
  stillUnsourced,
  type Adaptation,
  type AdaptedLine,
  type BaseLine,
  type Correction,
  type Decision,
  type GroupKey,
  type Header,
  type Judge,
  type ManualCorrection,
  type Objection,
} from "@/lib/cv/adapt";
import { composePdfAction, deleteAdaptationAction, loadAdaptation, pdfLinkAction, requestMoreAction, saveChoicesAction, saveHeaderAction, startJuryAction, type AdaptLoad } from "@/lib/cv/adapt-actions";
import { firstLine } from "@/lib/cv/sheet";
import { splitCv } from "@/lib/cv/split";
import { readPdf } from "./read-pdf";
import "@/styles/cv.css";

const JUDGE_LABEL: Record<Judge, string> = { ats: "Filtre ATS", recruiter: "Recruteur, 10 secondes", manager: "Manager technique", request: "Ta demande" };
const JUDGE_ROLE: Record<Exclude<Judge, "request">, string> = {
  ats: "Les mots-clés de l'offre, les intitulés, les dates.",
  recruiter: "Ce qu'il voit d'abord, ce qui le fait passer au suivant.",
  manager: "Ce qu'il creusera en entretien.",
};
const GROUP_TITLE: Record<GroupKey, string> = { request: "Ta demande", blocking: "Bloquant", important: "Important", minor: "Mineur", notes: "Sans correction possible" };
const GROUP_HINT: Partial<Record<GroupKey, string>> = {
  blocking: "Te ferait rejeter.",
  notes: "Le jury a raison, mais rien dans tes sources ne permet de corriger sans inventer.",
};
const ACTION_LABEL: Record<Correction["action"], string> = { rewrite: "Reformuler", clarify: "Préciser", move: "Déplacer", remove: "Retirer" };
const CHANGE_LABEL: Record<NonNullable<AdaptedLine["change"]>, string> = { rewrite: "reformulée", clarify: "précisée", move: "déplacée" };
const POLL_MS = 4000;
const POLL_FOR_MS = 10 * 60_000;

const quote = (text: string, max = 90): string => {
  const one = firstLine(text).replace(/\s+/g, " ").trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
};
const dateFr = (iso: string | null): string => (iso ? new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long" }) : "le mois prochain");
const newId = (): string => `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

function droppedText(o: Objection): string {
  const terms = o.dropped?.terms.map((t) => `« ${t} »`).join(", ") ?? "";
  switch (o.dropped?.why) {
    case "number":
      return `La correction ajoutait ${terms}, qu'aucune source ne donne.`;
    case "skill":
      return `La correction ajoutait ${terms} à tes compétences, sans preuve dans ton CV.`;
    case "link":
      return "La correction ajoutait un lien qui n'est pas dans ton CV.";
    case "grade":
      return "La correction touchait à une note scolaire : Kairo ne la réécrit jamais.";
    case "move":
      return "Le déplacement proposé sortait la ligne de sa rubrique.";
    case "contact":
      return "La correction ajoutait une coordonnée : elles ne vont que dans l'en-tête du PDF.";
    default:
      return "";
  }
}

function moveText(c: Extract<Correction, { action: "move" }>, line: BaseLine | undefined, base: BaseLine[]): string {
  const anchor = base.find((b) => b.id === (c.before ?? c.after));
  if (!anchor) return "Déplacer cette ligne.";
  if (c.scope === "section") return `Toute la rubrique ${line?.section ?? ""} ${c.before ? "avant" : "après"} ${anchor.section ?? ""}.`;
  return `${c.before ? "Avant" : "Après"} « ${quote(anchor.text, 70)} ».`;
}

/** Une Objection et sa Correction, avec ses trois gestes. */
function ObjectionItem({ o, decision, base, onDecide }: { o: Objection; decision: Decision | undefined; base: BaseLine[]; onDecide: (d: Decision | null) => void }) {
  const line = base.find((b) => b.id === o.line);
  const c = o.correction;
  const toConfirm = isText(c) && c.unsourced.length > 0;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const startEdit = () => {
    setDraft(decision?.text ?? (isText(c) ? c.text : line?.text ?? ""));
    setEditing(true);
  };
  // Garder le texte du Juge par « Modifier » ne contourne pas « Je confirme » (revue du 21/10).
  const remaining = editing ? stillUnsourced(o, draft) : [];
  const state = !decision ? "open" : decision.choice === "dismiss" ? "dismissed" : decision.choice === "edit" ? "edited" : readyToKeep(o, decision) ? "kept" : "open";
  const judges = o.judges.filter((j) => j !== "request");
  return (
    <li className="cvj-obj" data-state={state}>
      <p className="cv-crumb">
        {o.severity ? <span className={`cv-badge cvj-sev is-${o.severity}`}>{GROUP_TITLE[o.severity]}</span> : null}
        {judges.length ? judges.map((j) => JUDGE_LABEL[j]).join(" · ") : null}
      </p>
      {line ? <p className="cvj-line">Ta ligne : « {quote(line.text, 140)} »</p> : <p className="cvj-line">Tout le CV</p>}
      <ul className="cvj-reasons">
        {o.reasons.map((r, i) => (
          <li key={i} className="cv-prose">
            {o.reasons.length > 1 ? <span className="cv-kind">{JUDGE_LABEL[r.judge]} : </span> : null}
            {r.reason}
          </li>
        ))}
      </ul>
      {c ? (
        <div className="cvj-fix">
          <span className="cv-kind">{ACTION_LABEL[c.action]}</span>
          {isText(c) ? <p className="cv-prose">{decision?.choice === "edit" ? decision.text : c.text}</p> : null}
          {c.action === "move" ? <p className="cv-prose">{moveText(c, line, base)}</p> : null}
          {c.action === "remove" ? <p className="cv-prose">Retirer cette ligne{line && line.kind !== "bullet" && base.some((b) => b.parentId === line.id) ? " et ses puces" : ""}.</p> : null}
          {toConfirm && decision?.choice !== "edit" ? (
            <p className="cv-marks">
              <span className="cv-badge cv-badge-confirm">À confirmer</span>
              <span className="cv-why">Mots absents de tes sources : {c.unsourced.join(", ")}.</span>
            </p>
          ) : null}
          {isText(c) && Object.keys(c.from).length ? (
            <p className="cv-src">Repris de ton CV, de tes notes ou de ta demande : {Object.keys(c.from).join(", ")}.</p>
          ) : null}
        </div>
      ) : o.dropped ? (
        <p className="cv-hint cvj-dropped">
          {droppedText(o)} Si c&apos;est vrai, écris-le dans la fiche de la ligne (Mon CV), ou modifie la ligne toi-même.
        </p>
      ) : null}
      {editing ? (
        <div className="cv-edit">
          <label className="cv-field">
            <span>Ta version de la ligne</span>
            <textarea className="field-in cv-text" rows={3} value={draft} autoFocus onChange={(e) => setDraft(e.currentTarget.value)} />
          </label>
          {remaining.length ? (
            <p className="cv-marks">
              <span className="cv-badge cv-badge-confirm">À confirmer</span>
              <span className="cv-why">Toujours absents de tes sources : {remaining.join(", ")}.</span>
            </p>
          ) : null}
          <div className="cv-edit-foot">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>
              Annuler
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!draft.trim()}
              title={remaining.length ? "Tu affirmes que c'est vrai : ta version devient la tienne." : undefined}
              onClick={() => {
                onDecide({ choice: "edit", text: draft.trim(), ...(remaining.length ? { confirmed: true } : {}) });
                setEditing(false);
              }}
            >
              {remaining.length ? "Je confirme ma version" : "Garder ma version"}
            </button>
          </div>
        </div>
      ) : c && o.line ? (
        <div className="cv-acts cvj-acts">
          {state === "open" ? (
            <>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onDecide(toConfirm ? { choice: "keep", confirmed: true } : { choice: "keep" })} title={toConfirm ? "Tu affirmes que c'est vrai : la correction devient la tienne." : undefined}>
                <Icon name="check" size={14} />
                {toConfirm ? "Je confirme" : "Garder"}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={startEdit}>
                <Icon name="pen" size={14} />
                Modifier
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onDecide({ choice: "dismiss" })}>
                <Icon name="x" size={14} />
                Écarter
              </button>
            </>
          ) : (
            <>
              <span className="cvj-decided" role="status">
                {state === "kept" ? "Gardée" : state === "edited" ? "Ta version est gardée" : decision?.replacedBy ? "Remplacée par une autre correction de cette ligne" : "Écartée"}
              </span>
              {state === "edited" ? (
                <button type="button" className="btn btn-ghost btn-sm" onClick={startEdit}>
                  Modifier
                </button>
              ) : null}
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onDecide(null)}>
                Annuler
              </button>
            </>
          )}
        </div>
      ) : null}
    </li>
  );
}

/** Les frères d'une Ligne dans la Version adaptée (puces d'une entrée, entrées d'une rubrique). */
function siblings(version: AdaptedLine[], line: AdaptedLine): AdaptedLine[] {
  return line.kind === "bullet" ? version.filter((l) => l.kind === "bullet" && l.parentId === line.parentId) : version.filter((l) => l.kind !== "bullet" && l.section === line.section);
}

function Preview({ version, removed, onManual, onRestore, manualLines }: { version: AdaptedLine[]; removed: BaseLine[]; onManual: (m: ManualCorrection) => void; onRestore: (lineId: string) => void; manualLines: Set<string> }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  let section: string | null | undefined;
  return (
    <>
      <ol className="cvj-preview">
        {version.map((l) => {
          const showSection = l.section !== section;
          section = l.section;
          const sibs = siblings(version, l);
          const at = sibs.findIndex((s) => s.id === l.id);
          return (
            <li key={l.id} className={`cvj-pline${l.kind === "bullet" ? " is-bullet" : ""}${l.kind !== "bullet" && l.kind !== "skills" ? " is-entry" : ""}`}>
              {showSection && l.section ? <p className="cvj-psection">{l.section}</p> : null}
              {editing === l.id ? (
                <div className="cv-edit">
                  <textarea className="field-in cv-text" rows={2} value={draft} autoFocus aria-label="Texte de la ligne" onChange={(e) => setDraft(e.currentTarget.value)} />
                  <div className="cv-edit-foot">
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(null)}>
                      Annuler
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={!draft.trim()}
                      onClick={() => {
                        onManual({ id: newId(), line: l.id, correction: { action: "rewrite", text: draft.trim(), unsourced: [], from: {} } });
                        setEditing(null);
                      }}
                    >
                      Enregistrer
                    </button>
                  </div>
                </div>
              ) : (
                <div className="cvj-prow">
                  <p className="cvj-ptext">
                    {l.text}
                    {l.change ? <span className="cvj-change">{CHANGE_LABEL[l.change]}</span> : null}
                  </p>
                  <div className="cvj-ptools">
                    <button type="button" className="iconbtn" aria-label={`Modifier la ligne « ${quote(l.text, 40)} »`} title="Modifier la ligne" onClick={() => (setDraft(l.text), setEditing(l.id))}>
                      <Icon name="pen" size={14} />
                    </button>
                    <button type="button" className="iconbtn" aria-label="Monter" title="Monter" disabled={at <= 0} onClick={() => onManual({ id: newId(), line: l.id, correction: { action: "move", before: sibs[at - 1].id, after: null, scope: "line" } })}>
                      <Icon name="arrow" size={14} className="cv-up" />
                    </button>
                    <button type="button" className="iconbtn" aria-label="Descendre" title="Descendre" disabled={at < 0 || at >= sibs.length - 1} onClick={() => onManual({ id: newId(), line: l.id, correction: { action: "move", before: null, after: sibs[at + 1].id, scope: "line" } })}>
                      <Icon name="arrow" size={14} className="cvj-down" />
                    </button>
                    <button type="button" className="iconbtn cv-danger" aria-label="Retirer" title="Retirer" onClick={() => onManual({ id: newId(), line: l.id, correction: { action: "remove" } })}>
                      <Icon name="trash" size={14} />
                    </button>
                    {manualLines.has(l.id) ? (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => onRestore(l.id)}>
                        Annuler
                      </button>
                    ) : null}
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {removed.length ? (
        <div className="cvj-removed">
          <p className="cv-hint">Retirées de la version adaptée :</p>
          <ul>
            {removed.map((l) => (
              <li key={l.id}>
                <span>{quote(l.text, 80)}</span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => onRestore(l.id)}>
                  Remettre
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </>
  );
}

function statusLine(a: Adaptation, baseChanged: boolean): { text: string; tone: "wait" | "warn" | "idle" } | null {
  if (a.juryStatus === "queued") return { text: "Le jury lit ton CV. Compte une à deux minutes ; tu peux quitter la page, tout est gardé.", tone: "wait" };
  if (a.juryStatus === "quota") return { text: `Quota du mois atteint : pas de nouveau jury avant le ${dateFr(a.juryRetryAt)}. Tu peux corriger ton CV à la main et composer le PDF.`, tone: "warn" };
  if (a.juryStatus === "cap") return { text: "Le jury est en pause pour tout Kairo. Corrige ton CV à la main en attendant, le PDF se compose quand même.", tone: "warn" };
  if (a.juryStatus === "closed") return { text: "Le jury n'est pas ouvert sur ton compte pour l'instant. Corrige ton CV à la main, le PDF se compose quand même.", tone: "warn" };
  if (a.juryStatus === "error") return { text: "Le jury n'a pas pu lire ton CV. Relance-le ; si ça recommence, corrige à la main.", tone: "warn" };
  if (baseChanged) return { text: "Ton CV de base a changé depuis ce jury. Relance-le pour repartir de la version actuelle : tes décisions sur ce jury seront effacées.", tone: "warn" };
  return null;
}

export function AdaptPage({ opportunityId }: { opportunityId: string }) {
  const [load, setLoad] = useState<Extract<AdaptLoad, { ok: true }> | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [a, setA] = useState<Adaptation | null>(null);
  const [busy, setBusy] = useState<"jury" | "more" | "pdf" | "delete" | null>(null);
  const [request, setRequest] = useState("");
  const [confirm, setConfirm] = useState<"relaunch" | "delete" | null>(null);
  const [pdf, setPdf] = useState<{ url: string; digest: string } | null>(null);
  const [overflow, setOverflow] = useState<string | null>(null);
  const pollUntil = useRef(0);
  const demo = load?.mode === "demo";

  const refresh = useCallback(
    async (full: boolean) => {
      const got = await loadAdaptation(opportunityId);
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

  const applied = useMemo(() => (a ? effectiveCorrections(a) : []), [a]);
  const version = useMemo(() => (a ? adaptedVersion(a.base, applied) : []), [a, applied]);
  const removed = useMemo(() => (a ? a.base.filter((b) => !version.some((v) => v.id === b.id)) : []), [a, version]);
  const all = useMemo(() => (a ? [...a.objections, ...a.requestCorrections] : []), [a]);
  const groups = useMemo(() => (a ? groupsOf(a.objections, a.requestCorrections) : []), [a]);
  const manualLines = useMemo(() => new Set(a?.manual.map((m) => m.line) ?? []), [a]);
  const digest = useMemo(() => (a ? digestOf(version, a.header.name || a.header.contacts.length ? a.header : load?.headerDefault ?? a.header) : ""), [a, version, load]);

  const persist = async (next: Adaptation, before: Adaptation) => {
    setA(next);
    const res = await saveChoicesAction(next.id, next.decisions, next.manual);
    if (!res.ok) {
      setA(before);
      toast.error(res.error);
    }
  };
  const onDecide = (id: string, d: Decision | null) => {
    if (!a) return;
    const decisions = d ? decide(a.decisions, all, id, d) : Object.fromEntries(Object.entries(a.decisions).filter(([k]) => k !== id));
    void persist({ ...a, decisions }, a);
  };
  const onManual = (m: ManualCorrection) => {
    if (!a) return;
    void persist({ ...a, manual: [...a.manual, m] }, a);
  };
  const onRestore = (lineId: string) => {
    if (!a) return;
    // Remettre une ligne : tes corrections à la main sur elle s'en vont, ses retraits gardés redeviennent à décider.
    const decisions = Object.fromEntries(Object.entries(a.decisions).filter(([id]) => !all.some((o) => o.id === id && o.line === lineId && o.correction?.action === "remove")));
    void persist({ ...a, decisions, manual: a.manual.filter((m) => m.line !== lineId) }, a);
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
    setBusy("pdf");
    setOverflow(null);
    const header = shownHeader(a);
    const got = await composePdfAction(a.id, opportunityId, header, demo ? { decisions: a.decisions, manual: a.manual } : undefined);
    setBusy(null);
    if (!got.ok) {
      if (got.overflow) setOverflow(`${got.error} Retire une ligne ou deux (les moins utiles pour cette offre), puis recompose.`);
      else toast.error(got.error);
      return;
    }
    setPdf({ url: got.url, digest: got.digest });
    setA({ ...a, header, pdfAt: new Date().toISOString(), pdfDigest: got.digest });
    toast.success("PDF composé : une page.");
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

  // L'en-tête montré : celui de l'Adaptation, sinon celui du profil (pré-rempli, pas encore enregistré).
  const shownHeader = (x: Adaptation): Header => (x.header.name || x.header.contacts.length ? x.header : load?.headerDefault ?? x.header);
  const offer = load?.offer;
  const status = a && load ? statusLine(a, load.baseChanged) : null;
  const pdfStale = Boolean(a?.pdfAt && a.pdfDigest !== digest);
  // La Demande en plus appartient à une passe lue (et comptée) : jamais sans jury.
  const canAsk = Boolean(a && !demo && a.juryStatus === "done" && a.requestCount < MAX_REQUESTS && a.requestStatus !== "queued");
  const keptCount = applied.length;

  return (
    <div className="scroll">
      <main className="dash cv cvj">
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
              <button type="button" className="btn btn-ghost btn-sm cv-danger" onClick={() => setConfirm("delete")} disabled={busy !== null}>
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
            <div className="cv-edit-foot">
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
          <div className="dcard sk cv-sk" aria-busy="true" />
        ) : loadError ? (
          <p className="dempty" role="alert">
            {loadError}
          </p>
        ) : load!.mode === "closed" ? (
          <div className="dcard cv-empty-card">
            <p className="dempty">L&apos;adaptation du CV arrive bientôt sur ton compte.</p>
          </div>
        ) : !a ? (
          <section className="dcard cv-empty-card cvj-start" aria-labelledby="cvj-start">
            <h2 id="cvj-start" className="sr-only">Lancer le jury</h2>
            <p className="dempty">Trois juges lisent ton CV de base contre cette offre et cherchent une raison de te rejeter. Tu décides de chaque correction : rien n&apos;est changé sans toi.</p>
            <dl className="cvj-judges">
              {JUDGES.filter((j): j is Exclude<Judge, "request"> => j !== "request").map((j) => (
                <div key={j}>
                  <dt>{JUDGE_LABEL[j]}</dt>
                  <dd>{JUDGE_ROLE[j]}</dd>
                </div>
              ))}
            </dl>
            {load!.baseCount === 0 ? (
              <p className="cv-hint">
                Ton CV n&apos;est pas encore découpé. Enregistre-le dans{" "}
                <Link className="cv-back" href="/cv">
                  Mon CV
                </Link>
                , puis reviens ici.
              </p>
            ) : (
              <div className="cv-empty-acts">
                <button type="button" className="btn btn-primary btn-sm" onClick={() => void startJury()} disabled={busy !== null}>
                  {busy === "jury" ? "Lancement…" : "Lancer le jury"}
                </button>
                <p className="cv-hint">Kairo part de ton CV de base (les lignes de Mon CV), jamais d&apos;une version déjà adaptée.</p>
              </div>
            )}
          </section>
        ) : (
          <>
            {status ? (
              <p className={`cv-status${status.tone === "warn" ? " is-warn" : ""}`} role="status" aria-live="polite">
                <Icon name={status.tone === "wait" ? "clock" : "flag"} size={14} />
                {status.text}
              </p>
            ) : null}
            <div className="cv-board cvj-board">
              <section className="dcard cvj-review" aria-labelledby="cvj-review">
                <header className="dcard-head">
                  <h2 id="cvj-review">Ce que le jury relève</h2>
                </header>
                {a.juryStatus === "done" && all.length === 0 ? <p className="cv-hint cv-pad">Aucun des trois ne trouve de raison de te rejeter sur cette offre.</p> : null}
                {groups.map((g) => (
                  <div key={g.key} className="cvj-group">
                    <h3 className="cvj-group-title">
                      {GROUP_TITLE[g.key]} <span className="dim">{g.items.length}</span>
                    </h3>
                    {GROUP_HINT[g.key] ? <p className="cv-hint">{GROUP_HINT[g.key]}</p> : null}
                    <ol className="cvj-list">
                      {g.items.map((o) => (
                        <ObjectionItem key={o.id} o={o} decision={a.decisions[o.id]} base={a.base} onDecide={(d) => onDecide(o.id, d)} />
                      ))}
                    </ol>
                  </div>
                ))}
                <div className="cv-sec cvj-more">
                  <label className="cv-field" htmlFor="cvj-request">
                    <span className="cvj-more-label">Ce que je veux en plus</span>
                  </label>
                  <p className="cv-hint">Dis-le avec tes mots : « remonte ce projet », « mets Jan 2028 ». L&apos;IA en tire des corrections que tu décides ensuite. Ce que tu écris vaut source.</p>
                  <textarea id="cvj-request" className="field-in cv-text" rows={2} maxLength={2000} value={request} onChange={(e) => setRequest(e.currentTarget.value)} disabled={!canAsk} />
                  <div className="cvj-more-foot">
                    <span className="cv-hint">
                      {a.juryStatus !== "done"
                        ? "La demande suit un jury lu : hors quota, corrige à la main."
                        : a.requestStatus === "queued"
                          ? "L'IA lit ta demande…"
                          : a.requestCount >= MAX_REQUESTS
                            ? "Deux demandes par passe : relance le jury pour en faire une autre."
                            : `Encore ${MAX_REQUESTS - a.requestCount} demande${MAX_REQUESTS - a.requestCount > 1 ? "s" : ""} avant de relancer le jury.`}
                      {a.requestStatus && a.requestStatus !== "queued" && a.requestStatus !== "done" ? " La dernière n'a pas pu être lue : corrige à la main." : ""}
                    </span>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => void sendRequest()} disabled={!canAsk || busy !== null || !request.trim()}>
                      {busy === "more" ? "Envoi…" : "Traduire en corrections"}
                    </button>
                  </div>
                </div>
              </section>

              <section className="dcard cvj-version" aria-labelledby="cvj-version">
                <header className="dcard-head">
                  <h2 id="cvj-version">Version adaptée</h2>
                </header>
                <p className="cv-hint cv-pad">
                  {keptCount === 0 ? "Aucune correction appliquée" : `${keptCount} correction${keptCount > 1 ? "s" : ""} appliquée${keptCount > 1 ? "s" : ""}`}. Ce que tu vois est ce que le PDF montrera.
                </p>
                <Preview version={version} removed={removed} manualLines={manualLines} onManual={onManual} onRestore={onRestore} />
                <HeaderFields key={a.id} header={shownHeader(a)} onSave={(h) => void saveHeader(h)} onFromCv={demo ? null : () => void readHeaderFromCv()} />
                <div className="cv-sheet-foot cvj-pdf">
                  <div className="cvj-pdf-text">
                    {overflow ? <p className="cv-status is-warn">{overflow}</p> : null}
                    {a.pdfAt && !pdfStale ? <p className="cv-hint">Le copilote joindra ce PDF à ta candidature à cette offre, à la place de ton CV.</p> : null}
                    {pdfStale ? <p className="cv-hint cvj-stale">Le PDF ne suit plus tes dernières décisions.</p> : null}
                  </div>
                  <div className="cv-toolbar">
                    {a.pdfAt ? (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => void download()}>
                        Télécharger le PDF
                      </button>
                    ) : null}
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => void compose()} disabled={busy !== null || version.length === 0}>
                      <Icon name="printer" size={14} />
                      {busy === "pdf" ? "Composition…" : a.pdfAt ? "Recomposer le PDF" : "Composer le PDF"}
                    </button>
                  </div>
                </div>
              </section>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

function HeaderFields({ header, onSave, onFromCv }: { header: Header; onSave: (h: Header) => void; onFromCv: (() => void) | null }) {
  const [name, setName] = useState(header.name);
  const [contacts, setContacts] = useState(header.contacts.join(" · "));
  useEffect(() => {
    setName(header.name);
    setContacts(header.contacts.join(" · "));
  }, [header]);
  const save = () => {
    const next = { name: name.trim(), contacts: contactsOf(contacts) };
    if (next.name !== header.name || next.contacts.join("·") !== header.contacts.join("·")) onSave(next);
  };
  return (
    <div className="cv-sec cvj-header">
      <div className="cv-sec-head">
        <h3>En-tête du PDF</h3>
        {onFromCv ? (
          <button type="button" className="btn btn-ghost btn-sm" onClick={onFromCv}>
            Reprendre l&apos;en-tête de mon CV
          </button>
        ) : null}
      </div>
      <p className="cv-hint">Ton nom et tes coordonnées ne partent jamais à l&apos;IA : ils ne servent qu&apos;au PDF.</p>
      <div className="cv-grid cvj-header-grid">
        <label className="cv-field">
          <span>Nom</span>
          <input className="field-in" value={name} maxLength={120} onChange={(e) => setName(e.currentTarget.value)} onBlur={save} autoComplete="name" />
        </label>
        <label className="cv-field">
          <span>Coordonnées, séparées par « · »</span>
          <input className="field-in" value={contacts} onChange={(e) => setContacts(e.currentTarget.value)} onBlur={save} />
        </label>
      </div>
    </div>
  );
}
