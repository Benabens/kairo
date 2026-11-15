"use client";

/**
 * Store client de session — optimistic UI par-dessus la photo initiale
 * fournie par le layout serveur (`data-server.ts`). Chaque mutation est
 * appliquée localement PUIS répercutée en base via les actions serveur de
 * `data-actions.ts` (no-op en mode mocks) : l'UI ne bloque jamais sur le réseau.
 *
 * Les écritures partent dans une file séquentielle : l'ordre est garanti
 * (une candidature est insérée avant sa première ligne de timeline) et un
 * échec ne casse pas la file — il est signalé par un toast.
 *
 * Les horodatages créés ici utilisent l'horloge de référence du jour
 * (referenceNowMs) → rendu déterministe ; en base, les timestamps réels
 * sont posés par Postgres (default now()).
 */
import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { offerNetworkCacheKey } from "./reseau/offer-network";
import type { BootstrapData, ManualAddResult, ManualOpportunityInput } from "./data";
import {
  addManualOpportunity as addManualOpportunityAction,
  deleteApplication as deleteApplicationAction,
  fetchDescription as fetchDescriptionAction,
  fetchEligibility as fetchEligibilityAction,
  saveActivity as saveActivityAction,
  enqueueLlmJob as enqueueLlmJobAction,
  fetchApplication as fetchApplicationAction,
  fetchLlmJob as fetchLlmJobAction,
  saveEvent as saveEventAction,
  deleteEvent as deleteEventAction,
  saveApplication as saveApplicationAction,
  saveProfile as saveProfileAction,
  savePipelinePrefs as savePipelinePrefsAction,
  saveCompanyProcess as saveCompanyProcessAction,
  removeCompanyProcess as removeCompanyProcessAction,
  saveCompanyReapply as saveCompanyReapplyAction,
  removeCompanyReapply as removeCompanyReapplyAction,
  saveCompanyTargets as saveCompanyTargetsAction,
  fetchCompanyAliasGroups as fetchCompanyAliasGroupsAction,
  fetchPostingRules as fetchPostingRulesAction,
  type ActionResult,
  fetchOfferContacts as fetchOfferContactsAction,
  fetchLinkableOrganizations as fetchLinkableOrganizationsAction,
  linkCompanyToOrganization as linkCompanyToOrganizationAction,
  removeCompanyAlias as removeCompanyAliasAction,
  saveEcheance as saveEcheanceAction,
  removeEcheance as removeEcheanceAction,
  saveLevier as saveLevierAction,
  removeLevier as removeLevierAction,
} from "./data-actions";
import type { Levier, LevierDraft } from "./leviers/levier";
import type { Echeance, EcheanceDraft } from "./agenda/echeance";
import { applyCloudEnabled as applyCloudEnabledAction, requestApplyJob as requestApplyJobAction } from "./apply-cloud-actions";
import { supabaseConfigured } from "./supabase";
import { referenceNowMs } from "./format";
import { APPLICATION_STATUS_LABELS, isRelevant, SPACE_IDS, tierOf } from "./constants";
import { relevantCount, type InboxCounts } from "./inbox-view";
import type { PipelinePrefs } from "./pipeline-board";
import type { CompanyProcess } from "./company-process";
import type { CompanyTarget } from "./targets";
import { buildHistoryIndex, type CompanyReapply, type HistoryEntry, type HistoryIndex, type InterviewTrace, type PostingRule } from "./company-history";
import type { OfferExpiry } from "./offer-health";
import { FOUND_SOURCE, type FoundMark } from "./mail";
import type { MailEffect } from "./mail-actions";
import { dossierHash, isClosedSensitive, statusFor, withBenValue } from "./dossier";
import type { Step } from "./timeline";
import { deriveApplication, planStep, type StepContext, type StepPlan } from "./step-plan";
import { planLink } from "./interviews/link";
import type { InterviewKind } from "./interviews/model";
import { planTestDone, planTestUndone, TEST_DONE_STEP, type TestDonePlan, type TestInterview } from "./interviews/outcome";
import type {
  Activity,
  Application,
  ApplicationEvent,
  Dossier,
  DossierField,
  ApplicationStatus,
  LlmJob,
  Opportunity,
  OpportunityWithApplication,
  Profile,
  ScrapeRun,
  Space,
  OfferContact,
  LinkableOrganization,
} from "./types";
import { NO_APPLY } from "./types";
import { venueOf, type SessionUser } from "./user";

/**
 * Boîte d'un espace telle que la base l'a comptée : effectifs par palier, et les
 * offres qui avaient une candidature à cet instant. Ce qui a été trié depuis s'en
 * déduit (`selectInboxDelta`) — les compteurs bougent sans relire la base.
 */
export interface InboxBase {
  counts: InboxCounts;
  tracked: Record<string, true>;
}

export interface AppState {
  /**
   * Offres CONNUES de la session — pas le catalogue : les cartes du kanban au
   * chargement, puis les lignes que les écrans ont affichées (`absorb` : fenêtre
   * de l'Inbox, échéances d'Aujourd'hui, résultats ⌘K, offres du Réseau). C'est
   * ce qui permet d'ouvrir une fiche ou de trier une ligne.
   */
  opportunities: Record<string, Opportunity>;
  /** Effectifs de la boîte par espace (badge de la sidebar, chapeau d'Aujourd'hui, paliers). */
  inbox: Record<Space, InboxBase>;
  /** opportunityId -> candidature. Absent = encore dans l'inbox. */
  applications: Record<string, Application>;
  /** applicationId -> events, du plus récent au plus ancien. */
  activities: Record<string, Activity[]>;
  /** Étapes de la timeline par candidature (id de candidature → étapes, plus récente d'abord). */
  events: Record<string, ApplicationEvent[]>;
  /** Fiche ouverte par « Reprendre » : la section à mettre en avant. */
  resumeFocus: "dossier" | "runner" | "history" | null;
  runs: ScrapeRun[];
  /** Jobs LLM récents (file `llm_job`) : état de la re-notation dans Réglages. */
  llmJobs: LlmJob[];
  profile: Profile;
  /** Réglages du tableau du Pipeline : limites d'en-cours, colonnes repliées, couloirs. */
  pipelinePrefs: PipelinePrefs;
  /** Entreprises où le compte est déjà en process (126) : badge de l'Inbox, file, copilote. */
  companyProcesses: CompanyProcess[];
  /** Organisations du Réseau à plusieurs noms (150) : l'historique par entreprise les réunit. */
  companyAliasGroups: string[][];
  /** Délais de recandidature notés par le compte (150). */
  companyReapplies: CompanyReapply[];
  /** Entreprises cibles du compte (175), rêves d'abord : Réglages, la fiche. */
  companyTargets: CompanyTarget[];
  /** false : la migration 175 n'est pas là. */
  targetsAvailable: boolean;
  /** Entretiens notés (142), sans contenu : l'historique par entreprise les lit. */
  interviewTraces: InterviewTrace[];
  /**
   * Ce que les annonces énoncent sur la recandidature (151), par offre : les offres suivies au
   * chargement, puis celles que la fiche ouvre. Une offre lue sans rien : absente.
   */
  postingRules: Record<string, PostingRule>;
  /**
   * Échéances du compte (160) : page Échéances et agenda d'Aujourd'hui (docs/adr/0001).
   * null = la table n'existe pas encore : l'agenda lit alors les étapes datées de la timeline.
   */
  echeances: Echeance[] | null;
  /**
   * Leviers du compte (185) : page Leviers, et leurs échéances dans l'agenda (lues là où elles
   * vivent, docs/adr/0001). null = la table n'existe pas encore.
   */
  leviers: Levier[] | null;
  /** Offres suivies dont l'annonce est retirée (125), lues au chargement : badge du Pipeline. */
  offerExpiries: Record<string, OfferExpiry>;
  /** Candidatures trouvées dans les e-mails (176), par candidature : marque de la carte et de la fiche. */
  foundMail: Record<string, FoundMark>;
  /** Session affichée dans le pied de la sidebar (email, nom éventuel). */
  user: SessionUser;
  /**
   * Compte du propriétaire (réponse de la base au chargement). Sert à ne pas PROPOSER une
   * fonction réservée à Ben — lancer un scan, son journal ; la garde réelle est côté serveur.
   */
  owner: boolean;
  lastVisitAt: string;
  scanning: boolean;
  /** Opportunité ouverte dans le drawer détail (null = fermé). */
  drawerId: string | null;
  /** « Ton réseau ici » : cache par entreprise, chargé à l'ouverture d'une fiche. */
  offerNetwork: OfferNetworkState;
}

