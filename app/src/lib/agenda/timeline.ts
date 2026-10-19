/**
 * Étapes de la timeline ↔ échéances (docs/adr/0001) — module pur.
 *
 * Une étape datée à venir saisie dans la fiche (test en ligne « à faire avant le », entretien
 * fixé) écrit AUSSI son échéance, clé `event:<étape>` — la même que la reprise de la 160. Une
 * étape lue dans un e-mail a son échéance écrite par le suivi des e-mails (clé `email:…`) :
 * rien ici. Sans la 160, l'agenda lit les mêmes étapes comme des échéances.
 */
import { KANBAN_ARCHIVED_STATUSES } from "../constants";
import { STEP_LABELS, type Step } from "../timeline";
import type { ApplicationEvent, ApplicationStatus } from "../types";
import type { Echeance, EcheanceDraft } from "./echeance";

const INTERVIEW_STEPS: Step[] = ["phone_screen", "tech_interview", "final_round"];

/** L'échéance d'une étape datée à venir, ou null (étape passée, sans date, ou lue dans un e-mail). */
export function echeanceOfStep(event: ApplicationEvent, company: string | null, today: string): EcheanceDraft | null {
  if (event.source === "email") return null;
  const step = event.step as Step;
  const test = step === "oa";
  const interview = INTERVIEW_STEPS.includes(step);
  const day = test ? (event.dueAt?.slice(0, 10) ?? null) : interview ? event.occurredAt.slice(0, 10) : null;
  if (!day || day < today) return null;
  return {
    kind: test ? "test" : "interview",
    title: STEP_LABELS[step],
    company: company?.trim() || null,
    applicationId: event.applicationId,
    timing: test ? "before" : "at",
    precision: "day",
    dueDay: day,
    dueAt: null,
    durationMin: null,
    planDay: null,
    platform: null,
    language: null,
    link: event.link && /^https?:\/\/\S+$/i.test(event.link) ? event.link : null,
    note: event.note?.trim() ? event.note.trim().slice(0, 500) : null,
    source: "manual",
    sourceKey: `event:${event.id}`,
    quote: null,
  };
}

/** Sans la 160 : les rendez-vous à venir de la timeline des candidatures vivantes, en échéances. */
export function echeancesFromTimeline(input: {
  events: Record<string, ApplicationEvent[]>;
  applications: { id: string; opportunityId: string; status: ApplicationStatus }[];
  companyOf: (opportunityId: string) => string | null;
  today: string;
}): Echeance[] {
  const out: Echeance[] = [];
  for (const a of input.applications) {
    if (KANBAN_ARCHIVED_STATUSES.includes(a.status)) continue;
    for (const ev of input.events[a.id] ?? []) {
      const draft = echeanceOfStep({ ...ev, source: "manual" }, input.companyOf(a.opportunityId), input.today);
      if (draft) out.push({ ...draft, id: draft.sourceKey ?? ev.id, doneAt: null, createdAt: ev.createdAt });
    }
  }
  return out.sort((x, y) => (x.dueDay ?? "").localeCompare(y.dueDay ?? ""));
}
