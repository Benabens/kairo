"use client";

/**
 * Le jury en tête de Mon CV (refonte du 02/11, demande de Ben) : ce qu'il est, en deux phrases et
 * trois juges, puis « Passer mon CV au crible du jury » (le Crible : sans offre, contre les Cibles)
 * et « Adapter à une offre » (le sélecteur, puis `/cv/offre/<offre>`). Dessous, l'état du dernier
 * Crible (en file, à décider, appliqué — et « Annuler l'application ») et les CV déjà adaptés.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Icon } from "@/components/ui/icons";
import { progressOf, revertMessage, targetsSummary, verdictsOf } from "@/lib/cv/adapt";
import { pdfLinkAction, revertRevisionAction, startJuryFor, type AdaptLoad } from "@/lib/cv/adapt-actions";
import { read, takeOnce } from "@/lib/read";
import type { AdaptedEntry } from "@/lib/cv/adapt-db";
import { JUDGE_LABEL, JUDGE_ROLE } from "./adapt/card";
import { OfferPicker } from "./offer-picker";

type Loaded = Extract<AdaptLoad, { ok: true }>;
const dayFr = (iso: string | null): string => (iso ? new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long" }) : "");
const JUDGES = ["ats", "recruiter", "manager"] as const;

/** Ce que dit le bloc du dernier Crible, en une phrase. */
function reviewLine(load: Loaded): string | null {
  const a = load.adaptation;
  if (!a) return null;
  const when = dayFr(a.juryAt ?? a.baseAt);
  if (a.juryStatus === "queued") return "Le jury lit ton CV : une à deux minutes. Tu peux rester ici, la page du jury te montrera le verdict.";
  if (a.juryStatus === "quota") return `Quota du mois atteint : pas de nouveau jury avant le ${dayFr(a.juryRetryAt) || "mois prochain"}.`;
  if (a.juryStatus !== "done") return "Le dernier jury n'a pas abouti : relance-le depuis sa page.";
  if (a.appliedAt && load.revision && !load.revision.revertedAt) return `Jury du ${when}, appliqué à ton CV le ${dayFr(load.revision.createdAt)}.`;
  if (load.baseChanged) return `Jury du ${when} : ton CV a changé depuis, relance-le pour qu'il lise la version actuelle.`;
  const p = progressOf(a);
  if (p.total === 0) return `Jury du ${when} : aucun des trois ne trouve de raison de te rejeter.`;
  const left = p.total - p.decided;
  return left > 0 ? `Jury du ${when} : ${left} correction${left > 1 ? "s" : ""} à décider.` : `Jury du ${when} : tout est décidé, il reste à l'appliquer à ton CV.`;
}

/** Lu par la page serveur dès la requête, comme les lignes (`useCv`) : pris une fois (`takeOnce`), puis on relit. */
export type JuryPreload = { review: Promise<AdaptLoad>; adaptations: Promise<AdaptedEntry[]> };

