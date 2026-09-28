"use client";

/**
 * Store client du Réseau — à côté de l'AppStore des offres (fichier séparé :
 * l'AppStore est partagé avec les chantiers timeline / landing).
 *
 * Pas d'écriture optimiste ici : les données sont petites, chaque action
 * serveur renvoie la photo fraîche (ou le détail de la fiche) et le store la
 * remplace. L'écran ne montre donc jamais un état absent de la base.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { todayIso } from "./labels";
import { useAppStore } from "../store";
import type { CaptureDraft } from "./capture";
import {
  addAffiliation,
  addFact,
  addInteraction,
  createGroup,
  createReminder,
  deleteFact,
  deleteGroup,
  deleteInteraction,
  fetchContactDetail,
  refreshNetwork,
  removeAffiliation,
  renameGroup,
  saveCapture,
  setGroupMembership,
  setReminderStatus,
  snoozeReminder,
  updateAffiliation,
  updateContact,
  type AffiliationInput,
  type ContactPatch,
  type ReseauResult,
} from "./actions";
const A = {
  addAffiliation, addFact, addInteraction, createGroup, createReminder, deleteFact, deleteGroup,
  deleteInteraction, fetchContactDetail, refreshNetwork, removeAffiliation, renameGroup, saveCapture,
  setGroupMembership, setReminderStatus, snoozeReminder, updateAffiliation, updateContact,
};
import { buildReminders, type ReminderItem } from "./reminders";
import type { NetworkLoad } from "./server";
import type {
  Contact,
  ContactDetail,
  FactKind,
  InteractionKind,
  NetworkSnapshot,
  RelationKind,
  ReminderKind,
  ReminderStatus,
} from "./types";

export interface NetworkState extends NetworkSnapshot {
  /** false = le Réseau n'a pas pu être lu (schéma absent, panne) : l'UI se tait. */
  available: boolean;
  details: Record<string, ContactDetail | "loading" | "error">;
  /** Fiche contact ouverte (id), comme `drawerId` pour les offres. */
  openId: string | null;
  captureOpen: boolean;
  /** Texte prérempli de la Capture (partage, ⌘K, ?text=). */
  captureSeed: string;
}

const EMPTY: NetworkSnapshot = {
  contacts: [],
  groups: [],
  organizations: [],
  reminders: [],
  links: [],
  linksAvailable: false,
  groupsAvailable: false,
};

export { todayIso };

export class NetworkStore {
  private state: NetworkState;
  private listeners = new Set<() => void>();

  constructor(
    initial: NetworkLoad | null,
    private absorb: (load: NetworkLoad) => void,
  ) {
    this.state = {
      ...(initial?.snapshot ?? EMPTY),
      available: initial !== null,
      details: {},
      openId: null,
      captureOpen: false,
      captureSeed: "",
    };
  }

  getState = (): NetworkState => this.state;

  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  private set(partial: Partial<NetworkState>): void {
    this.state = { ...this.state, ...partial };
    this.listeners.forEach((l) => l());
  }

  private applyLoad(load: NetworkLoad): void {
    this.set({ ...load.snapshot, available: true });
    this.absorb(load);
  }

