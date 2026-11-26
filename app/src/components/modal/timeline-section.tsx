"use client";

/**
 * « Parcours » d'une candidature : la prochaine action, la timeline des étapes datées,
 * et UN bouton « Ajouter une étape » qui déplie les choix (OA reçu, entretien fixé le…,
 * réponse, refus, offre, relance). Le kanban se déduit de l'étape (lib/timeline.ts) —
 * aucun second tracker. L'étape courante est dans la colonne méta de la fiche.
 */
import { venueOf } from "@/lib/user";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useAppState, useAppStore } from "@/lib/store";
import { POST_SEND_STEPS, STEP_LABELS, currentStepOf, fmtDay, nextActionFor, stepLabelFor, type Step } from "@/lib/timeline";
import type { Application, Opportunity } from "@/lib/types";
import { formatRelative } from "@/lib/format";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { KIND_LABEL } from "@/lib/agenda/echeance";
import { ACCOUNT_TIME_ZONE } from "@/components/agenda/use-agenda";

const ECH_DAY = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const ECH_TIME = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: ACCOUNT_TIME_ZONE });
import { canUndo, READING_LABEL, type MailRow } from "@/lib/mail";
import { undoMailAction } from "@/lib/mail-actions";
import { TEST_DONE_STEP } from "@/lib/interviews/outcome";
import { read } from "@/lib/read";

const SOURCE_LABEL = { manual: "", runner: "par Kairo", email: "lu dans un e-mail", copilot: "avec le copilote" } as const;

