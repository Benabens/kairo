/**
 * Script de page (monde isolé). Posé par le manifeste dans toutes les fenêtres des domaines
 * d'ATS déclarés, ou à la demande — clic sur l'icône — dans l'onglet d'un formulaire hébergé
 * ailleurs (spec § 12.4). Il branche l'agent sur la page s'il y reconnaît un formulaire ; il
 * n'a ni jeton ni adresse de Kairo : tout passe par le service worker, qui ne le laisse viser
 * que le remplissage de son onglet.
 */
import type { FieldOutcome } from "@kairo/lib/copilot";
import type { PageCommand, PageRequest, PageRetry, Reply, StoredFile } from "../shared/messages";
import { createAshbyAdapter } from "./adapters/ashby";
import { createGenericAdapter } from "./adapters/generic";
import { createGreenhouseAdapter } from "./adapters/greenhouse";
import { createLeverAdapter } from "./adapters/lever";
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
const world = globalThis as unknown as { __kairoAgent?: true; __kairoListens?: true };

async function attach(): Promise<void> {
  if (world.__kairoAgent) return;
  // Une page est d'UNE plateforme au plus : le premier adaptateur qui la reconnaît la sert. Le
  // générique passe en dernier, et ne reconnaît qu'un formulaire qui a l'allure d'une candidature.
  const here = { url: new URL(location.href), doc: document };
  const adapter = [createGreenhouseAdapter(here), createLeverAdapter(here), createAshbyAdapter(here), createGenericAdapter(here)].find((a) => a.match() !== null);
  if (!adapter) return;
  world.__kairoAgent = true;
  let agent: Agent | null = null;
  const marks = createMarks(document, {
    resolve: (key) => agent?.anchor(key) ?? null,
    onChosen: (key) => transport.notify({ type: "chosen", key }),
  });
  agent = createAgent(adapter, transport, marks);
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

if (!world.__kairoListens) {
  world.__kairoListens = true;
  chrome.runtime.onMessage.addListener((message: PageRetry) => {
    if (message?.type === "sw.retry") void attach();
  });
}
void attach();
