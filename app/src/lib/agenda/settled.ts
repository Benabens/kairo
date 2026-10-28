/**
 * L'échéance d'une candidature déjà derrière elle (retour de Ben du 28/10 : « le truc en retard,
 * ça n'a pas de sens ») — module pur. Un test ou un entretien n'attend plus rien quand :
 * - la candidature est close (refus, sans nouvelles, ignorée) ou a reçu une offre ;
 * - pour un test : une étape plus loin (entretien, dernier tour, offre, refus) est notée après le
 *   dernier test de la candidature — le test est fait.
 * Rien d'autre n'est déduit (ni d'un nom, ni d'une ressemblance) ; pour le reste, la date passée
 * suffit (`isPast`, agenda.ts).
 */
import type { Step } from "../timeline";
import type { ApplicationEvent, ApplicationStatus } from "../types";
import type { EcheanceKind } from "./echeance";

const CLOSED: readonly ApplicationStatus[] = ["rejected", "ghosted", "ignored"];
const AFTER_TEST: readonly Step[] = ["phone_screen", "tech_interview", "final_round", "offer", "rejected"];

/** Pourquoi l'échéance est derrière (« Candidature close », « Étape suivante notée »…), ou null. */
export function settledReason(
  e: { kind: EcheanceKind },
  app: { status: ApplicationStatus } | null,
  events: readonly ApplicationEvent[],
): string | null {
  if (!app || (e.kind !== "test" && e.kind !== "interview")) return null;
  if (CLOSED.includes(app.status)) return "Candidature close";
  if (app.status === "offer") return "Offre reçue";
  if (e.kind !== "test") return null;
  let lastTest: string | null = null;
  for (const ev of events) if (ev.step === "oa" && (lastTest === null || ev.occurredAt > lastTest)) lastTest = ev.occurredAt;
  if (lastTest === null) return null;
  return events.some((ev) => (AFTER_TEST as readonly string[]).includes(ev.step) && ev.occurredAt > lastTest) ? "Étape suivante notée" : null;
}