export function JuryBlock({ hasCv, demo, preload }: { hasCv: boolean; demo: boolean; preload?: JuryPreload }) {
  const router = useRouter();
  const [load, setLoad] = useState<Loaded | null>(null);
  const [adapted, setAdapted] = useState<AdaptedEntry[]>([]);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const first = useRef(preload);
  first.current = preload;

  const refresh = useCallback(async () => {
    // Bloc remonté (après un CV collé ou importé) : les promesses de la page sont déjà prises, on relit.
    const review = takeOnce(first.current?.review);
    const adaptations = takeOnce(first.current?.adaptations);
    const [reviewed, list] = await Promise.all([
      review ? review.catch(() => read("cv-review")) : read("cv-review"),
      adaptations ? adaptations.catch(() => read("cv-adaptations")) : read("cv-adaptations"),
    ]);
    if (reviewed.ok) setLoad(reviewed);
    setAdapted(list);
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const review = load?.adaptation ?? null;
  const open = load?.mode !== "closed";
  const line = load ? reviewLine(load) : null;
  // « Annuler » suit la Révision, pas le Crible : un jury relancé après une application la laisse annulable.
  const applied = Boolean(load?.revision && !load.revision.revertedAt);
  const wanted = load?.targetsNow ? targetsSummary(load.targetsNow) : "";

  const launch = async () => {
    if (review) return router.push("/cv/jury");
    setBusy(true);
    const got = await startJuryFor({ kind: "base" });
    setBusy(false);
    if (!got.ok) return void toast.error(got.error);
    router.push("/cv/jury");
  };

  const revert = async () => {
    if (!load?.revision) return;
    setBusy(true);
    const got = await revertRevisionAction(load.revision.id);
    setBusy(false);
    if (!got.ok) return void toast.error(got.error);
    toast.success(revertMessage(got.restored, got.kept));
    // Le CV a changé : la page se relit (les lignes, leurs repères).
    window.location.reload();
  };

  const openPdf = async (adaptationId: string) => {
    const got = await pdfLinkAction(adaptationId);
    if (!got.ok) return void toast.error(got.error);
    window.open(got.url, "_blank", "noopener");
  };

  const verdicts = review?.juryStatus === "done" && !applied ? verdictsOf(review).filter((v) => v.judge !== "request" && v.said) : [];

  return (
    <section className="cvb dcard" aria-labelledby="cvb-title">
      <div className="cvb-main">
        <div className="cvb-text">
          <h2 id="cvb-title">Le jury</h2>
          <p>
            Trois lecteurs cherchent une raison de rejeter ton CV. Chaque objection cite ta ligne, dit sa gravité et propose une correction. C&apos;est toi qui tranches : rien ne change sans toi.
          </p>
        </div>
        <ul className="cvb-judges" aria-label="Les trois juges">
          {JUDGES.map((j) => (
            <li key={j}>
              <span className="cvb-judge">{JUDGE_LABEL[j]}</span>
              <span className="cvb-role">{JUDGE_ROLE[j]}</span>
            </li>
          ))}
        </ul>
        <div className="cvb-acts">
          {open ? (
            <button type="button" className="btn btn-primary" onClick={() => void launch()} disabled={busy || (!hasCv && !review) || (demo && !review)}>
              <Icon name="zap" size={14} />
              {review ? (review.juryStatus === "queued" ? "Voir le jury" : "Reprendre le jury") : busy ? "Lancement…" : "Passer mon CV au crible du jury"}
            </button>
          ) : null}
          <button type="button" className="btn btn-ghost" onClick={() => setPicking(true)} disabled={!hasCv}>
            Adapter à une offre
          </button>
        </div>
      </div>
      <div className="cvb-state">
        {!open ? (
          <p>Le jury sur ton CV arrive bientôt sur ton compte. En attendant, adapte ton CV à une offre.</p>
        ) : line ? (
          <p role="status">
            {line}
            {applied ? (
              <>
                {" "}
                <button type="button" className="btn btn-text btn-sm" onClick={() => void revert()} disabled={busy}>
                  {review?.appliedAt ? "Annuler l'application" : `Annuler l'application du ${dayFr(load?.revision?.createdAt ?? null)}`}
                </button>
              </>
            ) : null}
          </p>
        ) : !hasCv ? (
          <p>Enregistre d&apos;abord ton CV ci-dessous : le jury lit tes lignes, jamais le PDF.</p>
        ) : (
          <p>
            Sans offre, le jury lit ton CV contre tes cibles{wanted ? ` : ${wanted}` : ""}.{" "}
            {wanted ? null : (
              <>
                Tu n&apos;en as pas encore dit :{" "}
                <Link className="cv-back" href="/reglages">
                  ajoute-les dans Réglages
                </Link>
                , ou lance-le quand même.{" "}
              </>
            )}
            Une passe compte une fiche de ton quota du mois.
          </p>
        )}
        {verdicts.length ? (
          <ul className="cvb-verdicts" aria-label="Le dernier verdict">
            {verdicts.map((v) => (
              <li key={v.judge}>
                <span className="cvb-judge">{JUDGE_LABEL[v.judge]}</span> {v.said}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {adapted.length ? (
        <div className="cvb-adapted">
          <h3>Tes CV adaptés</h3>
          <ul>
            {adapted.map((x) => (
              <li key={x.id}>
                <Link href={`/cv/offre/${x.opportunityId}`} className="cvb-offer">
                  <span className="cvb-offer-title">{x.title}</span>
                  {x.company ? <span className="cvb-offer-co"> · {x.company}</span> : null}
                </Link>
                <span className="cvb-offer-meta">{x.pdfAt ? `PDF du ${dayFr(x.pdfAt)}` : x.juryAt ? `Jury du ${dayFr(x.juryAt)}, pas encore de PDF` : "Jury en cours"}</span>
                {x.pdfAt ? (
                  <button type="button" className="btn btn-text btn-sm" onClick={() => void openPdf(x.id)} aria-label={`Ouvrir le PDF adapté à ${x.title}`}>
                    Ouvrir le PDF
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <OfferPicker open={picking} onClose={() => setPicking(false)} />
    </section>
  );
}