export function TimelineSection({
  opp,
  app,
  pickerOpen,
  onPickerOpen,
}: {
  opp: Opportunity;
  app: Application;
  pickerOpen: boolean;
  onPickerOpen: (open: boolean) => void;
}) {
  const state = useAppState();
  const store = useAppStore();
  const events = state.events[app.id] ?? [];
  const step = currentStepOf(app, events);
  const today = new Date().toISOString().slice(0, 10);
  const next = nextActionFor(app, events, today, venueOf(state));
  const [adding, setAdding] = useState<Step | null>(null);
  const [date, setDate] = useState(today);
  const [due, setDue] = useState("");
  const [note, setNote] = useState("");
  const [link, setLink] = useState("");

  const sorted = [...events].sort((a, b) => (b.occurredAt + b.createdAt).localeCompare(a.occurredAt + a.createdAt));
  // Ses échéances ouvertes (160) : ce qui reste à faire pour cette candidature, et quand.
  const upcoming = (state.echeances ?? [])
    .filter((e) => e.applicationId === app.id && !e.doneAt)
    .sort((a, b) => (a.dueDay ?? "9").localeCompare(b.dueDay ?? "9"));
  // Étapes posées par un message de recruteur (155) : leur citation, et « Annuler ».
  const mailEventIds = events.filter((e) => e.source === "email").map((e) => e.id).join(",");
  const [mail, setMail] = useState<Record<string, MailRow>>({});
  useEffect(() => {
    if (!mailEventIds) return;
    let live = true;
    read("mail-for-events", mailEventIds.split(",")).then(
      (rows) => live && setMail(Object.fromEntries(rows.filter((r) => r.eventId).map((r) => [r.eventId!, r]))),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [mailEventIds]);

  // Jamais « Relancer » quand un refus reçu par e-mail attend sa validation (28/10) : la fiche
  // mène au Courrier à la place.
  const relance = next !== null && /relancer/i.test(next.label);
  const [refusal, setRefusal] = useState<{ for: string; pending: boolean } | null>(null);
  useEffect(() => {
    if (!relance) return;
    let live = true;
    read("pending-rejection", app.id).then(
      (pending) => live && setRefusal({ for: app.id, pending }),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [relance, app.id]);
  const refusalWaits = relance && refusal?.for === app.id && refusal.pending;

  const pathname = usePathname();
  const router = useRouter();
  async function undoFromMail(row: MailRow) {
    const r = await undoMailAction(row.id, row.createdApplication);
    if (!r.ok) {
      toast.error(`Impossible d'annuler : ${r.error}`);
      return;
    }
    await store.adoptMailEffect(r);
    if (r.removed) {
      // La candidature trouvée dans les e-mails (176) quitte le Pipeline : la fiche n'a plus d'objet.
      toast.success(`Candidature retirée du Pipeline · ${opp.company}`);
      if (pathname?.startsWith("/offres/")) router.push("/pipeline");
      return;
    }
    toast.success(
      row.createdApplication
        ? `Étape annulée · ${opp.company} : la carte reste, tu l'avais modifiée`
        : `${READING_LABEL[row.reading]} annulé · ${opp.company}`,
    );
  }
  const choices: Step[] = step === "wishlist" || step.startsWith("prep_") ? ["sent"] : POST_SEND_STEPS;

  function submit() {
    if (!adding) return;
    store.addEvent(opp.id, adding, {
      occurredAt: `${date}T12:00:00.000Z`,
      dueAt: due ? `${due}T00:00:00.000Z` : null,
      note,
      link,
    });
    toast(`${STEP_LABELS[adding]} · ${opp.company}`);
    setAdding(null);
    onPickerOpen(false);
    setNote("");
    setLink("");
    setDue("");
  }

  return (
    <div className="m-sect tl-sect" id="parcours">
      <h3>Parcours</h3>
      {refusalWaits ? (
        <p className="tl-next">
          <span className="dim">Prochaine action :</span> valider le refus reçu par e-mail
          <Link className="btn btn-ghost btn-sm" href="/courrier">Courrier</Link>
        </p>
      ) : next ? (
        <p className="tl-next">
          <span className="dim">Prochaine action :</span> {next.label}
          {next.dueAt ? <span className="dim"> · {fmtDay(next.dueAt)}</span> : null}
          {next.resume === "link" && next.link ? (
            <a className="btn btn-ghost btn-sm" href={next.link} target="_blank" rel="noreferrer">Ouvrir</a>
          ) : null}
        </p>
      ) : null}
      {upcoming.length ? (
        <div className="tl-ech">
          <p className="dim">Échéances</p>
          <ul>
            {upcoming.map((e) => (
              <li key={e.id}>
                <span className="tl-ech-when">
                  {e.dueDay ? `${e.precision === "approx" ? "~" : ""}${ECH_DAY.format(new Date(`${e.dueDay}T12:00:00Z`))}` : "sans date"}
                  {e.dueAt ? ` ${e.timing === "before" ? "avant " : ""}${ECH_TIME.format(new Date(e.dueAt))}` : ""}
                </span>
                {e.title.toLowerCase().includes(KIND_LABEL[e.kind].split(" ")[0].toLowerCase()) ? e.title : `${KIND_LABEL[e.kind]} · ${e.title}`}
              </li>
            ))}
          </ul>
          <Link className="block-link" href="/echeances">
            Toutes les échéances
          </Link>
        </div>
      ) : null}
      <div className="timeline">
        {sorted.length === 0 ? (
          <div className="tl-event fresh"><b>{STEP_LABELS[step]}</b></div>
        ) : (
          sorted.map((e, i) => (
            <div key={e.id} className={`tl-event${i === 0 ? " fresh" : ""}`}>
              <b>{stepLabelFor(events, e)}{SOURCE_LABEL[e.source] ? <span className="dim"> · {SOURCE_LABEL[e.source]}</span> : null}</b>
              <time dateTime={e.occurredAt}>{formatRelative(e.occurredAt)}</time>
              {e.dueAt ? <p>Échéance : {fmtDay(e.dueAt)}</p> : null}
              {e.note ? <p>{e.note}</p> : null}
              {e.link ? <p><a href={e.link} target="_blank" rel="noreferrer">{e.link}</a></p> : null}
              {mail[e.id]?.createdApplication ? (
                <p className="dim">Candidature trouvée dans tes e-mails le {fmtDay(mail[e.id].receivedAt)} ({mail[e.id].senderDomain}).</p>
              ) : null}
              {mail[e.id]?.quote ? <blockquote className="r-quote">« {mail[e.id].quote} »</blockquote> : null}
              {mail[e.id] && canUndo(mail[e.id]) ? (
                <button type="button" className="btn btn-subtle btn-sm" onClick={() => void undoFromMail(mail[e.id])}>
                  Annuler
                </button>
              ) : null}
              {e.step === TEST_DONE_STEP ? (
                <button
                  type="button"
                  className="btn btn-subtle btn-sm"
                  onClick={() => {
                    store.removeTestDone(opp.id, e.id);
                    toast(`Étape retirée · ${opp.company} : le test redevient à passer`);
                  }}
                >
                  Retirer
                </button>
              ) : null}
            </div>
          ))
        )}
      </div>
      <div className="tl-add">
        {adding !== null ? (
          <form
            className="tl-form"
            onSubmit={(ev) => {
              ev.preventDefault();
              submit();
            }}
            onKeyDown={(ev) => {
              if (ev.key === "Escape") {
                ev.preventDefault();
                ev.stopPropagation();
                setAdding(null);
              }
            }}
          >
            <b>{adding === "sent" ? "Candidature envoyée" : STEP_LABELS[adding]}</b>
            <label>Date <input className="field-in" type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
            {adding === "oa" || adding === "offer" ? (
              <label>À faire avant le <input className="field-in" type="date" value={due} onChange={(e) => setDue(e.target.value)} /></label>
            ) : null}
            <label>Lien <input className="field-in" type="url" placeholder="https://…" value={link} onChange={(e) => setLink(e.target.value)} /></label>
            <label>Note <input className="field-in" type="text" placeholder="facultatif" value={note} onChange={(e) => setNote(e.target.value)} /></label>
            <div className="row">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAdding(null)}>Annuler</button>
              <button type="submit" className="btn btn-primary btn-sm">Ajouter</button>
            </div>
          </form>
        ) : pickerOpen ? (
          <div className="tl-quick" role="group" aria-label="Ajouter une étape">
            {choices.map((s) => (
              <button key={s} type="button" className="btn btn-ghost btn-sm" onClick={() => setAdding(s)}>
                {s === "sent" ? "Envoyée" : STEP_LABELS[s]}
              </button>
            ))}
            <button type="button" className="btn btn-subtle btn-sm" onClick={() => onPickerOpen(false)}>Fermer</button>
          </div>
        ) : (
          <button type="button" className="btn btn-subtle btn-sm tl-add-btn" onClick={() => onPickerOpen(true)}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
            Ajouter une étape
          </button>
        )}
      </div>
    </div>
  );
}
