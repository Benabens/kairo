/**
 * Un test en ligne rattaché, noté comme passé — pur (cas réel du 29/10 : le test CodeSignal de
 * Susquehanna passé et rattaché, la carte affichait encore « Test en ligne à passer » et
 * l'échéance du mail d'invitation « Test en ligne 30/10 »).
 *
 * Quand un entretien de type « Test en ligne » rattaché à une candidature est derrière la personne
 * (`testIsBehind` : sa date est passée, ou son résultat n'est plus « en attente » — jamais quand il
 * est « annulé » : on ne sait pas ce qui le remplace), le rattachement et la fiche écrivent :
 * - une étape datée « Test en ligne passé » (`oa_done`) dans la timeline : la prochaine action
 *   devient « Attendre la suite », comme après un entretien ; sa note dit ce qui a été clos ;
 * - les échéances de TEST encore ouvertes de CETTE candidature connues avant le test (créées au plus
 *   tard le jour du test, à rendre ce jour-là ou après, ou sans date) : marquées faites (`done_at`),
 *   jamais supprimées. Plusieurs dates différentes = plusieurs tests possibles : aucune n'est close,
 *   la note le dit (Kairo ne choisit pas).
 * Rien d'autre : ni un autre type d'échéance, ni une autre candidature, ni une étape suivante devinée.
 *
 * Réversible : l'étape se retire depuis le parcours de la candidature (`planTestUndone` rouvre les
 * mêmes échéances) ; une échéance se rouvre seule dans Échéances. Une étape déjà notée ce jour-là
 * n'est jamais refaite (une échéance rouverte à la main ne se referme pas).
 */
import { dayIn, DEFAULT_TIME_ZONE, todayIn } from "../agenda/when";
import { planStep, type StepContext, type StepPlan } from "../step-plan";
import { currentStepOf, fmtDay, type Step } from "../timeline";
import type { ApplicationEvent } from "../types";
import { OUTCOME_LABELS, type InterviewKind, type Outcome } from "./model";

export const TEST_DONE_STEP: Step = "oa_done";

/** Les étapes qui viennent après un test : notées après lui, la carte n'y revient pas. */
const AFTER_TEST: readonly string[] = ["phone_screen", "tech_interview", "final_round", "offer", "rejected", "ghosted", "ignored"];

export interface TestInterview {
  kind: InterviewKind;
  /** AAAA-MM-JJ. */
  heldOn: string;
  outcome: Outcome;
  title: string | null;
  platform: string | null;
}

/** Ce que la règle lit d'une échéance de la candidature (`Echeance` de l'app, ligne du MCP). */
export interface EcheanceLike {
  id: string;
  kind: string;
  doneAt: string | null;
  /** Instant ISO. */
  createdAt: string;
  dueDay: string | null;
}

/** Le test est-il derrière la personne ? `today` = AAAA-MM-JJ dans le fuseau du compte. */
export function testIsBehind(i: Pick<TestInterview, "kind" | "heldOn" | "outcome">, today: string): boolean {
  if (i.kind !== "online_test" || i.outcome === "cancelled") return false;
  return i.outcome !== "pending" || i.heldOn < today;
}

/**
 * Les échéances de ce test parmi celles de la candidature : de type test, connues au plus tard le
 * jour du test, à rendre ce jour-là ou après (ou sans date). `open` : celles à clore (pas encore
 * faites) ; sinon celles à rouvrir (faites). Plusieurs dates différentes : `ambiguous`, aucune.
 */
export function echeancesOfTest<E extends EcheanceLike>(
  echeances: readonly E[],
  heldOn: string,
  open: boolean,
  tz: string = DEFAULT_TIME_ZONE,
): { matched: E[]; ambiguous: number } {
  const candidates = echeances.filter(
    (e) =>
      e.kind === "test" &&
      (e.doneAt === null) === open &&
      dayIn(e.createdAt, tz) <= heldOn &&
      (e.dueDay === null || e.dueDay >= heldOn),
  );
  const days = new Set(candidates.map((e) => e.dueDay ?? ""));
  return days.size > 1 ? { matched: [], ambiguous: candidates.length } : { matched: candidates, ambiguous: 0 };
}

/**
 * L'instant de l'étape : midi UTC du jour du test (comme une étape de la fiche), mais toujours APRÈS
 * le dernier test noté au plus tard ce jour-là (sinon « à passer » resterait l'étape courante) et
 * AVANT une étape plus loin notée ensuite (sinon le test passé la recouvrirait).
 */
