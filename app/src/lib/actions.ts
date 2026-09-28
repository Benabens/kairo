/**
 * Actions de la fiche (épure du 28/09) : UNE action principale déduite de l'étape de la
 * timeline (#61), au plus une secondaire visible, le reste dans « Plus ». Logique pure.
 */
import { dossierSummary, isGreenhouse } from "./dossier";
import { currentStepOf, type Step } from "./timeline";
import type { Application, ApplicationEvent, Opportunity } from "./types";

export type ActionId =
  | "wishlist"
  | "ignore"
  | "prepare"
  | "applied"
  | "applied_elsewhere"
  | "complete"
  | "validate"
  | "note_step"
  | "archive"
  | "abandon_dossier"
  | "link_network";

export const ACTION_LABELS: Record<ActionId, string> = {
  wishlist: "Ajouter à la Wishlist",
  ignore: "Ignorer",
  prepare: "Préparer la candidature",
  applied: "J'ai postulé",
  applied_elsewhere: "J'ai déjà postulé",
  complete: "Compléter le dossier",
  validate: "Valider le dossier",
  note_step: "Noter la suite",
  archive: "Archiver",
  abandon_dossier: "Abandonner le dossier",
  link_network: "Lier à une organisation du Réseau",
};

export interface FicheActions {
  primary: ActionId | null;
  secondary: ActionId | null;
  more: ActionId[];
}

const AFTER_SEND: Step[] = ["sent", "followed_up", "replied", "oa", "phone_screen", "tech_interview", "final_round", "offer"];
const CLOSED: Step[] = ["rejected", "ghosted", "ignored"];

export function ficheActions(
  opp: Pick<Opportunity, "source" | "url">,
  app: Application | null,
  events: ApplicationEvent[],
  { canLinkNetwork }: { canLinkNetwork: boolean },
): FicheActions {
  const link: ActionId[] = canLinkNetwork ? ["link_network"] : [];
  const greenhouse = isGreenhouse(opp);
  if (!app) {
    return {
      primary: "wishlist",
      secondary: "ignore",
      more: [...(greenhouse ? (["prepare"] as ActionId[]) : []), "applied_elsewhere", ...link],
    };
  }
  const step = currentStepOf(app, events);
  const summary = dossierSummary(app);
  let primary: ActionId | null = null;
  if (step === "wishlist") primary = greenhouse && !app.applyStatus ? "prepare" : "applied";
  else if (step === "prep_drafted" || step === "prep_needs_human")
    primary = summary && summary.issues.length ? "complete" : "applied";
  else if (step === "prep_ready") primary = summary?.canValidate ? "validate" : "complete";
  else if (AFTER_SEND.includes(step)) primary = "note_step";
  const more: ActionId[] = [];
  const beforeSend = step === "wishlist" || step.startsWith("prep_");
  if (beforeSend && primary !== "applied") more.push("applied");
  if (step === "wishlist" && greenhouse && primary !== "prepare" && !app.applyStatus) more.push("prepare");
  if (!CLOSED.includes(step)) more.push("archive");
  if (app.applyStatus && app.applyStatus !== "submitted") more.push("abandon_dossier");
  more.push(...link);
  return { primary, secondary: null, more };
}
