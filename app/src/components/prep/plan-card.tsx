"use client";

/**
 * Mon plan pour une entreprise (privé, migration 143) : des choses à travailler avec leur rythme,
 * une case par séance prévue cette semaine, ma progression, et un rappel avant les candidatures
 * de l'an prochain. Cocher une case = une séance aujourd'hui ; la décocher retire la dernière de
 * la semaine.
 */
import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { localToday } from "@/lib/company-process";
import { formatDateFull } from "@/lib/format";
import {
  addItemAction,
  addSessionAction,
  createPlanAction,
  deleteItemAction,
  deletePlanAction,
  deleteSessionAction,
  fetchCompanyPrep,
  setReminderAction,
} from "@/lib/prep/actions";
import type { Plan } from "@/lib/prep/db";
import { REMINDER_LEAD_DAYS, TEST_AFTER_OPENING_DAYS, daysInWords, weekProgress, weekStartOf, type Reminder } from "@/lib/prep/logic";
import { PREP_REMINDER_LEAD_DAYS } from "@/lib/todo";
import type { PlanSuggestion } from "@/lib/prep/types";
import { Icon } from "@/components/ui/icons";

const day = (iso: string) => formatDateFull(`${iso.slice(0, 10)}T12:00:00Z`);

function reminderReason(r: Reminder): string {
  const lead = daysInWords(REMINDER_LEAD_DAYS);
  if (r.basis === "official") return `${lead} avant l'ouverture officielle des candidatures (${day(r.from)})`;
  if (r.basis === "opening") return `un an après l'ouverture de l'offre de cette année (${day(r.from)}), moins ${lead}`;
  return `d'après la date de ton test (${day(r.from)}) : les candidatures ouvrent en général ${daysInWords(TEST_AFTER_OPENING_DAYS)} plus tôt`;
}