function stepInstant(events: readonly ApplicationEvent[], heldOn: string): string {
  const dayEnd = Date.parse(`${heldOn}T23:59:59.999Z`);
  const tests = events.filter((e) => e.step === "oa" && Date.parse(e.occurredAt) <= dayEnd).map((e) => Date.parse(e.occurredAt));
  const lo = tests.length ? Math.max(...tests) : Number.NEGATIVE_INFINITY;
  const later = events.filter((e) => AFTER_TEST.includes(e.step) && Date.parse(e.occurredAt) > lo).map((e) => Date.parse(e.occurredAt));
  const hi = later.length ? Math.min(...later) : Number.POSITIVE_INFINITY;
  let t = Date.parse(`${heldOn}T12:00:00.000Z`);
  if (t <= lo) t = lo + 1000;
  if (t >= hi) t = Number.isFinite(lo) ? lo + Math.max(1, Math.floor((hi - lo) / 2)) : hi - 1000;
  return new Date(t).toISOString();
}

export interface TestDonePlan extends StepPlan {
  /** Les échéances de ce test à marquer faites (identifiants, jamais supprimées). */
  close: string[];
  /** Plusieurs tests possibles : combien d'échéances restent ouvertes, à cocher par la personne. */
  ambiguous: number;
}

/** La phrase de l'étape : le test, son résultat, ce qui a été clos. */
function noteOf(i: TestInterview, closed: readonly EcheanceLike[], ambiguous: number): string {
  const what = [i.title?.trim() || i.platform?.trim() || null, i.outcome !== "pending" ? OUTCOME_LABELS[i.outcome] : null].filter(Boolean).join(" · ");
  const days = [...new Set(closed.map((e) => e.dueDay))];
  const done =
    closed.length === 0
      ? ""
      : days.length === 1 && days[0]
        ? `Échéance du test du ${fmtDay(days[0])} marquée faite.`
        : `${closed.length > 1 ? `${closed.length} échéances` : "Échéance"} du test marquée${closed.length > 1 ? "s" : ""} faite${closed.length > 1 ? "s" : ""}.`;
  const left = ambiguous ? `${ambiguous} échéances de test ouvertes à des dates différentes : coche toi-même celle de ce test.` : "";
  return [what ? `${what}.` : "", done, left].filter(Boolean).join(" ");
}

/**
 * Ce que l'app écrit quand le test en ligne rattaché `interview` est derrière la personne. `null` :
 * rien à faire (pas un test, pas encore passé, annulé, ou « Test en ligne passé » déjà noté ce jour-là).
 * `echeances` : celles de CETTE candidature (le filtre est à l'appelant).
 */
export function planTestDone(
  ctx: StepContext,
  echeances: readonly EcheanceLike[],
  interview: TestInterview,
  eventId: string,
  tz: string = DEFAULT_TIME_ZONE,
): TestDonePlan | null {
  if (!testIsBehind(interview, todayIn(tz, new Date(ctx.now)))) return null;
  if (ctx.events.some((e) => e.step === TEST_DONE_STEP && e.occurredAt.slice(0, 10) === interview.heldOn)) return null;
  const { matched, ambiguous } = ctx.echeances ? echeancesOfTest(echeances, interview.heldOn, true, tz) : { matched: [], ambiguous: 0 };
  const occurredAt = stepInstant(ctx.events, interview.heldOn);
  // Une étape plus loin est déjà notée après ce test : celle-ci n'entre que dans l'historique.
  const beyond = ctx.events.some((e) => AFTER_TEST.includes(e.step) && Date.parse(e.occurredAt) > Date.parse(occurredAt));
  const plan = planStep(
    ctx,
    TEST_DONE_STEP,
    {
      occurredAt,
      note: noteOf(interview, matched, ambiguous) || null,
      currentStep: beyond ? currentStepOf(ctx.app, [...ctx.events]) : TEST_DONE_STEP,
    },
    eventId,
  );
  return { ...plan, close: matched.map((e) => e.id), ambiguous };
}

/** Ce que la personne lit après coup (toast de l'app, message du MCP). */
export function testDoneSummary(plan: Pick<TestDonePlan, "close" | "ambiguous">): string {
  const n = plan.close.length;
  return [
    "Test en ligne passé : la candidature attend la suite",
    n ? `, ${n > 1 ? `${n} échéances du test marquées faites` : "l'échéance du test est marquée faite"}` : "",
    plan.ambiguous ? ` ; ${plan.ambiguous} échéances de test restent ouvertes, coche celle de ce test dans Échéances` : "",
    ". Réversible depuis son parcours (Retirer).",
  ].join("");
}

/** Retirer l'étape « Test en ligne passé » : les échéances de ce test que la règle aurait closes, à rouvrir. */
export function planTestUndone(
  event: Pick<ApplicationEvent, "step" | "occurredAt">,
  echeances: readonly EcheanceLike[],
  tz: string = DEFAULT_TIME_ZONE,
): string[] {
  if (event.step !== TEST_DONE_STEP) return [];
  // Le jour du test, tel que l'étape l'a daté (midi UTC, `stepInstant`).
  return echeancesOfTest(echeances, event.occurredAt.slice(0, 10), false, tz).matched.map((e) => e.id);
}