export interface OfferNetworkState {
  /** null = jamais interrogé ; false = rapprochement indisponible : rien à afficher. */
  available: boolean | null;
  /** offerNetworkCacheKey(company) → contacts connus (liste vide = aucun alias ne correspond). */
  contacts: Record<string, OfferContact[]>;
  /** Organisations du Réseau de Ben (chargées à la demande pour « Lier à une organisation »). */
  organizations: LinkableOrganization[] | null;
}

function nowIso(): string {
  return new Date(referenceNowMs()).toISOString();
}

/** Délai avant la seconde (et dernière) tentative d'écriture. */
const RETRY_DELAY_MS = 1500;
/** Relectures d'un job suivi (`followJob`) : serrées au début, deux minutes en tout. */
const JOB_FOLLOW_DELAYS_MS = [2000, 2000, 3000, 3000, 5000, 5000, 10000, 10000, 10000, 10000, 15000, 15000, 15000, 15000];

/** Une action serveur RENVOIE son échec : on le relève pour la file d'écriture. */
async function run(result: Promise<ActionResult>): Promise<void> {
  const r = await result;
  if (!r.ok) throw new Error(r.error);
}

/** Quoi défaire et rejouer quand une écriture échoue définitivement. */
interface Recovery {
  /** Libellé humain de la modification (toast d'erreur). */
  label: string;
  /** Rollback de la mutation optimiste — no-op si l'état a bougé depuis. */
  undo: () => void;
  /** Rejoue la mutation puis l'écriture (bouton « Réessayer »). */
  retry: () => void;
}