export function PlanCard({
  companyKey,
  companyName,
  initial,
  suggestions,
  reminder,
  available,
}: {
  companyKey: string;
  companyName: string;
  initial: Plan | null;
  suggestions: PlanSuggestion[];
  /** Le rappel proposé (calculé), ou null quand rien ne permet de le déduire. */
  reminder: Reminder | null;
  available: boolean;
}) {
  const [plan, setPlan] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const [perWeek, setPerWeek] = useState("1");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const today = localToday();
  const progress = useMemo(() => (plan ? weekProgress(plan.items, plan.sessions, today) : null), [plan, today]);

  async function reload() {
    const fresh = await fetchCompanyPrep(companyKey);
    setPlan(fresh.plan);
  }

  async function create() {
    setBusy(true);
    const res = await createPlanAction(companyKey, reminder?.date ?? null, suggestions);
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    setPlan(res.value);
  }

  async function check(itemId: string, on: boolean) {
    if (!plan) return;
    if (on) {
      const res = await addSessionAction(itemId, today);
      if (!res.ok) return toast.error(res.error);
      setPlan({ ...plan, sessions: [res.value, ...plan.sessions] });
      return;
    }
    const weekStart = weekStartOf(today);
    const last = plan.sessions.find((s) => s.itemId === itemId && s.doneOn >= weekStart);
    if (!last) return;
    setPlan({ ...plan, sessions: plan.sessions.filter((s) => s.id !== last.id) });
    const res = await deleteSessionAction(last.id);
    if (!res.ok) {
      toast.error(res.error);
      void reload();
    }
  }

  async function addItem(e: FormEvent) {
    e.preventDefault();
    if (!plan) return;
    const res = await addItemAction(plan.id, text, perWeek ? Number(perWeek) : null, plan.items.length);
    if (!res.ok) return toast.error(res.error);
    setText("");
    void reload();
  }

  async function removeItem(itemId: string) {
    if (!plan) return;
    const res = await deleteItemAction(itemId);
    if (!res.ok) return toast.error(res.error);
    setPlan({ ...plan, items: plan.items.filter((i) => i.id !== itemId), sessions: plan.sessions.filter((s) => s.itemId !== itemId) });
  }

  async function setReminder(value: string) {
    if (!plan) return;
    const remindOn = value || null;
    setPlan({ ...plan, remindOn });
    const res = await setReminderAction(plan.id, remindOn);
    if (!res.ok) toast.error(res.error);
  }

  async function removePlan() {
    if (!plan) return;
    if (!confirmDelete) return setConfirmDelete(true);
    const res = await deletePlanAction(plan.id);
    if (!res.ok) return toast.error(res.error);
    setPlan(null);
    setConfirmDelete(false);
  }

  return (
    <section className="dcard" aria-labelledby="plan-h">
      <div className="dcard-head">
        <Icon name="check" size={16} className="dcard-ico" />
        <h2 id="plan-h">Mon plan</h2>
        {progress ? (
          <span className="dcard-hint iv-push">
            Cette semaine : <b className="mono">{progress.done}</b> séance{progress.done > 1 ? "s" : ""} sur <b className="mono">{progress.target}</b>
          </span>
        ) : null}
      </div>

      {!available ? (
        <p className="dempty iv-dempty">La préparation n&apos;est pas encore disponible. Réessaie plus tard.</p>
      ) : !plan ? (
        <div className="iv-pad">
          <p className="prep-empty">Pas encore de plan pour {companyName}. Kairo te propose de quoi démarrer ; tu ajustes ensuite.</p>
          <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void create()}>
            Créer mon plan
          </button>
        </div>
      ) : (
        <>
          <div className="plan-reminder">
            <label htmlFor="plan-remind">Rappel</label>
            <input id="plan-remind" className="field-in" type="date" value={plan.remindOn ?? ""} onChange={(e) => void setReminder(e.target.value)} />
            {plan.remindOn && reminder && plan.remindOn === reminder.date ? (
              <p className="hint">Le {day(plan.remindOn)} : {reminderReason(reminder)}. Il apparaîtra dans « À faire » {daysInWords(PREP_REMINDER_LEAD_DAYS)} avant.</p>
            ) : plan.remindOn ? (
              <p className="hint">Le {day(plan.remindOn)}. Il apparaîtra dans « À faire » {daysInWords(PREP_REMINDER_LEAD_DAYS)} avant.</p>
            ) : reminder ? (
              <p className="hint">
                Pas de rappel.{" "}
                <button type="button" className="tlink-btn" onClick={() => void setReminder(reminder.date)}>
                  Le poser au {day(reminder.date)}
                </button>{" "}
                ({reminderReason(reminder)}).
              </p>
            ) : (
              <p className="hint">Pas de rappel : choisis une date.</p>
            )}
          </div>

          <ul className="plan-items">
            {plan.items.map((item) => {
              const p = progress?.items[item.id] ?? { done: 0, target: item.perWeek };
              const boxes = Math.max(item.perWeek ?? 0, p.done);
              return (
                <li key={item.id} className="plan-item">
                  <div className="plan-item-text">
                    <span>{item.text}</span>
                    <span className="hint">{item.perWeek ? `${item.perWeek} par semaine` : "sans rythme"}</span>
                  </div>
                  <div className="plan-boxes" role="group" aria-label={`Séances de la semaine : ${item.text}`}>
                    {Array.from({ length: boxes }, (_, n) => (
                      <input
                        key={n}
                        type="checkbox"
                        className="plan-box"
                        checked={n < p.done}
                        aria-label={`Séance ${n + 1}`}
                        onChange={(e) => void check(item.id, e.target.checked)}
                      />
                    ))}
                    {item.perWeek === null || p.done >= (item.perWeek ?? 0) ? (
                      <button type="button" className="btn btn-subtle btn-sm" onClick={() => void check(item.id, true)} aria-label={`Ajouter une séance : ${item.text}`}>
                        <Icon name="plus" size={13} />
                      </button>
                    ) : null}
                  </div>
                  <button type="button" className="btn btn-subtle btn-sm" onClick={() => void removeItem(item.id)} aria-label={`Retirer « ${item.text} »`}>
                    <Icon name="trash" size={13} />
                  </button>
                </li>
              );
            })}
          </ul>

          <form className="plan-add" onSubmit={addItem}>
            <input className="field-in" value={text} onChange={(e) => setText(e.target.value)} placeholder="Ajouter une chose à travailler" aria-label="Chose à travailler" maxLength={200} />
            <select className="field-in iv-select" value={perWeek} onChange={(e) => setPerWeek(e.target.value)} aria-label="Rythme">
              <option value="">sans rythme</option>
              {[1, 2, 3, 4, 5, 7].map((n) => <option key={n} value={String(n)}>{n} par semaine</option>)}
            </select>
            <button type="submit" className="btn btn-ghost btn-sm" disabled={!text.trim()}>Ajouter</button>
          </form>

          <div className="dcard-foot plan-foot">
            <span className="hint">{progress?.total ?? 0} séance{(progress?.total ?? 0) > 1 ? "s" : ""} depuis le début</span>
            <button type="button" className={`btn btn-sm ${confirmDelete ? "btn-ghost iv-danger" : "btn-subtle"}`} onClick={() => void removePlan()} onBlur={() => setConfirmDelete(false)}>
              {confirmDelete ? "Confirmer la suppression" : "Supprimer le plan"}
            </button>
          </div>
          {confirmDelete ? <p className="iv-danger-note plan-danger">Ton plan et tes séances seront supprimés.</p> : null}
        </>
      )}
    </section>
  );
}
