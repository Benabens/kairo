/**
 * Script de page (monde isolé). Posé par le manifeste dans toutes les fenêtres des domaines
 * d'ATS déclarés, ou à la demande — clic sur l'icône — dans l'onglet d'un formulaire hébergé
 * ailleurs (spec § 12.4). Il branche l'agent sur la page s'il y reconnaît un formulaire ; il
 * n'a ni jeton ni adresse de Kairo : tout passe par le service worker, qui ne le laisse viser
 * que le remplissage de son onglet.
 */
import type { FieldOutcome } from "@kairo/lib/copilot";
import type { PageCommand, PageRequest, PageRetry, Reply, StoredFile } from "../shared/messages";
import { pickAdapter } from "./adapters/pick";
import { createAgent, type Agent, type Transport } from "./agent";
import { createMarks } from "./marks";

function send<T>(request: PageRequest): Promise<T> {
  return chrome.runtime.sendMessage(request).then((reply: Reply<T>) => {
    if (!reply?.ok) throw new Error(reply?.code ?? "offline");
    return reply.data;
  });
}

function toFile(stored: StoredFile | null): File | null {
  if (!stored) return null;
  const bytes = Uint8Array.from(atob(stored.data), (c) => c.charCodeAt(0));
  return new File([bytes], stored.name, { type: stored.type });
}

const transport: Transport = {
  // Rien de la page ne voyage : le service worker lit l'adresse de ce document chez Chrome.
  hello: () => send({ type: "page.hello" }),
  api: (method, path, body) => send({ type: "page.api", method, path, ...(body === undefined ? {} : { body }) }),
  file: async (kind, owner) => toFile(await send<StoredFile | null>({ type: "page.file", kind, ...(owner ? { owner } : {}) })),
  stash: (value) => send<FieldOutcome[] | null>({ type: "page.stash", ...(value === undefined ? {} : { value }) }),
  notify: (notice) => void send({ type: "page.notice", notice }).catch(() => undefined),
  onCommand: (handler) => {
    const listener = (message: PageCommand): void => {
      if (message?.type === "sw.command") handler(message.command);
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  },
};

// Les deux voies d'arrivée partagent le même monde isolé : le second script arrivé ne crée pas
// un second agent (deux relevés, deux écritures de chaque champ). Une page où rien n'a été
// reconnu — ou que le service worker n'admet pas encore — ne retient rien : un clic plus tard,
// ou le oui de la personne pour ce site (`sw.retry`), vaut encore.
// Après un rechargement de l'extension, le script d'avant est mort (son contexte est invalidé)
// mais ce qu'il a posé ici peut rester : le script réinjecté prend sa place (point 28).
// Une version d'avant (0.4.2 et avant) y laissait `true` : ce script-là est mort avec elle.
type Holder = { alive: () => boolean; dispose: () => void };
const world = globalThis as unknown as { __kairoAgent?: Holder | true; __kairoListens?: (() => boolean) | true };
// Le moteur de CE script : celui d'un script mort n'a plus d'identifiant.
const runtime = chrome.runtime;
const alive = (): boolean => {
  try {
    return Boolean(runtime?.id);
  } catch {
    return false;
  }
};

async function attach(): Promise<void> {
  const held = typeof world.__kairoAgent === "object" ? world.__kairoAgent : null;
  if (held?.alive()) return;
  try {
    // Le calque et l'agent du script mort : son code à lui, qui peut échouer — jamais bloquant.
    held?.dispose();
  } catch {
    // Volontairement muet : il ne reste qu'à prendre sa place.
  }
  world.__kairoAgent = undefined;
  const adapter = pickAdapter({ url: new URL(location.href), doc: document });
  if (!adapter) return;
  let agent: Agent | null = null;
  const marks = createMarks(document, {
    resolve: (key) => agent?.anchor(key) ?? null,
    onChosen: (key) => transport.notify({ type: "chosen", key }),
  });
  agent = createAgent(adapter, transport, marks);
  world.__kairoAgent = {
    alive,
    dispose: () => {
      agent?.stop();
      marks.destroy();
    },
  };
  // Une erreur de l'agent ne doit jamais laisser une page à moitié écrite déclarée remplie :
  // l'état du remplissage reste celui du dernier appel réussi, le panneau le montre.
  const attached = await agent.start().catch(() => true);
  if (!attached) {
    // Ce document ne sert (encore) aucun remplissage : rien ne reste, tout peut recommencer.
    agent.stop();
    marks.destroy();
    world.__kairoAgent = undefined;
  }
}

// L'écoute posée par un script mort n'entend plus rien : le script vivant pose la sienne.
const listens = world.__kairoListens;
if (!(typeof listens === "function" && listens())) {
  world.__kairoListens = alive;
  chrome.runtime.onMessage.addListener((message: PageRetry) => {
    if (message?.type === "sw.retry") void attach();
  });
}
void attach();