/** UUID v4 : ids générés côté client, insérés tels quels en base (PK uuid). */
function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  // crypto.randomUUID exige un contexte sécurisé (https / localhost) ; en http
  // LAN on fabrique un v4 valide — les PK uuid de la base le refuseraient sinon.
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export class AppStore {
  private state: AppState;
  private listeners = new Set<() => void>();
  /** Derniers réglages du tableau que la base a gardés (là où revient une écriture en échec). */
  private pipelinePrefsSaved: PipelinePrefs;

  constructor(initial: BootstrapData) {
    this.state = {
      opportunities: Object.fromEntries(
        initial.opportunities.map((o) => [o.id, o]),
      ),
      applications: Object.fromEntries(
        initial.applications.map((a) => [a.opportunityId, a]),
      ),
      events: (initial.events ?? []).reduce<Record<string, ApplicationEvent[]>>((acc, e) => {
        (acc[e.applicationId] ??= []).push(e);
        return acc;
      }, {}),
      resumeFocus: null,
      activities: initial.activities.reduce<Record<string, Activity[]>>(
        (acc, act) => {
          (acc[act.applicationId] ??= []).push(act);
          return acc;
        },
        {},
      ),
      inbox: Object.fromEntries(
        SPACE_IDS.map((s) => [
          s,
          { counts: initial.inboxCounts[s], tracked: Object.fromEntries(initial.applications.map((a) => [a.opportunityId, true])) },
        ]),
      ) as Record<Space, InboxBase>,
      runs: initial.runs,
      llmJobs: initial.llmJobs,
      profile: initial.profile,
      pipelinePrefs: initial.pipelinePrefs,
      companyProcesses: initial.companyProcesses ?? [],
      companyAliasGroups: initial.companyAliasGroups ?? [],
      companyReapplies: initial.companyReapplies ?? [],
      companyTargets: initial.companyTargets ?? [],
      targetsAvailable: initial.targetsAvailable ?? true,
      interviewTraces: initial.interviewTraces ?? [],
      postingRules: initial.postingRules ?? {},
      echeances: initial.echeances ?? null,
      leviers: initial.leviers ?? null,
      offerExpiries: initial.offerExpiries ?? {},
      foundMail: initial.foundMail ?? {},
      user: initial.user,
      owner: initial.owner,
      lastVisitAt: initial.lastVisitAt,
      scanning: false,
      drawerId: null,
      offerNetwork: { available: null, contacts: {}, organizations: null },
    };
    this.pipelinePrefsSaved = initial.pipelinePrefs;
    // Timeline : plus récent d'abord.
    for (const list of Object.values(this.state.activities)) {
      list.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    }
  }

  getState = (): AppState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(partial: Partial<AppState>): void {
    this.state = { ...this.state, ...partial };
    this.listeners.forEach((l) => l());
  }

  /* ---------------- Persistance (Supabase) ---------------- */

  private persistQueue: Promise<void> = Promise.resolve();
  /** Id optimiste → id canonique choisi par la première session. */
  private applicationAliases = new Map<string, string>();
  /** Étape de la fiche → l'échéance écrite avec elle (retirée si l'étape est refusée). */
  private eventEcheances = new Map<string, string>();

  private canonicalApplicationId(id: string): string {
    return this.applicationAliases.get(id) ?? id;
  }

  /**
   * Dernier `updated_at` rendu par le serveur, par candidature. Tenu À PART de
   * l'état : une réponse ne touche jamais l'objet optimiste en place (une
   * modification plus récente y est peut-être déjà), et l'écriture suivante de
   * la file part avec le jeton à jour — pas celui capturé avant la précédente.
   */
  private applicationVersions = new Map<string, string>();

  /** La candidature telle qu'elle part au serveur : jeton de version le plus récent connu. */
  private versioned(app: Application): Application {
    const known = this.applicationVersions.get(app.id);
    const own = app.updatedAt ?? null;
    const updatedAt = known && own ? (Date.parse(own) > Date.parse(known) ? own : known) : (known ?? own);
    return { ...app, updatedAt };
  }

  private acceptSavedApplication(sent: Application, saved: Application): void {
    if (saved.updatedAt) this.applicationVersions.set(saved.id, saved.updatedAt);
    if (saved.id === sent.id) return;
    // Une autre session suivait déjà cette offre : sa candidature reste la seule
    // (rien n'est supprimé en base). L'état local l'adopte, avec sa timeline.
    this.applicationAliases.set(sent.id, saved.id);
    const activities = { ...this.state.activities };
    const events = { ...this.state.events };
    if (activities[sent.id]) {
      activities[saved.id] = [...(activities[saved.id] ?? []), ...activities[sent.id]];
      delete activities[sent.id];
    }
    if (events[sent.id]) {
      events[saved.id] = [...(events[saved.id] ?? []), ...events[sent.id]];
      delete events[sent.id];
    }
    this.set({ activities, events, applications: { ...this.state.applications, [saved.opportunityId]: saved } });
    toast("Cette offre était déjà suivie depuis une autre session : la candidature existante est conservée.");
  }

  /**
   * Sérialise les écritures : FIFO strict (les FK application → activity
   * imposent l'ordre). Un échec ne casse pas la file, mais n'est plus avalé :
   * 1. nouvelle tentative après un court délai (réseau instable) ;
   * 2. sinon ROLLBACK de la mutation optimiste (`undo`) — l'écran cesse
   *    d'afficher un état qui n'existe pas en base et disparaîtrait au
   *    rechargement — et toast d'erreur visible avec « Réessayer » (`retry`).
   */
  private persist(op: () => Promise<void>, recovery?: Recovery): void {
    const attempt = async (): Promise<void> => {
      try {
        await op();
        return;
      } catch (first) {
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
        try {
          await op();
          return;
        } catch (err) {
          console.error("[store] écriture Supabase échouée", first, err);
          recovery?.undo();
          const reason = err instanceof Error ? err.message : String(err);
          toast.error(`${recovery?.label ?? "Modification"} non enregistrée — ${reason}`, {
            duration: 10_000,
            action: recovery ? { label: "Réessayer", onClick: recovery.retry } : undefined,
          });
        }
      }
    };
    this.persistQueue = this.persistQueue.then(attempt);
  }

  /**
   * Résout quand les écritures en file sont parties (réussies, ou annulées après
   * échec) : une vue demandée au serveur APRÈS reflète tout ce qui a été trié ici.
   */
  whenPersisted(): Promise<void> {
    return this.persistQueue;
  }

  private debounces = new Map<string, ReturnType<typeof setTimeout>>();
  /** Jobs suivis (`followJob`) : job → numéro du suivi en cours. */
  private followed = new Map<string, number>();

  /**
   * Regroupe les écritures nées de la frappe (notes, réglages) : une seule
   * écriture ~600 ms après la dernière modification, qui lit l'état du moment
   * — pas un aller-retour Supabase par caractère.
   */
  private persistDebounced(
    key: string,
    op: () => Promise<void>,
    recovery?: Recovery,
  ): void {
    clearTimeout(this.debounces.get(key));
    this.debounces.set(
      key,
      setTimeout(() => {
        this.debounces.delete(key);
        this.persist(op, recovery);
      }, 600),
    );
  }

  private cancelDebounced(key: string): void {
    clearTimeout(this.debounces.get(key));
    this.debounces.delete(key);
  }

  private pushActivity(applicationId: string, type: Activity["type"], content: string): void {
    const entry: Activity = {
      id: newId(),
      applicationId,
      type,
      content,
      createdAt: nowIso(),
    };
    const without = () =>
      (this.state.activities[applicationId] ?? []).filter((a) => a.id !== entry.id);
    const apply = () =>
      this.set({
        activities: { ...this.state.activities, [applicationId]: [entry, ...without()] },
      });
    const undo = () =>
      this.set({ activities: { ...this.state.activities, [applicationId]: without() } });
    apply();
    const write = (): void =>
      this.persist(() => run(saveActivityAction({ ...entry, applicationId: this.canonicalApplicationId(entry.applicationId) })), {
        label: "Timeline",
        undo,
        retry: () => {
          apply();
          write();
        },
      });
    write();
  }

  private upsertApplication(
    app: Application,
    persist: "now" | "debounced" = "now",
  ): void {
    const prev = this.state.applications[app.opportunityId];
    const apply = () =>
      this.set({
        applications: { ...this.state.applications, [app.opportunityId]: app },
      });
    const undo = () => {
      // Ne défait que si l'état optimiste est encore celui-ci (pas une mutation plus récente).
      if (this.state.applications[app.opportunityId] !== app) return;
      const applications = { ...this.state.applications };
      if (prev) applications[app.opportunityId] = prev;
      else delete applications[app.opportunityId];
      this.set({ applications });
    };
    apply();
    const label =
      persist === "now" ? `Candidature (${APPLICATION_STATUS_LABELS[app.status]})` : "Notes";
    const write = (): void => {
      const recovery: Recovery = {
        label,
        undo,
        retry: () => {
          if (this.state.applications[app.opportunityId] !== app) apply();
          write();
        },
      };
      if (persist === "now") {
        this.persist(async () => {
          const result = await saveApplicationAction(this.versioned(app));
          if (!result.ok) throw new Error(result.error);
          this.acceptSavedApplication(app, result.application);
        }, recovery);
      } else {
        this.persistDebounced(
          `app:${app.opportunityId}`,
          () => {
            const latest = this.state.applications[app.opportunityId];
            if (!latest) return Promise.resolve();
            return saveApplicationAction(this.versioned(latest)).then((result) => {
              if (!result.ok) throw new Error(result.error);
              this.acceptSavedApplication(latest, result.application);
            });
          },
          recovery,
        );
      }
    };
    write();
  }

  /* ---------------- Actions du feed ---------------- */

  /** Like → la carte atterrit dans la Wishlist du kanban. */
  follow(opportunityId: string): void {
    const opp = this.state.opportunities[opportunityId];
    if (!opp || this.state.applications[opportunityId]) return;
    const app: Application = {
      id: newId(),
      opportunityId,
      status: "saved",
      appliedAt: null,
      lastContactAt: null,
      nextAction: null,
      nextActionDate: null,
      notes: null,
      ...NO_APPLY,
    };
    this.upsertApplication(app);
    this.pushActivity(
      app.id,
      "status_change",
      opp.score === null
        ? "Ajouté à la Wishlist depuis le feed (pas encore scoré)."
        : `Ajouté à la Wishlist depuis le feed (score ${opp.score}).`,
    );
  }

  /**
   * « Candidater » : met l'offre en file (crée la candidature en Wishlist si
   * besoin) — le planificateur local (`scraper/apply_plan.py --queued`) lit le
   * schéma Greenhouse et écrit le dossier à relire ici.
   */
  queueApply(opportunityId: string): void {
    const opp = this.state.opportunities[opportunityId];
    if (!opp) return;
    const existing = this.state.applications[opportunityId];
    const app: Application = existing
      ? { ...existing, applyStatus: "queued", applyError: null }
      : {
          id: newId(),
          opportunityId,
          status: "saved",
          appliedAt: null,
          lastContactAt: null,
          nextAction: null,
          nextActionDate: null,
          notes: null,
          ...NO_APPLY,
          applyStatus: "queued",
        };
    this.upsertApplication(app);
    if (!existing) {
      this.pushActivity(app.id, "status_change", "Ajouté à la Wishlist — candidature mise en file (Kairo « Candidater »).");
    }
    // Propriétaire : job LLM pour le planificateur de son Mac (abonnement). Autre compte :
    // travail `plan` de l'exécuteur du cloud — demandé une fois la candidature en base
    // (la file refuse un travail sur une candidature qui n'existe pas encore).
    void applyCloudEnabledAction().then((cloud) => {
      if (!cloud) {
        return enqueueLlmJobAction("apply_plan", { opportunity: opportunityId }).then((r) => {
          if (!r.ok) toast(`Job non enfilé : ${r.error}`);
        });
      }
      return this.whenPersisted()
        .then(() => requestApplyJobAction(this.canonicalApplicationId(app.id), "plan"))
        .then((r) => {
          if (!r.ok) toast.error(r.error);
        });
    });
  }

  /**
   * Adopte la candidature telle qu'elle est en base après un travail du cloud (dossier préparé,
   * rapport d'essai) — sauf si une modification locale attend encore d'être écrite : la saisie
   * de l'utilisateur passe avant, la prochaine relecture rattrapera.
   */
  async syncApplication(opportunityId: string): Promise<void> {
    const local = this.state.applications[opportunityId];
    if (!local) return;
    await this.whenPersisted();
    const before = this.state.applications[opportunityId];
    const fresh = await fetchApplicationAction(this.canonicalApplicationId(local.id));
    if (!fresh || this.state.applications[opportunityId] !== before) return;
    if (fresh.updatedAt) this.applicationVersions.set(fresh.id, fresh.updatedAt);
    this.set({ applications: { ...this.state.applications, [opportunityId]: fresh } });
  }

  /**
   * Un message de recruteur appliqué ou annulé (Courrier, fiche ; migration 155) : la base a posé
   * ou retiré l'étape et mis la candidature à jour. On adopte ce qu'elle rend — candidature,
   * étapes, « en process » — sans rien réécrire, après les écritures locales en attente.
   */
  async adoptMailEffect(res: MailEffect): Promise<void> {
    await this.adoptMailEffects([res]);
  }

  /**
   * Ce qu'un ou plusieurs e-mails ont changé, relu en base (Courrier, fiche) : la candidature et
   * ses étapes ; pour une candidature trouvée (176), son offre — née à l'instant, elle n'a jamais
   * compté dans la boîte — et sa marque ; après Annuler, la carte retirée (`removed`) quitte le
   * Pipeline et la fiche ouverte se ferme.
   */
  async adoptMailEffects(list: MailEffect[]): Promise<void> {
    if (list.length === 0) return;
    await this.whenPersisted();
    let { applications, events, opportunities, foundMail, inbox, drawerId } = this.state;
    for (const res of list) {
      const app = res.application;
      if (app) {
        if (app.updatedAt) this.applicationVersions.set(app.id, app.updatedAt);
        const sorted = [...res.events].sort((a, b) => (b.occurredAt + b.createdAt).localeCompare(a.occurredAt + a.createdAt));
        applications = { ...applications, [app.opportunityId]: app };
        events = { ...events, [app.id]: sorted };
        const opp = res.opportunity;
        if (opp && !opportunities[opp.id]) {
          opportunities = { ...opportunities, [opp.id]: opp };
          const base = inbox[opp.space];
          if (base && opp.source === FOUND_SOURCE) {
            inbox = { ...inbox, [opp.space]: { ...base, tracked: { ...base.tracked, [opp.id]: true } } };
          }
        }
      }
      // La marque « trouvée dans tes e-mails » suit le message : posée quand il a créé la carte, retirée sinon.
      const row = res.row;
      foundMail = Object.fromEntries(Object.entries(foundMail).filter(([, m]) => m.mailId !== row.id));
      if (row.createdApplication && row.fate === "applied") {
        foundMail = { ...foundMail, [row.createdApplication]: { mailId: row.id, receivedAt: row.receivedAt, senderDomain: row.senderDomain } };
      }
      const gone = res.removed ? Object.values(applications).find((a) => a.id === res.removed) : undefined;
      if (gone) {
        applications = Object.fromEntries(Object.entries(applications).filter(([key]) => key !== gone.opportunityId));
        events = Object.fromEntries(Object.entries(events).filter(([key]) => key !== gone.id));
        if (opportunities[gone.opportunityId]?.source === FOUND_SOURCE) {
          opportunities = Object.fromEntries(Object.entries(opportunities).filter(([key]) => key !== gone.opportunityId));
        }
        if (drawerId === gone.opportunityId) drawerId = null;
      }
    }
    this.set({ applications, events, opportunities, foundMail, inbox, drawerId, companyProcesses: list[list.length - 1].processes });
  }

  /**
   * Édition d'un champ du dossier par Ben (clic sur la réponse, crayon, case d'attestation) : la
   * valeur est marquée comme la sienne (jamais écrasée par une replanification) et le
   * dossier repasse « à valider » — l'ancien hash validé ne correspond plus, l'exécuteur
   * refuserait de l'envoyer, ce qui est le comportement voulu. Une question sensible FERMÉE
   * se corrige ici aussi (décision de Ben, 01/10) : sa réponse est une option du formulaire ou
   * rien, et ne part ni dans le journal d'activité ni dans un message. Jamais une ouverte.
   */
  editDossierField(opportunityId: string, key: string, value: DossierField["value"]): void {
    const app = this.state.applications[opportunityId];
    if (!app?.dossier) return;
    const target = app.dossier.fields.find((f) => f.key === key);
    if (!target || target.kind === "hidden") return;
    if (target.kind === "sensitive") {
      const option = typeof value === "string" && (value === "" || (target.options ?? []).includes(value));
      if (!isClosedSensitive(target) || !option) return;
    }
    if (JSON.stringify(target.value) === JSON.stringify(value)) return;
    const dossier: Dossier = {
      ...app.dossier,
      fields: app.dossier.fields.map((f) => (f.key === key ? withBenValue(f, value) : f)),
    };
    const frozen = app.applyStatus === "submitting" || app.applyStatus === "submitted" || app.applyStatus === "queued";
    this.upsertApplication({
      ...app,
      dossier,
      applyStatus: frozen ? app.applyStatus : statusFor(dossier),
      approvedAt: frozen ? app.approvedAt : null,
    });
  }

  /** Validation explicite de CETTE candidature : hash figé, statut approved. */
  async approveDossier(opportunityId: string): Promise<void> {
    const app = this.state.applications[opportunityId];
    if (!app?.dossier) return;
    const hash = await dossierHash(app.dossier);
    const dossier: Dossier = { ...app.dossier, hash };
    this.upsertApplication({
      ...app,
      dossier,
      dossierHash: hash,
      applyStatus: "approved",
      approvedAt: new Date().toISOString(),
      applyError: null,
    });
    this.pushActivity(app.id, "status_change", "Dossier de candidature validé.");
  }

  /** Abandon : le dossier est retiré (la candidature reste au kanban). Renvoie l'état d'avant (annulation). */
  rejectDossier(opportunityId: string): Application | null {
    const app = this.state.applications[opportunityId];
    if (!app) return null;
    this.upsertApplication({ ...app, ...NO_APPLY, currentStep: app.currentStep, nextDueAt: app.nextDueAt });
    this.pushActivity(app.id, "status_change", "Dossier de candidature abandonné.");
    return app;
  }

  /** Annulation d'un abandon de dossier : la candidature retrouve son état exact. */
  restoreApplication(previous: Application): void {
    if (!this.state.applications[previous.opportunityId]) return;
    this.upsertApplication(previous);
  }

  /** Ignorer — réversible via undo (toast). */
  ignore(opportunityId: string): void {
    if (this.state.applications[opportunityId]) return;
    const app: Application = {
      id: newId(),
      opportunityId,
      status: "ignored",
      appliedAt: null,
      lastContactAt: null,
      nextAction: null,
      nextActionDate: null,
      notes: null,
      ...NO_APPLY,
    };
    this.upsertApplication(app);
  }

  /**
   * Annule un Suivre/Ignorer : l'opportunité revient dans l'inbox.
   * `expectedStatus` désarme l'undo si la candidature a bougé entre-temps
   * (ex : suivie puis passée en Candidaté pendant que le toast est visible).
   */
  restoreToInbox(
    opportunityId: string,
    expectedStatus?: ApplicationStatus,
  ): void {
    const removed = this.state.applications[opportunityId];
    if (!removed) return;
    if (expectedStatus && removed.status !== expectedStatus) return;
    const removedActivities = this.state.activities[removed.id] ?? [];
    const apply = () => {
      const applications = { ...this.state.applications };
      delete applications[opportunityId];
      const activities = { ...this.state.activities };
      delete activities[removed.id];
      this.set({ applications, activities });
    };
    const undo = () => {
      if (this.state.applications[opportunityId]) return; // re-suivie entre-temps
      this.set({
        applications: { ...this.state.applications, [opportunityId]: removed },
        activities: { ...this.state.activities, [removed.id]: removedActivities },
      });
    };
    apply();
    // Une écriture de notes en attente ne doit pas ressusciter la ligne.
    this.cancelDebounced(`app:${opportunityId}`);
    // La suppression emporte la timeline (on delete cascade).
    const write = (): void =>
      this.persist(() => run(deleteApplicationAction(removed.id)), {
        label: "Retour dans l'inbox",
        undo,
        retry: () => {
          if (this.state.applications[opportunityId]) apply();
          write();
        },
      });
    write();
  }

  /* ---------------- Kanban / drawer ---------------- */

  setStatus(opportunityId: string, status: ApplicationStatus): void {
    const app = this.state.applications[opportunityId];
    if (!app || app.status === status) return;
    this.upsertApplication(withStatus(app, status, nowIso().slice(0, 10)));
    this.pushActivity(
      app.id,
      "status_change",
      `Passé en ${APPLICATION_STATUS_LABELS[status]}.`,
    );
  }

  /**
   * Relance notée depuis « Aujourd'hui » : statut Relancé (même colonne que
   * Candidaté), dernier contact = aujourd'hui, ligne de timeline.
   */
  followUp(opportunityId: string): void {
    const app = this.state.applications[opportunityId];
    if (!app) return;
    this.upsertApplication({
      ...app,
      status: "followed_up",
      lastContactAt: nowIso().slice(0, 10),
    });
    this.pushActivity(app.id, "email_sent", "Relance envoyée.");
  }

  /* ---------------- Timeline (suivi natif) ---------------- */

  /**
   * Ajoute une étape datée à la candidature ; le kanban se déduit de l'étape
   * (mapping KANBAN_OF_STEP), les colonnes dérivées (current_step, next_action,
   * next_due_at) sont recalculées et persistées. Optimiste, avec annulation.
   */
  addEvent(
    opportunityId: string,
    step: Step,
    opts: {
      occurredAt?: string;
      dueAt?: string | null;
      note?: string | null;
      link?: string | null;
      source?: ApplicationEvent["source"];
      /** L'étape que la carte montre ensuite (par défaut, celle qu'on ajoute). */
      currentStep?: Step;
    } = {},
  ): ApplicationEvent | null {
    const app = this.state.applications[opportunityId];
    if (!app) return null;
    return this.applyStepPlan(planStep(this.stepContext(app), step, opts, newId()));
  }

  /** Ce que l'ajout d'une étape lit de l'état (`step-plan.ts`). */
  private stepContext(app: Application): StepContext {
    return {
      app,
      events: this.state.events[app.id] ?? [],
      company: this.state.opportunities[app.opportunityId]?.company ?? null,
      venue: venueOf(this.state),
      now: nowIso(),
      echeances: Boolean(this.state.echeances),
    };
  }

  /** Applique une étape planifiée : timeline, carte recalculée, échéance d'un rendez-vous à venir. */
  private applyStepPlan(plan: StepPlan): ApplicationEvent {
    const { event } = plan;
    const appId = event.applicationId;
    this.set({ events: { ...this.state.events, [appId]: [event, ...(this.state.events[appId] ?? [])] } });
    const persistedEvent = () => ({ ...event, applicationId: this.canonicalApplicationId(event.applicationId) });
    this.persist(() => run(saveEventAction(persistedEvent())), {
      label: "Étape",
      undo: () => {
        this.set({ events: { ...this.state.events, [appId]: (this.state.events[appId] ?? []).filter((e) => e.id !== event.id) } });
        const linked = this.eventEcheances.get(event.id);
        if (linked) this.removeEcheance(linked);
      },
      retry: () => run(saveEventAction(persistedEvent())),
    });
    this.upsertApplication(plan.application);
    // Un rendez-vous à venir (test à rendre, entretien fixé) : son échéance, écrite avec l'étape
    // (clé `event:<étape>`, docs/adr/0001) ; l'étape refusée par la base, l'échéance part avec elle.
    // Sans la 160, l'agenda lit l'étape elle-même.
    const echeance = plan.echeance ? this.addEcheance({ ...plan.echeance, applicationId: this.canonicalApplicationId(appId) }) : null;
    if (echeance) this.eventEcheances.set(event.id, echeance.id);
    return event;
  }

  /** La candidature dont l'identifiant (en base) est celui-ci, ou null. */
  applicationById(applicationId: string): Application | null {
    return Object.values(this.state.applications).find((a) => this.canonicalApplicationId(a.id) === applicationId) ?? null;
  }

  /** La candidature d'une offre, telle qu'elle est en base (identifiant définitif). */
  applicationIdFor(opportunityId: string): string | null {
    const app = this.state.applications[opportunityId];
    return app ? this.canonicalApplicationId(app.id) : null;
  }

  /**
   * Un entretien vient d'être rattaché à la candidature : son étape datée entre dans la timeline,
   * et la carte passe en Entretien sauf si elle est déjà plus loin (`interviews/link.ts`).
   * Rend l'étape ajoutée, ou null si la même était déjà notée ce jour-là.
   */
  noteInterview(opportunityId: string, interview: { kind: InterviewKind; heldOn: string; title: string | null }): Step | null {
    const app = this.state.applications[opportunityId];
    if (!app) return null;
    const plan = planLink(this.stepContext(app), interview, newId());
    if (!plan) return null;
    this.applyStepPlan(plan);
    return plan.effect.step;
  }

  /**
   * Le test en ligne rattaché est derrière la personne (date passée, ou résultat donné) : l'étape
   * « Test en ligne passé » entre dans la timeline, la carte se recalcule (« à passer » est clos) et
   * les échéances de CE test sont marquées faites, jamais supprimées (`interviews/outcome.ts`).
   * Rend ce qui a été fait, ou null (rien à clore, ou déjà noté ce jour-là).
   */
  noteTestOutcome(applicationId: string, interview: TestInterview): TestDonePlan | null {
    const app = this.applicationById(applicationId);
    if (!app) return null;
    const plan = planTestDone(this.stepContext(app), this.echeancesOf(applicationId), interview, newId());
    if (!plan) return null;
    this.applyStepPlan(plan);
    for (const id of plan.close) this.setEcheanceDone(id, true);
    return plan;
  }

  /**
   * Retire l'étape « Test en ligne passé » posée par la règle : la carte se recalcule (le test redevient
   * « à passer ») et les échéances de ce test sont rouvertes. Seule cette étape se retire ici.
   */
  removeTestDone(opportunityId: string, eventId: string): void {
    const app = this.state.applications[opportunityId];
    const list = app ? (this.state.events[app.id] ?? []) : [];
    const event = list.find((e) => e.id === eventId);
    if (!app || !event || event.step !== TEST_DONE_STEP) return;
    const reopen = planTestUndone(event, this.echeancesOf(this.canonicalApplicationId(app.id)));
    const rest = list.filter((e) => e.id !== eventId);
    this.set({ events: { ...this.state.events, [app.id]: rest } });
    this.persist(() => run(deleteEventAction(eventId)), {
      label: "Retrait de l'étape",
      undo: () => this.set({ events: { ...this.state.events, [app.id]: [event, ...(this.state.events[app.id] ?? [])] } }),
      retry: () => run(deleteEventAction(eventId)),
    });
    this.syncDerived(opportunityId, rest);
    for (const id of reopen) this.setEcheanceDone(id, false);
  }

  /** Les échéances d'une candidature (identifiant en base). */
  private echeancesOf(applicationId: string): Echeance[] {
    return (this.state.echeances ?? []).filter((e) => e.applicationId !== null && this.canonicalApplicationId(e.applicationId) === applicationId);
  }

  /** Recalcule statut kanban + colonnes dérivées d'une candidature depuis sa timeline. */
  syncDerived(opportunityId: string, events?: ApplicationEvent[], forcedStep?: Step): void {
    const app = this.state.applications[opportunityId];
    if (!app) return;
    const list = events ?? this.state.events[app.id] ?? [];
    this.upsertApplication(deriveApplication(app, list, forcedStep, nowIso().slice(0, 10), venueOf(this.state)));
  }

  /** « J'ai postulé ailleurs » : candidature (créée si besoin) à l'étape Envoyée, datée. */
  appliedElsewhere(opportunityId: string, date?: string, link?: string | null): void {
    if (!this.state.applications[opportunityId]) this.follow(opportunityId);
    const app = this.state.applications[opportunityId];
    if (!app) return;
    const occurredAt = date ? `${date}T12:00:00.000Z` : nowIso();
    this.addEvent(opportunityId, "sent", { occurredAt, link: link ?? null, note: "Candidature faite hors Kairo" });
  }

  /** « Reprendre » : ouvre la fiche exactement sur l'étape bloquée. */
  resume(opportunityId: string, focus: "dossier" | "runner" | "history" | null): void {
    this.set({ resumeFocus: focus, drawerId: opportunityId });
  }

  saveNotes(opportunityId: string, notes: string): void {
    const app = this.state.applications[opportunityId];
    if (!app) return;
    this.upsertApplication(
      { ...app, notes: notes.trim() === "" ? null : notes },
      "debounced",
    );
  }

  saveNextAction(
    opportunityId: string,
    nextAction: string | null,
    nextActionDate: string | null,
  ): void {
    const app = this.state.applications[opportunityId];
    if (!app) return;
    this.upsertApplication({ ...app, nextAction, nextActionDate }, "debounced");
  }

  addNote(opportunityId: string, content: string): void {
    const app = this.state.applications[opportunityId];
    if (!app || content.trim() === "") return;
    this.pushActivity(app.id, "note", content.trim());
  }

  openDrawer(opportunityId: string): void {
    this.set({ drawerId: opportunityId });
  }

  /**
   * Texte de l'annonce, absent du snapshot initial : chargé à la première
   * ouverture de la fiche puis mis en cache dans le store. Résout `false` si
   * la lecture a échoué (la fiche l'indique sans bloquer le reste).
   */
  async loadDescription(opportunityId: string): Promise<boolean> {
    const opp = this.state.opportunities[opportunityId];
    if (!opp) return false;
    if (opp.description !== null) return true;
    try {
      const description = await fetchDescriptionAction(opportunityId);
      const current = this.state.opportunities[opportunityId];
      if (current && current.description === null) {
        this.set({
          opportunities: { ...this.state.opportunities, [opportunityId]: { ...current, description } },
        });
      }
      return true;
    } catch (err) {
      console.error("[store] lecture de la description échouée", err);
      return false;
    }
  }

  /**
   * Éligibilité du compte pour une offre, lue à l'ouverture de la fiche et gardée par le
   * store. Silencieux en cas d'échec : la fiche s'affiche sans le bloc, et réessaie à la
   * prochaine ouverture.
   */
  async loadEligibility(opportunityId: string): Promise<void> {
    if (this.state.opportunities[opportunityId]?.eligibility !== undefined) return;
    try {
      const eligibility = await fetchEligibilityAction(opportunityId);
      const current = this.state.opportunities[opportunityId];
      if (current && current.eligibility === undefined) {
        this.set({
          opportunities: { ...this.state.opportunities, [opportunityId]: { ...current, eligibility } },
        });
      }
    } catch (err) {
      console.error("[store] lecture de l'éligibilité échouée", err);
      const current = this.state.opportunities[opportunityId];
      if (current && current.eligibility === undefined) {
        this.set({
          opportunities: { ...this.state.opportunities, [opportunityId]: { ...current, eligibility: null } },
        });
      }
    }
  }

  /**
   * Contacts du Réseau liés à l'entreprise de l'offre, chargés à l'ouverture de la
   * fiche et mis en cache par entreprise (jamais un appel par ligne d'Inbox).
   * Silencieux si le rapprochement est indisponible : la fiche s'affiche sans bloc.
   */
  async loadOfferContacts(opportunityId: string, force = false): Promise<void> {
    const opp = this.state.opportunities[opportunityId];
    if (!opp) return;
    const key = offerNetworkCacheKey(opp.company);
    const cache = this.state.offerNetwork;
    if (key === "" || (!force && (cache.available === false || key in cache.contacts))) return;
    const res = await fetchOfferContactsAction(opportunityId);
    this.set({
      offerNetwork: {
        ...this.state.offerNetwork,
        available: res.available,
        contacts: { ...this.state.offerNetwork.contacts, [key]: res.contacts },
      },
    });
  }

  /** null = organisations illisibles (le composant le dit ; rien n'est mis en cache). */
  async loadLinkableOrganizations(force = false): Promise<LinkableOrganization[] | null> {
    const cached = this.state.offerNetwork.organizations;
    if (cached && !force) return cached;
    const organizations = await fetchLinkableOrganizationsAction();
    if (organizations) this.set({ offerNetwork: { ...this.state.offerNetwork, organizations } });
    return organizations;
  }

  /** Lie l'employeur de l'offre à une organisation du Réseau, puis recharge les contacts. */
  async linkOfferCompany(opportunityId: string, organizationId: string): Promise<ActionResult> {
    const opp = this.state.opportunities[opportunityId];
    if (!opp) return { ok: false, error: "Offre inconnue." };
    const res = await linkCompanyToOrganizationAction(opp.company, organizationId);
    if (res.ok) await Promise.all([this.loadOfferContacts(opportunityId, true), this.refreshAliasGroups()]);
    return res;
  }

  async unlinkOfferCompany(opportunityId: string): Promise<ActionResult> {
    const opp = this.state.opportunities[opportunityId];
    if (!opp) return { ok: false, error: "Offre inconnue." };
    const res = await removeCompanyAliasAction(opp.company);
    if (res.ok) await Promise.all([this.loadOfferContacts(opportunityId, true), this.refreshAliasGroups()]);
    return res;
  }

  closeDrawer(): void {
    this.set({ drawerId: null, resumeFocus: null });
  }

  /** Le Réseau a changé (capture, lien, alias) : les contacts par entreprise seront relus à la prochaine fiche. */
  resetOfferNetworkCache(): void {
    this.set({ offerNetwork: { available: this.state.offerNetwork.available, contacts: {}, organizations: null } });
  }

  /**
   * Lignes lues à la demande (fenêtre de l'Inbox, échéances d'Aujourd'hui,
   * résultats ⌘K, offres du Réseau) : elles entrent dans le store pour que la
   * fiche puisse s'ouvrir dessus et qu'on puisse les trier. Une ligne déjà connue
   * est rafraîchie (note, échéance…) en gardant le texte de l'annonce déjà chargé ;
   * inchangée, elle garde son identité (aucun rendu pour rien).
   */
  absorb(rows: Opportunity[]): void {
    let opportunities: Record<string, Opportunity> | null = null;
    for (const o of rows) {
      const known = this.state.opportunities[o.id];
      // Ce que la fiche a chargé (texte, éligibilité) ne revient pas avec une ligne de liste.
      const next = known
        ? { ...o, description: o.description ?? known.description, eligibility: o.eligibility ?? known.eligibility }
        : o;
      if (known && sameOpportunity(known, next)) continue;
      opportunities ??= { ...this.state.opportunities };
      opportunities[o.id] = next;
    }
    if (opportunities) this.set({ opportunities });
  }

  /**
   * La base vient de recompter la boîte d'un espace (vue de l'Inbox) : nouveaux
   * effectifs, et les offres suivies au moment de la demande (`tracked`).
   */
  setInboxBase(space: Space, counts: InboxCounts, tracked: string[]): void {
    this.set({
      inbox: { ...this.state.inbox, [space]: { counts, tracked: Object.fromEntries(tracked.map((id) => [id, true])) } },
    });
  }

  /**
   * « Ajouter » du kanban : l'offre et sa candidature naissent côté serveur
   * (empreinte de dédoublonnage, réutilisation d'une annonce déjà en base),
   * puis entrent dans le store. Lève une erreur lisible si l'ajout est refusé.
   */
  async addManual(input: ManualOpportunityInput): Promise<Opportunity> {
    const r = await addManualOpportunityAction(input);
    if (!r.ok) throw new Error(r.error);
    return this.absorbAdded(r.result);
  }

  /** Une offre et sa candidature nées côté serveur (« Ajouter », demande à un labo) entrent dans le store. */
  absorbAdded(result: ManualAddResult): Opportunity {
    const { opportunity, application, activity, existed } = result;
    // Une offre née ici n'a jamais compté dans la boîte : elle rejoint les
    // « déjà suivies » pour ne pas en être retirée une seconde fois. Une annonce
    // déjà en base, elle, quitte bien la boîte (le delta s'en charge).
    const base = this.state.inbox[opportunity.space];
    this.set({
      inbox: existed
        ? this.state.inbox
        : { ...this.state.inbox, [opportunity.space]: { ...base, tracked: { ...base.tracked, [opportunity.id]: true } } },
      opportunities: { ...this.state.opportunities, [opportunity.id]: opportunity },
      applications: { ...this.state.applications, [opportunity.id]: application },
      activities: {
        ...this.state.activities,
        [application.id]: [activity, ...(this.state.activities[application.id] ?? [])],
      },
    });
    return opportunity;
  }

  /* ---------------- Scraper ---------------- */

  /**
   * "Scanner maintenant". Base réelle : déclenche le workflow GitHub Actions
   * via /api/scan (le token GitHub vit STRICTEMENT côté serveur) ; sans token,
   * la route répond en mode dégradé avec un message explicite. Mode mocks :
   * simulation locale. Résout le message à afficher en toast.
   */
  scanNow(): Promise<string> {
    if (this.state.scanning) return Promise.reject(new Error("Un scan est déjà en cours"));
    this.set({ scanning: true });

    if (supabaseConfigured) {
      return fetch("/api/scan", { method: "POST" })
        .then(async (res) => {
          const body = (await res.json().catch(() => null)) as {
            status: string;
            message: string;
          } | null;
          if (!body?.message) throw new Error(`Réponse inattendue (${res.status})`);
          if (body.status === "error") throw new Error(body.message);
          return body.message;
        })
        .finally(() => this.set({ scanning: false }));
    }

    return new Promise((resolve) => {
      setTimeout(() => {
        const run: ScrapeRun = {
          id: newId(),
          startedAt: nowIso(),
          finishedAt: nowIso(),
          trigger: "manual",
          newCount: 0,
          scoredCount: 34,
          alertsSent: 0,
          errors: [],
          coverage: null,
        };
        this.set({ scanning: false, runs: [run, ...this.state.runs] });
        resolve("Scan terminé · aucune nouvelle offre (démo)");
      }, 1400);
    });
  }

  /**
   * Réglages du tableau du Pipeline : appliqués tout de suite, écrits une fois que la
   * personne a fini de régler (une limite se tape chiffre après chiffre).
   */
  setPipelinePrefs(pipelinePrefs: PipelinePrefs): void {
    const apply = () => this.set({ pipelinePrefs });
    apply();
    const write = (): void =>
      this.persistDebounced(
        "pipeline-prefs",
        async () => {
          const sent = this.state.pipelinePrefs;
          await run(savePipelinePrefsAction(sent));
          this.pipelinePrefsSaved = sent;
        },
        {
          label: "Réglages du tableau",
          // Plusieurs réglages changés d'affilée ne font qu'une écriture : en cas d'échec,
          // on revient à ce que la base a gardé, pas à l'avant-dernier clic.
          undo: () => {
            if (this.state.pipelinePrefs === pipelinePrefs) this.set({ pipelinePrefs: this.pipelinePrefsSaved });
          },
          // Rejouer ce réglage seulement si rien n'a été réglé depuis l'échec ; sinon c'est
          // l'état d'aujourd'hui qui s'écrit, pas celui du message d'erreur.
          retry: () => {
            if (this.state.pipelinePrefs === this.pipelinePrefsSaved) apply();
            write();
          },
        },
      );
    write();
  }

  /* ---------------- Échéances (migration 160) ---------------- */

  /** Une échéance écrite dans la page Échéances, retenue d'un bilan ou née d'une étape datée. */
  addEcheance(draft: EcheanceDraft): Echeance | null {
    if (!this.state.echeances) return null;
    const e: Echeance = { ...draft, id: newId(), doneAt: null, createdAt: nowIso() };
    this.set({ echeances: [...this.state.echeances, e] });
    const write = () => run(saveEcheanceAction({ ...e, applicationId: e.applicationId ? this.canonicalApplicationId(e.applicationId) : null }));
    this.persist(write, {
      label: "Échéance",
      undo: () => this.set({ echeances: (this.state.echeances ?? []).filter((x) => x.id !== e.id) }),
      retry: () => {
        this.set({ echeances: [...(this.state.echeances ?? []).filter((x) => x.id !== e.id), e] });
        void write();
      },
    });
    return e;
  }

  /** Modifie une échéance (fiche de la page, mise à jour d'un bilan, « fait »). */
  updateEcheance(id: string, patch: Partial<Omit<Echeance, "id" | "createdAt">>): void {
    const list = this.state.echeances;
    const before = list?.find((x) => x.id === id);
    if (!list || !before) return;
    const after: Echeance = { ...before, ...patch };
    const swap = (next: Echeance) => this.set({ echeances: (this.state.echeances ?? []).map((x) => (x.id === id ? next : x)) });
    swap(after);
    const write = () => run(saveEcheanceAction({ ...after, applicationId: after.applicationId ? this.canonicalApplicationId(after.applicationId) : null }));
    this.persist(write, {
      label: "Échéance",
      undo: () => swap(before),
      retry: () => {
        swap(after);
        void write();
      },
    });
  }

  setEcheanceDone(id: string, done: boolean): void {
    this.updateEcheance(id, { doneAt: done ? nowIso() : null });
  }

  removeEcheance(id: string): void {
    const list = this.state.echeances;
    const before = list?.find((x) => x.id === id);
    if (!list || !before) return;
    this.set({ echeances: list.filter((x) => x.id !== id) });
    this.persist(() => run(removeEcheanceAction(id)), {
      label: "Suppression de l'échéance",
      undo: () => this.set({ echeances: [...(this.state.echeances ?? []), before] }),
      retry: () => void run(removeEcheanceAction(id)),
    });
  }

  /* ---------------- Leviers (migration 185) ---------------- */

  /** Un levier écrit dans la page, pris d'une suggestion ou de la fiche d'une offre. */
  addLevier(draft: LevierDraft): Levier | null {
    if (!this.state.leviers) return null;
    const at = nowIso();
    const l: Levier = { ...draft, id: newId(), createdAt: at, updatedAt: at };
    this.insertLevier(l, "Création du levier");
    return l;
  }

  /** Pose un levier dans la liste et l'écrit ; l'échec le retire (toast « Réessayer »). */
  private insertLevier(l: Levier, label: string): void {
    if (!this.state.leviers) return;
    this.set({ leviers: [...this.state.leviers, l] });
    const write = () => run(saveLevierAction(l));
    this.persist(write, {
      label,
      undo: () => this.set({ leviers: (this.state.leviers ?? []).filter((x) => x.id !== l.id) }),
      retry: () => {
        this.set({ leviers: [...(this.state.leviers ?? []).filter((x) => x.id !== l.id), l] });
        void write();
      },
    });
  }

  /** Modifie un levier (un champ de la page, son état). */
  updateLevier(id: string, patch: Partial<LevierDraft>): void {
    const list = this.state.leviers;
    const before = list?.find((x) => x.id === id);
    if (!list || !before) return;
    const after: Levier = { ...before, ...patch, updatedAt: nowIso() };
    const swap = (next: Levier) => this.set({ leviers: (this.state.leviers ?? []).map((x) => (x.id === id ? next : x)) });
    swap(after);
    const write = () => run(saveLevierAction(after));
    this.persist(write, {
      label: "Modification du levier",
      undo: () => swap(before),
      retry: () => {
        swap(after);
        void write();
      },
    });
  }

  /** Supprime un levier ; le toast propose « Annuler » (le levier revient, réécrit tel quel). */
  removeLevier(id: string): Levier | null {
    const list = this.state.leviers;
    const before = list?.find((x) => x.id === id);
    if (!list || !before) return null;
    this.set({ leviers: list.filter((x) => x.id !== id) });
    this.persist(() => run(removeLevierAction(id)), {
      label: "Suppression du levier",
      undo: () => this.set({ leviers: [...(this.state.leviers ?? []), before] }),
      // « Réessayer » arrive après `undo` (le levier est revenu) : on refait tout, liste comprise.
      retry: () => void this.removeLevier(id),
    });
    return before;
  }

  /** « Annuler » après une suppression : le levier revient avec son identifiant. */
  restoreLevier(l: Levier): void {
    if (this.state.leviers?.some((x) => x.id === l.id)) return;
    this.insertLevier(l, "Restauration du levier");
  }

  /**
   * « Je suis en process ici » (fiche, Pipeline) : la base rend la liste à jour, avec les clés
   * qui désignent chaque entreprise (alias explicites du Réseau). Rend le message d'erreur, ou null.
   */
  async saveCompanyProcess(company: string, since: string | null, note: string | null): Promise<string | null> {
    const res = await saveCompanyProcessAction(company, since, note);
    if (!res.ok) return res.error;
    this.set({ companyProcesses: res.processes });
    return null;
  }

  /** Le Réseau réunit autrement les noms d'entreprise (lien posé ou retiré) : l'historique suit. */
  async refreshAliasGroups(): Promise<void> {
    try {
      this.set({ companyAliasGroups: await fetchCompanyAliasGroupsAction() });
    } catch {
      // Illisible : l'historique garde les groupes qu'il avait.
    }
  }

  /** « Délai entre deux candidatures » noté sur une entreprise (0 = aucun). Rend le message d'erreur, ou null. */
  async saveCompanyReapply(company: string, months: number, note: string | null): Promise<string | null> {
    const res = await saveCompanyReapplyAction(company, months, note);
    if (!res.ok) return res.error;
    this.set({ companyReapplies: res.reapplies });
    return null;
  }

  async removeCompanyReapply(id: string): Promise<string | null> {
    const before = this.state.companyReapplies;
    this.set({ companyReapplies: before.filter((r) => r.id !== id) });
    const res = await removeCompanyReapplyAction(id);
    if (!res.ok) {
      this.set({ companyReapplies: before });
      return res.error;
    }
    this.set({ companyReapplies: res.reapplies });
    return null;
  }

  /** Les offres dont l'annonce a déjà été lue pour la recandidature (avec ou sans règle). */
  private postingRulesRead = new Set<string>();

  /** Ce que l'annonce de l'offre ouverte énonce sur la recandidature (151) : lu une fois par offre. */
  async loadPostingRule(opportunityId: string): Promise<void> {
    if (this.postingRulesRead.has(opportunityId) || this.state.postingRules[opportunityId]) return;
    this.postingRulesRead.add(opportunityId);
    try {
      const found = await fetchPostingRulesAction([opportunityId]);
      if (found[opportunityId]) this.set({ postingRules: { ...this.state.postingRules, [opportunityId]: found[opportunityId] } });
    } catch {
      this.postingRulesRead.delete(opportunityId);
    }
  }

  async removeCompanyProcess(id: string): Promise<string | null> {
    const before = this.state.companyProcesses;
    this.set({ companyProcesses: before.filter((p) => p.id !== id) });
    const res = await removeCompanyProcessAction(id);
    if (!res.ok) {
      this.set({ companyProcesses: before });
      return res.error;
    }
    this.set({ companyProcesses: res.processes });
    return null;
  }

  /**
   * Réglages › Entreprises cibles : la liste change tout de suite à l'écran, l'écriture part
   * après une courte pause (plusieurs clics = une écriture), puis le recalcul du classement
   * qu'elle enfile est suivi jusqu'à sa fin. Échec : la liste d'avant revient, avec « Réessayer ».
   */
  saveTargets(list: CompanyTarget[]): void {
    const prev = this.state.companyTargets;
    const apply = () => this.set({ companyTargets: list });
    const undo = () => {
      if (this.state.companyTargets === list) this.set({ companyTargets: prev });
    };
    apply();
    const write = (): void =>
      this.persistDebounced(
        "targets",
        async () => {
          const sent = this.state.companyTargets;
          const r = await saveCompanyTargetsAction(sent);
          if (!r.ok) throw new Error(r.error);
          // Les noms du Réseau reviennent de la base ; une liste changée entre-temps garde la main.
          if (this.state.companyTargets === sent) this.set({ companyTargets: r.targets });
          if (r.job) {
            this.upsertLlmJob(r.job);
            this.followJob(r.job.id);
          }
        },
        {
          label: "Entreprises cibles",
          undo,
          retry: () => {
            if (this.state.companyTargets === prev) apply();
            write();
          },
        },
      );
    write();
  }

  saveProfile(profile: Profile): void {
    const prev = this.state.profile;
    const apply = () => this.set({ profile });
    const undo = () => {
      if (this.state.profile === profile) this.set({ profile: prev });
    };
    apply();
    const write = (): void =>
      this.persistDebounced(
        "profile",
        async () => {
          const r = await saveProfileAction(this.state.profile);
          if (!r.ok) throw new Error(r.error);
          // Ce que le changement périme apparaît aussitôt dans Réglages : la re-notation
          // (« N offres à renoter · en attente ») et le recalcul du classement, suivi
          // jusqu'à sa fin — il dure quelques secondes, on dit quand c'est fait.
          for (const job of r.jobs) {
            this.upsertLlmJob(job);
            if (job.kind === "rerank") this.followJob(job.id);
          }
        },
        {
          label: "Réglages",
          undo,
          retry: () => {
            if (this.state.profile === prev) apply();
            write();
          },
        },
      );
    write();
  }

  /**
   * Relit un job jusqu'à ce qu'il soit terminé ou abandonné, à intervalles qui s'allongent
   * (2 s → 15 s, deux minutes au plus : au-delà, l'état se lira au prochain chargement).
   * Un seul suivi par job : un nouvel enregistrement qui rend le même job (encore ouvert, ou
   * marqué « à refaire ») REPART de zéro — l'ancien suivi s'arrête de lui-même, pour que
   * l'état ne reste pas figé si le premier suivi touchait à sa fin.
   */
  private followJob(jobId: string): void {
    const generation = (this.followed.get(jobId) ?? 0) + 1;
    this.followed.set(jobId, generation);
    const current = () => this.followed.get(jobId) === generation;
    const step = (attempt: number): void => {
      if (attempt >= JOB_FOLLOW_DELAYS_MS.length) {
        if (current()) this.followed.delete(jobId);
        return;
      }
      setTimeout(async () => {
        if (!current()) return;
        // Réseau coupé le temps d'une relecture : on réessaie à la suivante, sans rien casser.
        const job = await fetchLlmJobAction(jobId).catch(() => null);
        if (!current()) return;
        if (job) this.upsertLlmJob(job);
        if (job && (job.status === "done" || job.status === "failed")) this.followed.delete(jobId);
        else step(attempt + 1);
      }, JOB_FOLLOW_DELAYS_MS[attempt]);
    };
    step(0);
  }

  /** Remplace (ou ajoute en tête) un job de la file `llm_job`. */
  upsertLlmJob(job: LlmJob): void {
    const rest = this.state.llmJobs.filter((j) => j.id !== job.id);
    this.set({ llmJobs: [job, ...rest].slice(0, 6) });
  }
}

