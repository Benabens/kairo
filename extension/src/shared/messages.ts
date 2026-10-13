/**
 * Messages internes de l'extension. Trois parties : le script de page (un par onglet de
 * formulaire, sans jeton), le service worker (seul à tenir la session et à parler à
 * kairocareer.app), le panneau latéral (une vue).
 */
import type { AgentCommand, AgentNotice } from "../page/agent";

export type Method = "GET" | "POST" | "PUT" | "PATCH";

/** Fichier gardé sur l'appareil, tel qu'il voyage entre le service worker et une page. */
export interface StoredFile {
  name: string;
  type: string;
  /** Contenu en base64 (les messages de l'extension sont du JSON). */
  data: string;
  /** D'où il vient : choisi sur cet appareil (défaut), ou déposé dans le profil Kairo et lu à la demande. */
  origin?: "device" | "profile";
}

export type FileKind = "cv" | "cover_letter" | "transcript";

/**
 * Script de page → service worker. Le remplissage visé est toujours celui de SON document.
 * « hello » ne dit rien de la page : le service worker lit son adresse dans ce que Chrome
 * rapporte de l'émetteur, jamais dans le message (revue de sécurité du 08/10).
 */
export type PageRequest =
  | { type: "page.hello" }
  | { type: "page.api"; method: Method; path: string; body?: unknown }
  /** `owner` : le prénom et le nom du dossier, pour nommer un document lu dans le profil. */
  | { type: "page.file"; kind: FileKind; owner?: { first?: string | null; last?: string | null } }
  /** Sans valeur : lire. `null` : effacer (le clic n'a rien envoyé). */
  | { type: "page.stash"; value?: unknown }
  | { type: "page.notice"; notice: AgentNotice };

/** Panneau → service worker. */
export type PanelRequest =
  | { type: "panel.session" }
  | { type: "panel.login.start"; email: string }
  | { type: "panel.login.verify"; email: string; code: string }
  /** Appairage : le code affiché dans Kairo contre la session de l'extension. */
  | { type: "panel.login.pair"; code: string }
  | { type: "panel.logout" }
  /** Le remplissage de cet onglet, s'il y en a un. */
  | { type: "panel.run"; tabId: number }
  | { type: "panel.api"; method: Method; path: string; body?: unknown }
  | { type: "panel.command"; tabId: number; command: AgentCommand }
  | { type: "panel.file.set"; kind: FileKind; file: StoredFile }
  | { type: "panel.file.get"; kind: FileKind }
  | { type: "panel.file.clear"; kind: FileKind }
  /** Ce qui sera déposé : par document, le fichier de l'appareil et ce que le profil Kairo tient. */
  | { type: "panel.documents" }
  /** Rouvre l'onglet d'un remplissage vivant (reprise). */
  | { type: "panel.open"; runId: string }
  /** Mode générique : le site de cet onglet attend-il le oui de la personne ? */
  | { type: "panel.site"; tabId: number }
  /** Son oui : ce site (celui que la carte lui montrait), pour ce remplissage, dans cet onglet. */
  | { type: "panel.site.confirm"; tabId: number; site: string }
  /** File « À envoyer » : où en est-elle, vue de l'onglet de ce remplissage ? */
  | { type: "panel.queue"; tabId: number }
  /** Son geste : la candidature suivante de la file, devant elle. */
  | { type: "panel.queue.next"; tabId: number };

export type Request = PageRequest | PanelRequest;

/** Réponse uniforme : la donnée, ou une erreur dite en clair (jamais une exception brute). */
export type Reply<T = unknown> = { ok: true; data: T } | { ok: false; code: string; message: string };

/** Service worker → script de page. */
export interface PageCommand {
  type: "sw.command";
  command: AgentCommand;
}

/** Service worker → script de page : « représente-toi » (la personne vient de confirmer ce site). */
export interface PageRetry {
  type: "sw.retry";
}

/** Service worker → panneau (diffusé à toutes les pages de l'extension). */
export interface PanelNotice {
  type: "sw.notice";
  tabId: number;
  notice: AgentNotice;
}

/** Service worker → panneau : Kairo ne reconnaît plus cette session (déconnectée depuis l'app). */
export interface PanelSignedOut {
  type: "sw.signed_out";
  message: string;
}

/** kairocareer.app → extension (`externally_connectable`). Rien d'autre ne passe par là. */
export type ExternalRequest =
  | { type: "kairo:ping" }
  | { type: "kairo:batch"; batchId: string }
  /** Le même lot, mais une candidature à la fois (file « À envoyer »). */
  | { type: "kairo:queue"; batchId: string }
  | { type: "kairo:run"; runId: string };

/** Ce que l'extension répond au site : un seul type, partagé avec lui (`app/src/lib/copilot.ts`). */
export type { ExtensionReply as ExternalReply } from "@kairo/lib/copilot";
