/**
 * Actions de la fiche (épure du 28/09) : UNE action principale déduite de l'étape de la
 * timeline (#61), au plus une secondaire visible, le reste dans « Plus ». Logique pure.
 */
import { postingOf } from "./ats";
import { dossierSummary, dossierTarget, isGreenhouse } from "./dossier";
import { currentStepOf, type Step } from "./timeline";
import type { Application, ApplicationEvent, Opportunity } from "./types";

export type ActionId =
  | "wishlist"
  | "ignore"
  | "prepare"
  | "applied"
  | "applied_elsewhere"
  | "complete"
  | "show_local"
  | "validate"
  | "copy_dry_run"
  | "open_copilot"
  | "connect_copilot"
  | "cloud_dry_run"
  | "note_step"
  | "archive"
  | "abandon_dossier"
  | "link_network"
  | "find_contact";

export const ACTION_LABELS: Record<ActionId, string> = {
  wishlist: "Ajouter à la Wishlist",
  ignore: "Ignorer",
  prepare: "Préparer la candidature",
  applied: "J'ai postulé",
  applied_elsewhere: "J'ai déjà postulé",
  complete: "Compléter le dossier",
  show_local: "Voir ce qui manque",
  validate: "Valider le dossier",
  copy_dry_run: "Copier la commande de l'essai",
  open_copilot: "Candidater avec le copilote",
  connect_copilot: "Connecter l'extension",
  cloud_dry_run: "Lancer un essai à blanc",
  note_step: "Noter la suite",
  archive: "Archiver",
  abandon_dossier: "Abandonner le dossier",
  link_network: "Lier à une organisation du Réseau",
  find_contact: "Trouver un contact",
};

/** L'essai à blanc d'UN dossier, à lancer sur le Mac de Ben (jamais d'envoi : `--send` n'y est pas). */
export function dryRunCommand(applicationId: string): string {
  return `cd ~/Projects/kairo/scraper && uv run python apply_runner.py --application ${applicationId}`;
}

export interface FicheActions {
  primary: ActionId | null;
  secondary: ActionId | null;
  /** « Candidater avec le copilote » : un bouton à part, sous l'action principale. */
  copilot: boolean;
  more: ActionId[];
}

const AFTER_SEND: Step[] = ["sent", "followed_up", "replied", "oa", "oa_done", "phone_screen", "tech_interview", "final_round", "offer"];
const CLOSED: Step[] = ["rejected", "ghosted", "ignored"];
const INTERVIEW: Step[] = ["oa", "oa_done", "phone_screen", "tech_interview", "final_round"];

export function ficheActions(
  opp: Pick<Opportunity, "source" | "url">,
  app: Application | null,
  events: ApplicationEvent[],
  { canLinkNetwork, cloud = false }: { canLinkNetwork: boolean; /** Compte dont l'essai tourne dans le cloud (tout compte sauf le propriétaire). */ cloud?: boolean },
): FicheActions {
  const link: ActionId[] = canLinkNetwork ? ["link_network"] : [];
  const greenhouse = isGreenhouse(opp);
  // Copilote (décision de Ben du 12/10) : pour TOUT compte, sur toute offre qu'il sait
  // remplir, tant que rien n'est envoyé. L'extension remplit le formulaire dans le navigateur
  // de la personne, qui relit et envoie. Un bouton à part : l'action principale ne bouge pas.
  // Une plateforme que le copilote remplit (Greenhouse, Lever) — ou, en mode générique, toute
  // annonce qui a une adresse web sûre : la personne y va, confirme le site, il remplit ce qu'il reconnaît.
  const fillable = greenhouse || postingOf(opp.url) !== null || /^https:\/\//i.test(opp.url ?? "");
  if (!app) {
    return {
      primary: "wishlist",
      secondary: "ignore",
      copilot: fillable,
      more: [...(fillable ? (["connect_copilot"] as ActionId[]) : []), ...(greenhouse ? (["prepare"] as ActionId[]) : []), "applied_elsewhere", ...link, "find_contact"],
    };
  }
  const step = currentStepOf(app, events);
  const summary = dossierSummary(app, cloud ? "cloud" : "local");
  let primary: ActionId | null = null;
  if (step === "wishlist") primary = greenhouse && !app.applyStatus ? "prepare" : "applied";
  else if (step === "prep_drafted" || step === "prep_ready" || step === "prep_needs_human") {
    // Jamais de clic mort : l'action vise un champ précis, et dit si Ben peut le corriger ici.
    const target = summary ? dossierTarget(summary) : null;
    const settle: ActionId | null = target ? (target.mode === "edit" ? "complete" : "show_local") : null;
    if (step === "prep_ready") primary = summary?.canValidate ? "validate" : (settle ?? "applied");
    else if (step === "prep_drafted") primary = settle ?? (summary?.canValidate ? "validate" : "applied");
    else primary = settle ?? "applied";
  } else if (step === "prep_approved" && summary?.state === "validated") primary = cloud ? "cloud_dry_run" : "copy_dry_run";
  else if (AFTER_SEND.includes(step)) primary = "note_step";
  const more: ActionId[] = [];
  const beforeSend = step === "wishlist" || step.startsWith("prep_");
  const copilot = beforeSend && fillable;
  if (copilot) more.push("connect_copilot");
  if (beforeSend && primary !== "applied") more.push("applied");
  if (step === "wishlist" && greenhouse && primary !== "prepare" && !app.applyStatus) more.push("prepare");
  if (!CLOSED.includes(step)) more.push("archive");
  if (app.applyStatus && app.applyStatus !== "submitted") more.push("abandon_dossier");
  more.push(...link);
  // Réseau › Chemins : en entretien, écrire à quelqu'un de la maison se fait maintenant — visible ; sinon dans « Plus ».
  const interviewing = INTERVIEW.includes(step);
  if (!interviewing) more.push("find_contact");
  return { primary, secondary: interviewing ? "find_contact" : null, copilot, more };
}