/* ------------------------------------------------------------------ */
/* Contexte React                                                     */
/* ------------------------------------------------------------------ */

const StoreContext = createContext<AppStore | null>(null);

export function AppStoreProvider({
  initial,
  children,
}: {
  initial: BootstrapData;
  children: ReactNode;
}) {
  const ref = useRef<AppStore | null>(null);
  ref.current ??= new AppStore(initial);
  return (
    <StoreContext.Provider value={ref.current}>{children}</StoreContext.Provider>
  );
}

export function useAppStore(): AppStore {
  const store = useContext(StoreContext);
  if (!store) throw new Error("useAppStore hors de AppStoreProvider");
  return store;
}

export function useAppState(): AppState {
  const store = useAppStore();
  const subscribe = useCallback(
    (onChange: () => void) => store.subscribe(onChange),
    [store],
  );
  return useSyncExternalStore(subscribe, store.getState, store.getState);
}

/* ------------------------------------------------------------------ */
/* Sélecteurs (fonctions pures sur AppState)                          */
/* ------------------------------------------------------------------ */

export function withApplication(
  state: AppState,
  opp: Opportunity,
): OpportunityWithApplication {
  return { ...opp, application: state.applications[opp.id] ?? null };
}

export function selectOpportunity(
  state: AppState,
  id: string,
): OpportunityWithApplication | null {
  const opp = state.opportunities[id];
  return opp ? withApplication(state, opp) : null;
}

