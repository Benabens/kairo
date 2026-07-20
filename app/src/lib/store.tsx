"use client";

/**
 * Store client de session — optimistic UI par-dessus la photo initiale
 * fournie par `data.ts` (getBootstrapData). Chaque mutation est appliquée
 * localement PUIS répercutée en base via les `persist*` de `data.ts`
 * (no-op en mode mocks) : l'UI ne bloque jamais sur le réseau.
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
import {
  persistActivity,
  persistApplication,
  persistProfile,
  removeApplication,
  type BootstrapData,
} from "./data";
import { supabaseConfigured } from "./supabase";
import { referenceNowMs } from "./format";
import { APPLICATION_STATUS_LABELS } from "./constants";
import type {
  Activity,
  Application,
  ApplicationStatus,
  Opportunity,
  OpportunityWithApplication,
  Profile,
  ScrapeRun,
  Space,
} from "./types";

export interface AppState {
  /** Statique sur la session (le scraper est le seul écrivain). */
  opportunities: Record<string, Opportunity>;
  /** opportunityId -> candidature. Absent = encore dans l'inbox. */
  applications: Record<string, Application>;
  /** applicationId -> events, du plus récent au plus ancien. */
  activities: Record<string, Activity[]>;
  runs: ScrapeRun[];
  profile: Profile;
  lastVisitAt: string;
  scanning: boolean;
  /** Opportunité ouverte dans le drawer détail (null = fermé). */
  drawerId: string | null;
}

function nowIso(): string {
  return new Date(referenceNowMs()).toISOString();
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

  constructor(initial: BootstrapData) {
    this.state = {
      opportunities: Object.fromEntries(
        initial.opportunities.map((o) => [o.id, o]),
      ),
      applications: Object.fromEntries(
        initial.applications.map((a) => [a.opportunityId, a]),
      ),
      activities: initial.activities.reduce<Record<string, Activity[]>>(
        (acc, act) => {
          (acc[act.applicationId] ??= []).push(act);
          return acc;
        },
        {},
      ),
      runs: initial.runs,
      profile: initial.profile,
      lastVisitAt: initial.lastVisitAt,
      scanning: false,
      drawerId: null,
    };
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

  /**
   * Sérialise les écritures : FIFO strict (les FK application → activity
   * imposent l'ordre), un échec est signalé sans bloquer la suite.
   */
  private persist(op: () => Promise<void>): void {
    this.persistQueue = this.persistQueue.then(op).catch((err) => {
      console.error("[store] écriture Supabase échouée", err);
      toast.error("Synchro impossible — modification locale uniquement");
    });
  }

  private debounces = new Map<string, ReturnType<typeof setTimeout>>();

  /**
   * Regroupe les écritures nées de la frappe (notes, réglages) : une seule
   * écriture ~600 ms après la dernière modification, qui lit l'état du moment
   * — pas un aller-retour Supabase par caractère.
   */
  private persistDebounced(key: string, op: () => Promise<void>): void {
    clearTimeout(this.debounces.get(key));
    this.debounces.set(
      key,
      setTimeout(() => {
        this.debounces.delete(key);
        this.persist(op);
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
    this.set({
      activities: {
        ...this.state.activities,
        [applicationId]: [entry, ...(this.state.activities[applicationId] ?? [])],
      },
    });
    this.persist(() => persistActivity(entry));
  }

  private upsertApplication(
    app: Application,
    persist: "now" | "debounced" = "now",
  ): void {
    this.set({
      applications: { ...this.state.applications, [app.opportunityId]: app },
    });
    if (persist === "now") {
      this.persist(() => persistApplication(app));
    } else {
      this.persistDebounced(`app:${app.opportunityId}`, () => {
        const latest = this.state.applications[app.opportunityId];
        return latest ? persistApplication(latest) : Promise.resolve();
      });
    }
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
    };
    this.upsertApplication(app);
    this.pushActivity(
      app.id,
      "status_change",
      `Ajouté à la Wishlist depuis le feed (score ${opp.score}).`,
    );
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
    const { [opportunityId]: removed, ...rest } = this.state.applications;
    if (!removed) return;
    if (expectedStatus && removed.status !== expectedStatus) return;
    const activities = { ...this.state.activities };
    delete activities[removed.id];
    this.set({ applications: rest, activities });
    // Une écriture de notes en attente ne doit pas ressusciter la ligne.
    this.cancelDebounced(`app:${opportunityId}`);
    // La suppression emporte la timeline (on delete cascade).
    this.persist(() => removeApplication(removed.id));
  }

  /* ---------------- Kanban / drawer ---------------- */

  setStatus(opportunityId: string, status: ApplicationStatus): void {
    const app = this.state.applications[opportunityId];
    if (!app || app.status === status) return;
    const updated: Application = {
      ...app,
      status,
      appliedAt:
        status === "applied" && app.appliedAt === null
          ? nowIso().slice(0, 10)
          : app.appliedAt,
      lastContactAt: nowIso().slice(0, 10),
    };
    this.upsertApplication(updated);
    this.pushActivity(
      app.id,
      "status_change",
      `Passé en ${APPLICATION_STATUS_LABELS[status]}.`,
    );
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

  closeDrawer(): void {
    this.set({ drawerId: null });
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
        };
        this.set({ scanning: false, runs: [run, ...this.state.runs] });
        resolve("Scan terminé · aucune nouvelle opportunité (démo)");
      }, 1400);
    });
  }

  saveProfile(profile: Profile): void {
    this.set({ profile });
    this.persistDebounced("profile", () => persistProfile(this.state.profile));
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

/** Inbox : sans candidature, tri score décroissant. */
export function selectInbox(
  state: AppState,
  space: Space,
): OpportunityWithApplication[] {
  return Object.values(state.opportunities)
    .filter((o) => o.space === space && !state.applications[o.id])
    .sort((a, b) => b.score - a.score)
    .map((o) => withApplication(state, o));
}

/** Kanban : avec candidature (tous statuts, l'UI répartit). */
export function selectTracked(
  state: AppState,
  space: Space,
): OpportunityWithApplication[] {
  return Object.values(state.opportunities)
    .filter((o) => o.space === space && state.applications[o.id])
    .map((o) => withApplication(state, o));
}

export function selectIsNew(state: AppState, opp: Opportunity): boolean {
  return opp.scrapedAt > state.lastVisitAt;
}

/** Dernier run terminé (timestamp du header). */
export function selectLastRun(state: AppState): ScrapeRun | null {
  return state.runs[0] ?? null;
}

export function selectInboxCount(state: AppState, space: Space): number {
  return Object.values(state.opportunities).filter(
    (o) => o.space === space && !state.applications[o.id],
  ).length;
}
