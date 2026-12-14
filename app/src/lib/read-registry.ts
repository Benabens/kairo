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
  fetchApplyLimits,
  fetchApplyStanding,
  fetchApplyStats,
  fetchBillingSummary,
  fetchDescription,
  fetchEligibility,
  fetchInboxView,
  fetchLaunchStats,
  fetchLinkableOrganizations,
  fetchLlmJob,
  fetchOfferContacts,
  fetchOfferExpiry,
  fetchOfficialForm,
  fetchPostingRules,
  fetchRepostulerOffers,
  fetchResearchFacts,
  fetchSentinelRuns,
  fetchSources,
  fetchTodaySlice,
  searchOpportunities,
} from "@/lib/data-actions";
import { fetchGmailState, fetchMailAttention, fetchMailForEvents, fetchPendingRejection, gmailConnectedAction } from "@/lib/mail-actions";
import { fetchConnectedApps, fetchMcpPreference } from "@/lib/oauth-grants-actions";
import { fetchCompanyPrep, fetchPrepReminders } from "@/lib/prep/actions";
import { listApplyJobs, loadApplyProfile } from "@/lib/apply-cloud-actions";
import { loadDocuments } from "@/lib/account-documents-actions";
import { loadCv, loadCvQueue, loadPrepAction } from "@/lib/cv/actions";
import { adaptationsListAction, adaptedOffersAction, loadJury, loadReview } from "@/lib/cv/adapt-actions";
import { loadThreadAction } from "@/lib/cv/chat-actions";
import { fetchLabContacts } from "@/lib/labs/actions";
import { fetchCaptureHistory, fetchContactDetail } from "@/lib/reseau/actions";
import { findCompanyPaths, loadChemins } from "@/lib/reseau/paths-actions";
import { captureUrlsAction, fetchReferencesAction } from "@/lib/interviews/actions";
import { firstOffers } from "@/app/bienvenue/actions";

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
  "cv-queue": loadCvQueue,
  "cv-review": loadReview,
  "cv-adaptations": adaptationsListAction,
  // Tour 2 (25/11) : les dernières lectures au montage encore en actions. Le cache des écrans
  // (lib/screen-cache.ts) prend chaque action pour une écriture et se vide : ouvrir le Pipeline (file
  // d'envoi) ou une fiche (historique, journal) le vidait à chaque fois.
  "search-offers": searchOpportunities,
  prep: loadPrepAction,
  "apply-standing": fetchApplyStanding,
  "apply-limits": fetchApplyLimits,
  "gmail-state": fetchGmailState,
  "gmail-connected": gmailConnectedAction,
  "official-form": fetchOfficialForm,
  "research-facts": fetchResearchFacts,
  "mail-for-events": fetchMailForEvents,
  "pending-rejection": fetchPendingRejection,
  documents: loadDocuments,
  "connected-apps": fetchConnectedApps,
  "posting-rules": fetchPostingRules,
  "adapted-offers": adaptedOffersAction,
  "linkable-organizations": fetchLinkableOrganizations,
  // En relève (toutes les quelques secondes tant qu'un travail tourne) : en action, chaque relève
  // vidait le cache des écrans.
  "llm-job": fetchLlmJob,
  "cv-jury": loadJury,
  "cv-thread": loadThreadAction,
  "lab-contacts": fetchLabContacts,
  "apply-jobs": listApplyJobs,
  "company-prep": fetchCompanyPrep,
  "capture-history": fetchCaptureHistory,
  chemins: loadChemins,
  sources: fetchSources,
  "contact-detail": fetchContactDetail,
  "company-paths": findCompanyPaths,
  "capture-urls": captureUrlsAction,
  // Relue tant qu'une Réponse de référence s'écrit (fiche d'un entretien).
  "interview-references": fetchReferencesAction,
  "first-offers": firstOffers,
} as const;

export type Reads = typeof READS;
export type ReadName = keyof Reads;

export function isReadName(name: string): name is ReadName {
  return Object.prototype.hasOwnProperty.call(READS, name);
}
