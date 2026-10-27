/**
 * Un entretien rattaché à une candidature — pur. Il devient une étape datée de sa timeline
 * (`application_event`, comme « Ajouter une étape » dans la fiche), et la carte passe en
 * colonne « Entretien » tant qu'elle n'est pas plus loin : une offre, un refus, une candidature
 * sans nouvelles ou écartée gardent leur colonne, l'étape s'ajoute seulement à l'historique.
 */
import { planStep, type StepContext, type StepPlan } from "../step-plan";
import { currentStepOf, type Step } from "../timeline";
import type { Application, ApplicationEvent, ApplicationStatus } from "../types";
import type { InterviewKind } from "./model";

const STEP_OF_KIND: Record<InterviewKind, Step> = {
  online_test: "oa",
  phone_screen: "phone_screen",
  technical: "tech_interview",
  behavioral: "tech_interview",
  case_study: "tech_interview",
  final_round: "final_round",
  other: "tech_interview",
};

export function stepOfKind(kind: InterviewKind): Step {
  return STEP_OF_KIND[kind];
}

/** Colonnes qu'un entretien ne fait jamais reculer. */
const SETTLED: readonly ApplicationStatus[] = ["offer", "rejected", "ghosted", "ignored"];

export interface LinkEffect {
  step: Step;
  occurredAt: string;
  note: string | null;
  /** Vrai : la carte passe à cette étape (colonne Entretien). Faux : l'étape ne fait qu'entrer dans l'historique. */
  moveCard: boolean;
}

/** `null` : la même étape est déjà notée ce jour-là, rien à ajouter. */
export function linkEffect(
  status: ApplicationStatus,
  events: readonly ApplicationEvent[],
  interview: { kind: InterviewKind; heldOn: string; title: string | null },
): LinkEffect | null {
  const step = stepOfKind(interview.kind);
  if (events.some((e) => e.step === step && e.occurredAt.slice(0, 10) === interview.heldOn)) return null;
  return {
    step,
    occurredAt: `${interview.heldOn}T12:00:00.000Z`,
    note: interview.title,
    moveCard: !SETTLED.includes(status),
  };
}

/**
 * L'étape que montre la carte une fois l'entretien rattaché : la sienne, ou celle d'AVANT quand
 * la carte est plus loin — sinon un entretien daté après un refus deviendrait l'étape courante.
 */
export function stepAfterLink(app: Application, eventsBefore: readonly ApplicationEvent[], effect: LinkEffect): Step {
  return effect.moveCard ? effect.step : currentStepOf(app, [...eventsBefore]);
}

export interface LinkPlan extends StepPlan {
  effect: LinkEffect;
}

/**
 * Tout ce que le rattachement écrit dans la candidature (`store.noteInterview`) : l'étape datée,
 * la carte recalculée, l'échéance d'un rendez-vous à venir. `null` : la même étape est déjà notée
 * ce jour-là, la candidature ne change pas (le lien de l'entretien, lui, s'écrit quand même).
 */
export function planLink(
  ctx: StepContext,
  interview: { kind: InterviewKind; heldOn: string; title: string | null },
  eventId: string,
): LinkPlan | null {
  const effect = linkEffect(ctx.app.status, ctx.events, interview);
  if (!effect) return null;
  const plan = planStep(
    ctx,
    effect.step,
    { occurredAt: effect.occurredAt, note: effect.note, currentStep: stepAfterLink(ctx.app, ctx.events, effect) },
    eventId,
  );
  return { ...plan, effect };
}