/**
 * Ordre des cartes dans une colonne du kanban : meilleur score d'abord (non
 * notées en dernier), puis la plus récemment scrapée, id en départage. C'est
 * l'ordre dans lequel le catalogue entrait autrefois dans le store ; il est
 * maintenant explicite, donc indépendant de l'ordre d'arrivée des lignes.
 */
function compareCards(a: Opportunity, b: Opportunity): number {
  if (a.score !== b.score) {
    if (a.score === null) return 1;
    if (b.score === null) return -1;
    return b.score - a.score;
  }
  if (a.scrapedAt !== b.scrapedAt) return a.scrapedAt < b.scrapedAt ? 1 : -1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * La candidature telle qu'un changement de statut la laisse : `setStatus` l'écrit, le
 * tableau la montre d'avance à l'emplacement de dépose (même carte, même taille).
 */
export function withStatus(app: Application, status: ApplicationStatus, today: string): Application {
  return {
    ...app,
    status,
    appliedAt: status === "applied" && app.appliedAt === null ? today : app.appliedAt,
    lastContactAt: today,
  };
}

/**
 * L'historique par entreprise du compte (`lib/company-history.ts`) : recalculé quand une
 * candidature, une étape, un alias du Réseau ou un délai change — pas à chaque rendu.
 */
let historyMemo: { key: readonly unknown[]; index: HistoryIndex } | null = null;
export function selectHistoryIndex(state: AppState): HistoryIndex {
  const key = [state.applications, state.opportunities, state.events, state.companyAliasGroups, state.companyReapplies, state.postingRules, state.interviewTraces] as const;
  if (historyMemo && historyMemo.key.every((v, i) => v === key[i])) return historyMemo.index;
  const index = historyIndexWith(state, state.interviewTraces);
  historyMemo = { key, index };
  return index;
}

/**
 * L'historique calculé avec ces entretiens-là — la page Entreprises relit les siens à chaque
 * visite (une fiche d'Entretiens ajoutée depuis le chargement du shell y compte tout de suite).
 */
export type HistorySlices = Pick<AppState, "applications" | "opportunities" | "events" | "companyAliasGroups" | "companyReapplies" | "postingRules">;

export function historyIndexWith(state: HistorySlices, interviews: readonly InterviewTrace[]): HistoryIndex {
  const byApplication = new Map<string, InterviewTrace[]>();
  for (const t of interviews) if (t.applicationId) byApplication.set(t.applicationId, [...(byApplication.get(t.applicationId) ?? []), t]);
  const entries: HistoryEntry[] = Object.values(state.applications).flatMap((application) => {
    const opp = state.opportunities[application.opportunityId];
    return opp ? [{ opportunityId: opp.id, company: opp.company, title: opp.title, application, events: state.events[application.id] ?? [], interviews: byApplication.get(application.id) ?? [] }] : [];
  });
  return buildHistoryIndex({ entries, aliasGroups: state.companyAliasGroups, reapplies: state.companyReapplies, postingRules: state.postingRules });
}

/** Kanban : avec candidature (tous statuts, l'UI répartit). */
export function selectTracked(
  state: AppState,
  space: Space,
): OpportunityWithApplication[] {
  return Object.values(state.opportunities)
    .filter((o) => o.space === space && state.applications[o.id])
    .sort(compareCards)
    .map((o) => withApplication(state, o));
}

export function selectIsNew(state: AppState, opp: Opportunity): boolean {
  return opp.scrapedAt > state.lastVisitAt;
}

/** Dernier run terminé (timestamp du header). */
export function selectLastRun(state: AppState): ScrapeRun | null {
  return state.runs[0] ?? null;
}

/** Mêmes champs, texte de l'annonce compris : la ligne lue n'apporte rien de neuf. */
function sameOpportunity(a: Opportunity, b: Opportunity): boolean {
  for (const k of Object.keys(b) as (keyof Opportunity)[]) if (a[k] !== b[k]) return false;
  return true;
}

/**
 * Ce qui a bougé dans la boîte d'un espace depuis qu'elle a été comptée :
 * `removed` l'a quittée (Wishlist, Ignorer, ajout à la main d'une annonce connue),
 * `added` y est revenu (annulation, retour dans l'Inbox). `tracked` = les offres
 * suivies au moment du comptage (par défaut celui du store ; l'Inbox passe celui
 * de sa propre vue).
 */
export function selectInboxDelta(
  state: AppState,
  space: Space,
  tracked: Record<string, true> = state.inbox[space].tracked,
): { removed: Opportunity[]; added: Opportunity[] } {
  const removed: Opportunity[] = [];
  const added: Opportunity[] = [];
  for (const id of Object.keys(state.applications)) {
    if (tracked[id]) continue;
    const o = state.opportunities[id];
    if (o && o.space === space) removed.push(o);
  }
  for (const id of Object.keys(tracked)) {
    if (state.applications[id]) continue;
    const o = state.opportunities[id];
    if (o && o.space === space) added.push(o);
  }
  return { removed, added };
}

/** Effectifs de la boîte d'un espace, à jour de ce qui a été trié depuis le comptage. */
export function selectInboxCounts(state: AppState, space: Space): InboxCounts {
  const { removed, added } = selectInboxDelta(state, space);
  if (removed.length === 0 && added.length === 0) return state.inbox[space].counts;
  const counts = { ...state.inbox[space].counts };
  const apply = (o: Opportunity, d: 1 | -1) => {
    counts[tierOf(o.score)] += d;
    if (isRelevant(o.score) && selectIsNew(state, o)) counts.fresh += d;
  };
  for (const o of removed) apply(o, -1);
  for (const o of added) apply(o, 1);
  return counts;
}

/** Badge Inbox de la sidebar : les signaux pertinents à trier (= vue par défaut de l'Inbox). */
export function selectInboxCount(state: AppState, space: Space): number {
  return relevantCount(selectInboxCounts(state, space));
}
