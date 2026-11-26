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
import { read } from "../read";
import type { CaptureDraft } from "./capture";
import {
  addAffiliation,
  addFact,
  addPersonLink,
  addInteraction,
  createGroup,
  createReminder,
  deleteFact,
  deleteGroup,
  deleteInteraction,
  fetchContactDetail,
  refreshNetwork,
  removeAffiliation,
  removePersonLink,
  renameGroup,
  saveCapture,
  setContactTie,
  setGroupMembership,
  setReminderStatus,
  snoozeReminder,
  updateAffiliation,
  updateContact,
  updatePersonLink,
  type AffiliationInput,
  type ContactPatch,
  type ReseauResult,
} from "./actions";
const A = {
  addAffiliation, addFact, addInteraction, createGroup, createReminder, deleteFact, deleteGroup,
  deleteInteraction, fetchContactDetail, refreshNetwork, removeAffiliation, renameGroup, saveCapture,
  setGroupMembership, setReminderStatus, snoozeReminder, updateAffiliation, updateContact,
  setContactTie, addPersonLink, updatePersonLink, removePersonLink,
};
import { buildReminders, type ReminderItem } from "./reminders";
import type { NetworkLoad } from "./server";
import type {
  Contact,
  ContactDetail,
  FactKind,
  InteractionKind,
  LinkKind,
  NetworkSnapshot,
  RelationKind,
  ReminderKind,
  ReminderStatus,
  TieKind,
} from "./types";

export interface NetworkState extends NetworkSnapshot {
  /** false = le Réseau n'a pas pu être lu (schéma absent, panne) : l'UI se tait. */
  available: boolean;
  details: Record<string, ContactDetail | "loading" | "error">;
  /** Fiche contact ouverte (id), comme `drawerId` pour les offres. */
  openId: string | null;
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

  /** L'élément qui avait le focus avant la première fenêtre du Réseau : il le retrouve à la fermeture. */
  private opener: HTMLElement | null = null;

  constructor(
    initial: NetworkLoad | null,
    private hooks: {
      /** Offres des liens → store des offres (+ cache « Ton réseau ici » vidé). */
      absorb: (load: NetworkLoad) => void;
      /** Une seule fenêtre à la fois : ouvrir une fiche contact ferme la fiche d'offre. */
      closeOffer: () => void;
    },
  ) {
    this.state = {
      ...(initial?.snapshot ?? EMPTY),
      available: initial !== null,
      details: {},
      openId: null,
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
    if (load.linksIncluded) {
      this.set({ ...load.snapshot, available: true });
      this.hooks.absorb(load);
    } else {
      // Liens non relus (l'action ne pouvait pas les changer) : on garde les nôtres.
      const { links: _links, linksAvailable: _avail, ...rest } = load.snapshot;
      void _links;
      void _avail;
      this.set({ ...rest, available: true });
    }
  }

  private rememberOpener(): void {
    if (this.state.openId || typeof document === "undefined") return;
    const el = document.activeElement;
    // Un élément d'une autre fenêtre (fiche d'offre, ⌘K) n'est pas un point de retour : il disparaît.
    this.opener = el instanceof HTMLElement && el !== document.body && !el.closest(".modal-wrap, .cmdk") ? el : null;
  }

  private restoreFocus(): void {
    if (this.state.openId) return;
    const el = this.opener;
    this.opener = null;
    if (el?.isConnected) setTimeout(() => el.focus({ preventScroll: true }), 0);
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
    else if (r.network) {
      // L'action a pu toucher une fiche sans en renvoyer le détail (capture, rappel fait depuis
      // Aujourd'hui) : les détails en cache sont périmés ; la fiche ouverte est relue.
      this.set({ details: {} });
      if (this.state.openId) void this.loadDetail(this.state.openId, true);
    } else if (r.ok) {
      // Enregistré mais relecture échouée côté serveur : on relit tout.
      void this.refresh();
    }
    return r;
  }

  /* ---------------- Fiche ---------------- */

  openContact(id: string): void {
    this.rememberOpener();
    this.hooks.closeOffer();
    this.set({ openId: id });
    void this.loadDetail(id);
  }

  closeContact(): void {
    if (!this.state.openId) return;
    this.set({ openId: null });
    this.restoreFocus();
  }

  async loadDetail(id: string, force = false): Promise<void> {
    const cur = this.state.details[id];
    if (!force && cur && cur !== "error") return;
    this.set({ details: { ...this.state.details, [id]: "loading" } });
    const r = await read("contact-detail", id).catch((err: unknown) => ({ ok: false as const, error: String(err) }));
    this.set({ details: { ...this.state.details, [id]: r.ok && r.detail ? r.detail : "error" } });
  }

  async refresh(): Promise<void> {
    const r = await A.refreshNetwork().catch(() => null);
    if (r?.ok && r.network) this.applyLoad(r.network);
  }

  /* ---------------- Capture ---------------- */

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

  /* ---------------- Ce qu'il est pour toi, Personnes liées ---------------- */

  setTie(id: string, kind: TieKind | null, label: string | null) {
    return this.apply(A.setContactTie(id, kind, label), "Lien non enregistré");
  }

  /** La fiche de l'autre contact, si elle est en cache, est relue à sa prochaine ouverture. */
  private forget(id: string): void {
    if (!(id in this.state.details)) return;
    const { [id]: _gone, ...rest } = this.state.details;
    void _gone;
    this.set({ details: rest });
  }

  async addPersonLink(id: string, otherId: string, kind: LinkKind | null, how: string | null) {
    const r = await this.apply(A.addPersonLink(id, otherId, kind, how), "Lien non ajouté");
    if (r.ok) this.forget(otherId);
    return r;
  }

  async updatePersonLink(id: string, otherId: string, linkId: string, kind: LinkKind | null, how: string | null) {
    const r = await this.apply(A.updatePersonLink(id, linkId, kind, how), "Lien non mis à jour");
    if (r.ok) this.forget(otherId);
    return r;
  }

  async removePersonLink(id: string, otherId: string, linkId: string) {
    const r = await this.apply(A.removePersonLink(id, linkId), "Lien non retiré");
    if (r.ok) this.forget(otherId);
    return r;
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
  // Offres des liens réseau versées AVANT le premier rendu des écrans, au serveur comme au
  // navigateur : versées seulement dans l'effet ci-dessous, la page (hydratée après le shell,
  // derrière sa frontière de chargement) voyait des offres que le rendu serveur n'avait pas —
  // Aujourd'hui y gagnait une tâche « Postuler ou ignorer », l'hydratation échouait et React
  // refaisait tout l'arbre côté client (perf-2610, 26/10). `absorb` ignore ce qu'il connaît déjà.
  if (ref.current === null && initial?.opportunities.length) app.absorb(initial.opportunities);
  ref.current ??= new NetworkStore(initial, {
    absorb: (load) => {
      app.absorb(load.opportunities);
      app.resetOfferNetworkCache();
    },
    closeOffer: () => {
      if (app.getState().drawerId) app.closeDrawer();
    },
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