  /** Applique le résultat d'une action ; toast d'erreur sinon. Renvoie le résultat. */
  private async apply(p: Promise<ReseauResult>, label: string): Promise<ReseauResult> {
    let r: ReseauResult;
    try {
      r = await p;
    } catch (err) {
      r = { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
    if (!r.ok) {
      toast.error(`${label} — ${r.error}`);
      return r;
    }
    if (r.network) this.applyLoad(r.network);
    if (r.detail) this.set({ details: { ...this.state.details, [r.detail.personId]: r.detail } });
    return r;
  }

  /* ---------------- Fiche ---------------- */

  openContact(id: string): void {
    this.set({ openId: id, captureOpen: false });
    void this.loadDetail(id);
  }

  closeContact(): void {
    this.set({ openId: null });
  }

  async loadDetail(id: string, force = false): Promise<void> {
    const cur = this.state.details[id];
    if (!force && cur && cur !== "error") return;
    this.set({ details: { ...this.state.details, [id]: "loading" } });
    const r = await A.fetchContactDetail(id).catch((err: unknown) => ({ ok: false as const, error: String(err) }));
    this.set({ details: { ...this.state.details, [id]: r.ok && r.detail ? r.detail : "error" } });
  }

  async refresh(): Promise<void> {
    const r = await A.refreshNetwork().catch(() => null);
    if (r?.ok && r.network) this.applyLoad(r.network);
  }

  /* ---------------- Capture ---------------- */

  openCapture(seed = ""): void {
    this.set({ captureOpen: true, captureSeed: seed, openId: null });
  }

  closeCapture(): void {
    this.set({ captureOpen: false, captureSeed: "" });
  }

  saveCapture(draft: CaptureDraft) {
    return this.apply(A.saveCapture(draft), "Capture non enregistrée");
  }

  /* ---------------- Contact ---------------- */

  updateContact(id: string, patch: ContactPatch) {
    return this.apply(A.updateContact(id, patch), "Fiche non enregistrée");
  }

  addFact(id: string, kind: FactKind, content: string) {
    return this.apply(A.addFact(id, kind, content), "Fait non enregistré");
  }

  deleteFact(id: string, factId: string) {
    return this.apply(A.deleteFact(id, factId), "Fait non supprimé");
  }

  addInteraction(id: string, input: { kind: InteractionKind; title: string | null; content: string | null; happenedAt: string | null }) {
    return this.apply(A.addInteraction(id, input), "Interaction non enregistrée");
  }

  deleteInteraction(id: string, interactionId: string) {
    return this.apply(A.deleteInteraction(id, interactionId), "Interaction non supprimée");
  }

  createReminder(id: string, input: { kind: ReminderKind; dueDate: string; angle: string | null }) {
    return this.apply(A.createReminder(id, input), "Rappel non enregistré");
  }

  setReminderStatus(reminderId: string, status: ReminderStatus, personId?: string) {
    return this.apply(A.setReminderStatus(reminderId, status, personId), "Rappel non mis à jour");
  }

  snoozeReminder(reminderId: string, personId?: string) {
    return this.apply(A.snoozeReminder(reminderId, personId), "Rappel non reporté");
  }

  /* ---------------- Groupes ---------------- */

  createGroup(name: string, memberIds: string[] = []) {
    return this.apply(A.createGroup(name, memberIds), "Groupe non créé");
  }

  renameGroup(id: string, name: string) {
    return this.apply(A.renameGroup(id, name), "Groupe non renommé");
  }

  deleteGroup(id: string) {
    return this.apply(A.deleteGroup(id), "Groupe non supprimé");
  }

  setMembership(groupId: string, personId: string, member: boolean) {
    return this.apply(A.setGroupMembership(groupId, personId, member), "Groupe non mis à jour");
  }

  /* ---------------- Liens ---------------- */

  addAffiliation(personId: string, input: AffiliationInput) {
    return this.apply(A.addAffiliation(personId, input), "Organisation non ajoutée");
  }

  updateAffiliation(
    linkId: string,
    patch: { relation?: RelationKind; role?: string | null; startDate?: string | null; endDate?: string | null; isPrimary?: boolean },
  ) {
    return this.apply(A.updateAffiliation(linkId, patch), "Lien non mis à jour");
  }

  removeAffiliation(linkId: string) {
    return this.apply(A.removeAffiliation(linkId), "Lien non retiré");
  }
}

/* ------------------------------------------------------------------ */
/* Contexte React                                                     */
/* ------------------------------------------------------------------ */

const Ctx = createContext<NetworkStore | null>(null);

export function NetworkStoreProvider({ initial, children }: { initial: NetworkLoad | null; children: ReactNode }) {
  const app = useAppStore();
  const ref = useRef<NetworkStore | null>(null);
  ref.current ??= new NetworkStore(initial, (load) => {
    app.absorb(load.opportunities);
    app.resetTrameCache();
  });
  // Offres des liens réseau (certaines hors snapshot : non scorées) → store des
  // offres, pour que « Offres ouvertes » puisse ouvrir leur fiche.
  useEffect(() => {
    if (initial?.opportunities.length) app.absorb(initial.opportunities);
  }, [app, initial]);
  return <Ctx.Provider value={ref.current}>{children}</Ctx.Provider>;
}

export function useNetworkStore(): NetworkStore {
  const s = useContext(Ctx);
  if (!s) throw new Error("useNetworkStore hors de NetworkStoreProvider");
  return s;
}

export function useNetworkState(): NetworkState {
  const store = useNetworkStore();
  const subscribe = useCallback((l: () => void) => store.subscribe(l), [store]);
  return useSyncExternalStore(subscribe, store.getState, store.getState);
}

/* ------------------------------------------------------------------ */
/* Sélecteurs                                                         */
/* ------------------------------------------------------------------ */

export function selectContact(s: NetworkState, id: string | null): Contact | null {
  return id ? s.contacts.find((c) => c.id === id) ?? null : null;
}

export function selectContactBySlug(s: NetworkState, slug: string): Contact | null {
  return s.contacts.find((c) => c.slug === slug) ?? null;
}

export function selectReminders(s: NetworkState): ReminderItem[] {
  return buildReminders(s.contacts, s.reminders, todayIso());
}
