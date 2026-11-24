/**
 * Les lectures que l'écran lance seul (au montage, ou en relève) passent par `POST /lecture/<nom>`
 * (`lib/read.ts`), plus par une action serveur. Chantier fluidité (24/11/2026) : Next 15 met les
 * actions d'une page en file ET, quand on clique un lien pendant que l'une d'elles est en vol, il
 * jette son résultat puis relit toute la page — le clic se perdait ou l'écran restait figé (prouvé
 * dans le routeur, docs/fluidite/RAPPORT.md). Une requête ordinaire ne touche pas au routeur : les
 * lectures partent en parallèle et un clic n'attend plus rien.
 *
 * Liste fermée : des LECTURES seulement (aucune écriture), les mêmes fonctions que les actions —
 * même session, mêmes contrôles (propriétaire, RLS), mêmes arguments validés par elles. Les gestes de
 * la personne (enregistrer, « Réessayer ») gardent leurs actions.
 *
 * Le résultat voyage en JSON (pas la sérialisation des actions) : une fonction ajoutée ici rend des
 * objets simples — pas de Date, Map, Set ni `undefined` porteur de sens.
 */
import "server-only";
import {
  fetchApplyStats,
  fetchBillingSummary,
  fetchDescription,
  fetchEligibility,
  fetchInboxView,
  fetchLaunchStats,
  fetchOfferContacts,
  fetchOfferExpiry,
  fetchRepostulerOffers,
  fetchSentinelRuns,
  fetchTodaySlice,
} from "@/lib/data-actions";
import { fetchMailAttention } from "@/lib/mail-actions";
import { fetchMcpPreference } from "@/lib/oauth-grants-actions";
import { fetchPrepReminders } from "@/lib/prep/actions";
import { loadApplyProfile } from "@/lib/apply-cloud-actions";
import { loadCv } from "@/lib/cv/actions";
import { adaptationsListAction, loadReview } from "@/lib/cv/adapt-actions";

export const READS = {
  "mail-attention": fetchMailAttention,
  // Au montage de toute page du shell : la pastille de quota (hors propriétaire) et les rappels de
  // préparation de la barre latérale. En actions, un clic pendant leur lecture relisait toute la page.
  "billing-summary": fetchBillingSummary,
  "prep-reminders": fetchPrepReminders,
  repostuler: fetchRepostulerOffers,
  "today-slice": fetchTodaySlice,
  "inbox-view": fetchInboxView,
  // À l'ouverture d'une fiche : quatre lectures qui, en actions, passaient l'une après l'autre (le
  // texte de l'annonce attendait les trois autres).
  description: fetchDescription,
  eligibility: fetchEligibility,
  "offer-contacts": fetchOfferContacts,
  "offer-expiry": fetchOfferExpiry,
  "apply-stats": fetchApplyStats,
  "launch-stats": fetchLaunchStats,
  "sentinel-runs": fetchSentinelRuns,
  "mcp-preference": fetchMcpPreference,
  "apply-profile": loadApplyProfile,
  cv: loadCv,
  "cv-review": loadReview,
  "cv-adaptations": adaptationsListAction,
} as const;

export type Reads = typeof READS;
export type ReadName = keyof Reads;

export function isReadName(name: string): name is ReadName {
  return Object.prototype.hasOwnProperty.call(READS, name);
}
