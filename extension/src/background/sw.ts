/**
 * Service worker de l'extension. Seul à tenir la session et à parler à kairocareer.app ;
 * ne garde RIEN en mémoire entre deux réveils (Chrome l'arrête après 30 s d'inactivité) :
 * tout ce qu'il sait est en base, dans `chrome.storage.session` (jeton d'accès) ou
 * `chrome.storage.local` (onglet ↔ remplissage, marque du clic, file : ils survivent à un
 * rechargement de l'extension — test du 17/10, point 28 ; jeton de rafraîchissement, documents).
 *
 * Il ne clique rien, n'écrit dans aucune page : il relaie.
 */
import type { PairedSession, RunSummary, RunView } from "@kairo/lib/copilot";
import { PROVIDERS, runCounts, TERMINAL_STATES } from "@kairo/lib/copilot";
import { API_BASE, VERSION } from "../shared/config";
import { adaptedCvFile, isProfileKind, PROFILE_KINDS, profileFile, type DocumentsState, type Owner, type ProfileKind } from "../shared/documents";
import type { ExternalReply, ExternalRequest, FileKind, PageCommand, PageRetry, PanelNotice, PanelSignedOut, Reply, Request, StoredFile } from "../shared/messages";
import { admits, confirmSite, isAggregator, keeps, pageOf, pendingSite, refreshed, runForJob, type Binding } from "./binding";
import { pageCall, panelPath } from "./calls";
import { needsInjection } from "./inject";
import { unhandledPlatform } from "./platform";
import { advance, followerOf, queueView, readQueue, startQueue, type Queue } from "./queue";
import { createSession, type Tokens } from "./session";

const API = `${API_BASE}/api/copilot`;

const session = createSession(
  {
    read: async () => ({
      ...(await chrome.storage.session.get(["access_token", "expires_at"])),
      ...(await chrome.storage.local.get(["refresh_token", "email"])),
    }),
    write: async (t, email) => {
      await chrome.storage.session.set({ access_token: t.access_token, expires_at: t.expires_at });
      await chrome.storage.local.set({ refresh_token: t.refresh_token, ...(email ? { email } : {}) });
    },
    clear: async () => {
      await chrome.storage.session.remove(["access_token", "expires_at"]);
      await chrome.storage.local.remove(["refresh_token", "email"]);
    },
  },
  async (refresh_token) => {
    const res = await fetch(`${API}/auth/refresh`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refresh_token }) });
    return res.ok ? ((await res.json()) as Tokens) : null;
  },
);

// Jetons et documents de la personne : jamais lisibles d'un script de page, même le nôtre.
void chrome.storage.local.setAccessLevel?.({ accessLevel: "TRUSTED_CONTEXTS" }).catch(() => undefined);

const fail = (code: string, message: string): Reply<never> => ({ ok: false, code, message });

/**
 * Appel de l'API de Kairo. Jamais d'attente d'un modèle ici : tout passe par la file.
 *
 * Un jeton refusé (401) : soit il a expiré en route — un échange suffit, l'appel est rejoué une
 * fois ; soit Kairo ne reconnaît plus cette session (déconnectée depuis l'app) — alors on ne
 * garde pas un jeton refusé, et le panneau redemande un code.
 */
const OFFLINE = "Kairo est injoignable. Vérifie ta connexion.";

async function api<T>(method: string, path: string, body?: unknown, anonymous = false): Promise<Reply<T>> {
  let token: string | null = null;
  if (!anonymous) {
    // Au réveil de Chrome il n'y a plus de jeton d'accès : il se redemande, par le réseau. Une
    // panne à ce moment-là est une panne — ni une exception sans réponse, ni une déconnexion.
    try {
      token = await session.accessToken();
    } catch {
      return fail("offline", OFFLINE);
    }
    if (!token) return fail("unauthenticated", "Connecte l'extension à Kairo dans le panneau.");
  }
  for (let attempt = 0; ; attempt += 1) {
    let res: Response;
    try {
      res = await fetch(`${API}${path}`, {
        method,
        headers: { "Content-Type": "application/json", "X-Kairo-Extension": VERSION, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch {
      return fail("offline", OFFLINE);
    }
    const data = (await res.json().catch(() => null)) as { error?: { code: string; message: string } } | null;
    if (res.ok) return { ok: true, data: data as T };
    if (res.status === 401 && !anonymous) {
      try {
        token = attempt === 0 ? await session.forceRefresh() : null;
      } catch {
        return fail("offline", OFFLINE);
      }
      if (token) continue;
      const message = data?.error?.message ?? "Reconnecte l'extension à Kairo.";
      await session.signOut();
      void chrome.runtime.sendMessage({ type: "sw.signed_out", message } satisfies PanelSignedOut).catch(() => undefined);
      return fail("unauthenticated", message);
    }
    return fail(data?.error?.code ?? "server", data?.error?.message ?? "Kairo ne répond pas.");
  }
}

// --- onglet ↔ remplissage -------------------------------------------------------------
// Dans `storage.local`, pas `storage.session` : la session est vidée quand l'extension est
// rechargée ou mise à jour, et l'envoi d'un formulaire resté ouvert n'était plus vu (5 sur 9 le
// 13/10, point 28). Un numéro d'onglet ne vaut que pour une session du navigateur : tout est
// effacé à son démarrage (`onStartup`).
const tabStore = chrome.storage.local;
const QUEUE_KEY = "queue";
const tabKey = (tabId: number): string => `tab:${tabId}`;
const stashKey = (runId: string): string => `stash:${runId}`;
/** Ce qui ne vaut que pour une session du navigateur : rattachements, marques de clic, file. */
const forgottenAtStartup = (key: string): boolean => key.startsWith("tab:") || key.startsWith("stash:") || key === QUEUE_KEY;
/** L'onglet d'une clé de rattachement (`tab:<numéro>`) ; null pour toute autre clé. */
const tabIdOf = (key: string): number | null => (key.startsWith("tab:") && Number.isInteger(Number(key.slice(4))) ? Number(key.slice(4)) : null);

async function bindingOf(tabId: number): Promise<Binding | null> {
  const stored = (await tabStore.get(tabKey(tabId)))[tabKey(tabId)] as Binding | undefined;
  return stored && typeof stored === "object" && typeof stored.runId === "string" ? stored : null;
}

async function bind(tabId: number, binding: Binding): Promise<void> {
  await tabStore.set({ [tabKey(tabId)]: binding });
  // Un onglet déchargé par Chrome (Memory Saver) perdrait tout ce qui y est écrit.
  await chrome.tabs.update(tabId, { autoDiscardable: false }).catch(() => undefined);
}

/**
 * Le rattachement de l'onglet, remis d'accord avec le serveur : l'annonce du remplissage telle
 * qu'il la tient MAINTENANT (`refreshed`, binding.ts). null : pas de rattachement, ou serveur
 * injoignable — dans le doute, rien ne se confirme ni ne s'admet hors d'une annonce.
 */
async function freshBinding(tabId: number, known?: Binding): Promise<Binding | null> {
  const bound = known ?? (await bindingOf(tabId));
  if (!bound) return null;
  const view = await api<RunView>("GET", `/runs/${bound.runId}`);
  if (!view.ok) return null;
  const next = refreshed(bound, view.data.run.jobRef);
  if (next !== bound) await bind(tabId, next);
  return next;
}

/** La personne a cliqué le bouton final de ce remplissage : l'agent en a gardé le relevé. */
async function clicked(runId: string): Promise<boolean> {
  return ((await tabStore.get(stashKey(runId)))[stashKey(runId)] ?? null) !== null;
}

async function badge(tabId: number, view: RunView | undefined): Promise<void> {
  if (!view?.fields) return;
  const n = runCounts(view.fields).unreviewed;
  await chrome.action.setBadgeText({ tabId, text: n ? String(n) : "" }).catch(() => undefined);
  await chrome.action.setBadgeBackgroundColor({ tabId, color: "#3b3f4a" }).catch(() => undefined);
}

/** Le remplissage est sur une plateforme que le copilote ne sait pas remplir : le panneau le dit. */
async function markUnhandled(runId: string, platform: string): Promise<void> {
  const provider = (PROVIDERS as readonly string[]).includes(platform) ? { provider: platform } : {};
  await api("PATCH", `/runs/${runId}`, { state: "blocked", blockedReason: "unsupported", ...provider });
}

async function openRun(run: RunSummary): Promise<number | null> {
  if (!run.openUrl || !/^https:\/\//.test(run.openUrl)) return null;
  const tab = await chrome.tabs.create({ url: run.openUrl, active: true });
  if (tab.id === undefined) return null;
  // Rattaché à l'onglet, pas encore à un document : celui qui s'y présentera devra être cette annonce.
  await bind(tab.id, { runId: run.id, jobRef: run.jobRef });
  // Une plateforme d'ATS que le copilote ne remplit pas encore (Workday…) : aucun script de page
  // n'y parlera — le panneau le dit tout de suite au lieu de « Ouverture… » à vie (point 31).
  // L'onglet reste ouvert : elle remplit à la main, la candidature reste suivie.
  const unhandled = unhandledPlatform(run.openUrl);
  if (unhandled) {
    void markUnhandled(run.id, unhandled);
    return tab.id;
  }
  // Signe de vie, sans changer l'état : l'onglet de ce remplissage est ouvert. Sur un site que
  // Kairo ne connaît pas, aucun script de page ne parle avant le oui de la personne — sans ce
  // signe, le remplissage passerait pour jamais ouvert pendant qu'elle se connecte (30 min, serveur).
  void api("PATCH", `/runs/${run.id}`, {});
  return tab.id;
}

// --- documents : choisis sur l'appareil, ou déposés dans le profil Kairo ---------------
const fileKey = (kind: FileKind): string => `file:${kind}`;

async function deviceFile(kind: FileKind): Promise<StoredFile | null> {
  return ((await chrome.storage.local.get(fileKey(kind)))[fileKey(kind)] as StoredFile | undefined) ?? null;
}

async function download(url: string): Promise<{ ok: boolean; bytes: Uint8Array }> {
  const res = await fetch(url, { credentials: "omit", cache: "no-store" });
  return { ok: res.ok, bytes: new Uint8Array(await res.arrayBuffer()) };
}

/**
 * Le document à déposer. Le CV adapté à l'offre de CE remplissage (« Mon CV » adapté) passe
 * devant tout ; puis celui que la personne a choisi sur cet appareil ; sinon celui qu'elle a
 * déposé dans Kairo (CV, relevé de notes), lu à la demande par un lien court — jamais gardé
 * ici, jamais écrit dans un journal.
 */
async function getFile(kind: FileKind, owner?: Owner, runId?: string): Promise<StoredFile | null> {
  if (kind === "cv" && runId) {
    const adapted = await adaptedCvFile(owner, {
      apiBase: API_BASE,
      link: async () => {
        const reply = await api<unknown>("GET", `/documents/cv?run=${encodeURIComponent(runId)}`);
        return reply.ok ? reply.data : null;
      },
      download,
    });
    if (adapted) return adapted;
  }
  const device = await deviceFile(kind);
  if (device || !isProfileKind(kind)) return device;
  return profileFile(kind, owner, {
    apiBase: API_BASE,
    link: async (wanted) => {
      const reply = await api<unknown>("GET", `/documents/${wanted}`);
      return reply.ok ? reply.data : null;
    },
    download,
  });
}

/** Ce qui sera déposé, document par document : le panneau le dit avant de remplir. */
async function documentsState(): Promise<DocumentsState> {
  const stored = await api<{ documents?: Partial<Record<ProfileKind, boolean>> }>("GET", "/documents");
  const state = {} as DocumentsState["documents"];
  for (const kind of PROFILE_KINDS) {
    state[kind] = { device: (await deviceFile(kind))?.name ?? null, profile: stored.ok && stored.data.documents?.[kind] === true };
  }
  return { reachable: stored.ok, documents: state };
}

// --- messages ---------------------------------------------------------------------------
async function onPage(req: Extract<Request, { type: `page.${string}` }>, tabId: number, sender: chrome.runtime.MessageSender): Promise<Reply> {
  const bound = await bindingOf(tabId);
  if (req.type === "page.hello" && bound && unhandledPlatform(sender.url)) {
    // Le script de page posé (au clic) sur une plateforme que le copilote ne mène pas au bout
    // (Workday) : il ne sert aucun remplissage, et le panneau dit pourquoi (point 31).
    await markUnhandled(bound.runId, unhandledPlatform(sender.url)!);
    return { ok: true, data: null };
  }
  if (req.type === "page.hello") {
    // Mode générique : la personne a dit oui à CE site pour ce remplissage (qui n'a pas d'annonce
    // reconnue) — document principal, https, même origine. Toutes les règles : binding.ts.
    if (bound && admits(bound, sender)) {
      // … si le serveur ne lui connaît toujours aucune annonce : un remplissage qui en a gagné une
      // en route ne se sert plus que sur elle (plus bas), son ancien oui ne vaut plus.
      const fresh = await freshBinding(tabId, bound);
      if (fresh && admits(fresh, sender)) {
        await bind(tabId, { ...fresh, documentId: sender.documentId });
        return { ok: true, data: { runId: fresh.runId } };
      }
    }
    const current = (await bindingOf(tabId)) ?? bound;
    // Qui est ce document ? Son adresse RÉELLE le dit (celle que Chrome rapporte), pas lui.
    const page = pageOf(sender);
    if (!page) return { ok: true, data: null };
    let next = current && keeps(current, page, await clicked(current.runId)) ? current : null;
    if (!next && page.jobRef) {
      // Onglet ouvert par la personne elle-même, ou reprise : un remplissage vivant vise-t-il CETTE annonce ?
      const live = await api<{ runs: RunSummary[] }>("GET", "/runs?live=1");
      const run = live.ok ? runForJob(live.data.runs, page.jobRef) : null;
      if (run) next = { runId: run.id, jobRef: run.jobRef };
    }
    if (!next) return { ok: true, data: null };
    await bind(tabId, { ...next, documentId: sender.documentId });
    return { ok: true, data: { runId: next.runId } };
  }
  // Seul le document admis par « hello » parle pour le remplissage : ni un cadre de l'onglet,
  // ni la page suivante tant qu'elle ne s'est pas présentée.
  if (!bound?.documentId || bound.documentId !== sender.documentId) return fail("not_found", "Aucun remplissage pour ce document.");
  const runId = bound.runId;
  if (req.type === "page.api") {
    // Le script de page ne peut viser QUE son propre remplissage, par ses cinq appels.
    if (!pageCall(req.method, req.path)) return fail("invalid", "Appel refusé.");
    const reply = await api<RunView>(req.method, `/runs/${runId}${req.path}`, req.body);
    if (reply.ok) await badge(tabId, reply.data);
    // Envoyée : la marque du clic a servi, elle ne reste pas sur l'appareil.
    if (reply.ok && req.method === "POST" && req.path === "/submitted") await tabStore.remove(stashKey(runId));
    return reply;
  }
  if (req.type === "page.file") return { ok: true, data: await getFile(req.kind, req.owner, runId) };
  if (req.type === "page.stash") {
    if (req.value === null) await tabStore.remove(stashKey(runId));
    else if (req.value !== undefined) await tabStore.set({ [stashKey(runId)]: req.value });
    return { ok: true, data: (await tabStore.get(stashKey(runId)))[stashKey(runId)] ?? null };
  }
  // page.notice : relayé au panneau (toute page de l'extension qui écoute).
  void chrome.runtime.sendMessage({ type: "sw.notice", tabId, notice: req.notice } satisfies PanelNotice).catch(() => undefined);
  return { ok: true, data: null };
}

async function onPanel(req: Extract<Request, { type: `panel.${string}` }>): Promise<Reply> {
  switch (req.type) {
    case "panel.session":
      return { ok: true, data: (await session.accessToken()) ? { email: await session.email() } : null };
    case "panel.login.start":
      return api("POST", "/auth/start", { email: req.email }, true);
    case "panel.login.verify": {
      const reply = await api<Tokens>("POST", "/auth/verify", { email: req.email, code: req.code }, true);
      if (!reply.ok) return reply;
      await session.signIn(reply.data, req.email);
      return { ok: true, data: { email: req.email } };
    }
    case "panel.login.pair": {
      const reply = await api<PairedSession>("POST", "/auth/pair", { code: req.code }, true);
      if (!reply.ok) return reply;
      const { email, access_token, refresh_token, expires_at } = reply.data;
      await session.signIn({ access_token, refresh_token, expires_at: expires_at ?? Math.floor(Date.now() / 1000) + 3000 }, email);
      return { ok: true, data: { email } };
    }
    case "panel.logout":
      // La session est fermée côté Kairo (plus aucun jeton de cette extension ne vaut), puis oubliée ici.
      if (await session.accessToken()) await api("POST", "/auth/logout");
      await session.signOut();
      return { ok: true, data: null };
    case "panel.run":
      return { ok: true, data: (await bindingOf(req.tabId))?.runId ?? null };
    case "panel.unhandled": {
      // L'adresse n'est lisible qu'après le clic sur l'icône (qui ouvre ce panneau), ou sur un hôte déclaré.
      const tab = await chrome.tabs.get(req.tabId).catch(() => null);
      return { ok: true, data: unhandledPlatform(tab?.url) };
    }
    case "panel.api":
      return panelPath(req.path) ? api(req.method, req.path, req.body) : fail("invalid", "Appel refusé.");
    case "panel.command": {
      // Au document du remplissage, pas aux autres cadres de l'onglet.
      const documentId = (await bindingOf(req.tabId))?.documentId;
      if (documentId) await chrome.tabs.sendMessage(req.tabId, { type: "sw.command", command: req.command } satisfies PageCommand, { documentId }).catch(() => undefined);
      return { ok: true, data: null };
    }
    case "panel.file.set":
      await chrome.storage.local.set({ [fileKey(req.kind)]: req.file });
      return { ok: true, data: { name: req.file.name } };
    case "panel.file.get": {
      const f = await deviceFile(req.kind);
      return { ok: true, data: f ? { name: f.name } : null };
    }
    case "panel.file.clear":
      await chrome.storage.local.remove(fileKey(req.kind));
      return { ok: true, data: null };
    case "panel.documents":
      return { ok: true, data: await documentsState() };
    case "panel.site": {
      // L'adresse de l'onglet n'est lisible qu'après le clic sur l'icône (ou sur un hôte déclaré).
      const tab = await chrome.tabs.get(req.tabId).catch(() => null);
      // Arrivée en route sur une plateforme que même le mode générique ne mène pas au bout
      // (Workday, depuis le « Postuler » d'un agrégateur — point 31) : rien à proposer, on le dit.
      const unhandled = unhandledPlatform(tab?.url);
      const bound = await freshBinding(req.tabId);
      if (unhandled && bound) {
        await markUnhandled(bound.runId, unhandled);
        return { ok: true, data: null };
      }
      // D'après ce que le SERVEUR dit maintenant de l'annonce du remplissage ; injoignable : rien à proposer.
      const site = pendingSite(bound, tab?.url);
      // Un agrégateur ne se confirme jamais : le panneau dit d'aller d'abord chez l'employeur.
      return { ok: true, data: site ? { site, aggregator: isAggregator(tab?.url) } : null };
    }
    case "panel.site.confirm": {
      const tab = await chrome.tabs.get(req.tabId).catch(() => null);
      // Le oui vaut pour le site que la carte montrait, et seulement si le remplissage n'a
      // toujours aucune annonce côté serveur (lu à l'instant ; injoignable : refusé).
      const next = confirmSite(await freshBinding(req.tabId), tab?.url, req.site);
      if (!next) return fail("invalid", "Kairo ne peut pas remplir cette page.");
      await bind(req.tabId, next);
      // Le script de page est peut-être déjà là (hôte déclaré, ou posé au clic sur l'icône) : il
      // se représente. Sinon on le pose — dans le document principal seulement.
      await injectOnDemand(req.tabId, tab?.url);
      await chrome.tabs.sendMessage(req.tabId, { type: "sw.retry" } satisfies PageRetry, { frameId: 0 }).catch(() => undefined);
      return { ok: true, data: { site: next.site } };
    }
    case "panel.queue": {
      const queue = await queueNow();
      const runId = (await bindingOf(req.tabId))?.runId;
      if (!queue || !runId || !queue.seen.includes(runId)) return { ok: true, data: null };
      const live = await liveOf(queue.batchId);
      return live.ok ? { ok: true, data: queueView(queue, runId, live.data.runs) } : live;
    }
    case "panel.queue.next": {
      const queue = await queueNow();
      const runId = (await bindingOf(req.tabId))?.runId;
      if (!queue || !runId || !queue.seen.includes(runId)) return fail("invalid", "Cette candidature ne fait pas partie d'une file en cours.");
      const live = await liveOf(queue.batchId);
      if (!live.ok) return live;
      const next = await openFollower(queue, runId, live.data.runs);
      if (next) await tabStore.set({ [QUEUE_KEY]: next });
      return { ok: true, data: { opened: next !== null } };
    }
    case "panel.open": {
      const reply = await api<RunView>("GET", `/runs/${req.runId}`);
      if (!reply.ok) return reply;
      return { ok: true, data: { tabId: await openRun(reply.data.run) } };
    }
  }
}

chrome.runtime.onMessage.addListener((req: Request, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return false;
  // Une page de l'extension (panneau) se reconnaît à son adresse, que Chrome pose lui-même : un
  // script de page ne peut pas la contrefaire. Lui ne peut envoyer que des messages « page. ».
  const fromPanel = sender.url?.startsWith(chrome.runtime.getURL("")) ?? false;
  const tabId = sender.tab?.id;
  let work: Promise<Reply>;
  if (req.type.startsWith("panel.")) {
    work = fromPanel ? onPanel(req as Extract<Request, { type: `panel.${string}` }>) : Promise.resolve(fail("invalid", "Appel refusé."));
  } else if (fromPanel || tabId === undefined) {
    work = Promise.resolve(fail("invalid", "Message sans onglet."));
  } else {
    work = onPage(req as Extract<Request, { type: `page.${string}` }>, tabId, sender);
  }
  work.then(respond, () => respond(fail("server", "Erreur interne.")));
  return true;
});

/** L'onglet encore ouvert qui sert ce remplissage, s'il y en a un. */
async function tabOfRun(runId: string): Promise<number | null> {
  const stored = await tabStore.get(null);
  for (const [key, value] of Object.entries(stored)) {
    const id = (value as Binding | undefined)?.runId === runId ? tabIdOf(key) : null;
    if (id !== null && (await chrome.tabs.get(id).catch(() => null))) return id;
  }
  return null;
}

/**
 * « Ouvrir dans le copilote » sur une candidature dont le remplissage vit encore (onglet fermé :
 * `interrupted` ; ou resté ouvert ailleurs) : son onglet revient au premier plan, sinon le
 * formulaire est rouvert et rattaché à CE remplissage. Rien n'est créé, rien n'est écrit ici.
 */
async function resumeRun(runId: string): Promise<{ ok: true; opened: number } | { ok: false; code: string }> {
  const view = await api<RunView>("GET", `/runs/${runId}`);
  if (!view.ok) return { ok: false, code: view.code };
  if (TERMINAL_STATES.includes(view.data.run.state)) return { ok: true, opened: 0 };
  return { ok: true, opened: (await showRun(view.data.run)) ? 1 : 0 };
}

/**
 * Le formulaire d'un remplissage, devant la personne : son onglet s'il est encore ouvert
 * (jamais un second onglet sur le même formulaire), sinon un onglet neuf rattaché à lui.
 */
async function showRun(run: RunSummary): Promise<boolean> {
  const tabId = await tabOfRun(run.id);
  if (tabId === null) return (await openRun(run)) !== null;
  const tab = await chrome.tabs.update(tabId, { active: true }).catch(() => null);
  if (tab?.windowId !== undefined) await chrome.windows.update(tab.windowId, { focused: true }).catch(() => undefined);
  return true;
}

// --- file « À envoyer » : un lot dont les candidatures passent une par une ---------------
const queueNow = async (): Promise<Queue | null> => readQueue((await tabStore.get(QUEUE_KEY))[QUEUE_KEY]);
const liveOf = (batchId: string): Promise<Reply<{ runs: RunSummary[] }>> => api<{ runs: RunSummary[] }>("GET", `/runs?live=1&batch=${batchId}`);

/**
 * Met devant la personne la candidature qui suit `runId` dans la file (son onglet s'il existe
 * déjà, sinon un onglet neuf) et rend la file avancée ; null : plus rien à ouvrir. Une
 * candidature sans adresse sûre est sautée.
 */
async function openFollower(queue: Queue, runId: string, live: RunSummary[]): Promise<Queue | null> {
  let from = runId;
  for (let q = queue, tries = 0; tries <= live.length; tries += 1) {
    const next = followerOf(q, from, live);
    if (!next) return null;
    q = advance(q, next.id);
    if (await showRun(next)) return q;
    from = next.id;
  }
  return null;
}

// Le site ne peut dire que quatre choses : « es-tu là ? », « ce lot existe » (spec § 12.1),
// « enchaîne ce lot, une candidature à la fois » et « reprends ce remplissage ». L'identifiant est
// relu côté serveur, sous la session de l'extension.
const ID = /^[0-9a-f-]{36}$/i;
const idOf = (value: unknown): string | null => (typeof value === "string" && ID.test(value) ? value : null);

/**
 * La réponse à une demande du site. TOUTE demande en reçoit une : un message inconnu de cette
 * version (`unsupported`), mal formé (`invalid`), une panne — jamais le silence, que le site
 * ne sait pas distinguer d'une extension absente.
 */
async function answerSite(req: ExternalRequest | null): Promise<ExternalReply> {
  const type = (req as { type?: unknown } | null)?.type;
  if (type === "kairo:ping") return { ok: true, version: VERSION, paired: await session.paired() };
  if (type === "kairo:run") {
    const runId = idOf((req as { runId?: unknown }).runId);
    return runId ? resumeRun(runId) : { ok: false, code: "invalid", version: VERSION };
  }
  if (type !== "kairo:batch" && type !== "kairo:queue") return { ok: false, code: "unsupported", version: VERSION };
  const batchId = idOf((req as { batchId?: unknown }).batchId);
  if (!batchId) return { ok: false, code: "invalid", version: VERSION };
  const live = await liveOf(batchId);
  if (!live.ok) return { ok: false, code: live.code };
  if (type === "kairo:queue") {
    const started = startQueue(batchId, live.data.runs);
    if (!started) return { ok: true, opened: 0, queued: 0 };
    let queue: Queue | null = started.queue;
    // La première n'a pas d'adresse sûre : la file commence à la suivante qui en a une.
    if (!(await showRun(started.first))) queue = await openFollower(started.queue, started.first.id, live.data.runs);
    if (queue) await tabStore.set({ [QUEUE_KEY]: queue });
    return { ok: true, opened: queue ? 1 : 0, queued: queue ? started.queue.total : 0 };
  }
  let opened = 0;
  // Un lot peut reprendre un remplissage déjà ouvert (il l'a rejoint côté Kairo) : son onglet revient devant.
  for (const run of live.data.runs) if (await showRun(run)) opened += 1;
  return { ok: true, opened };
}

chrome.runtime.onMessageExternal.addListener((req: ExternalRequest | null, sender, respond) => {
  // Seul le site de Kairo est écouté (`externally_connectable`) : à tout autre, rien.
  if (!sender.url || new URL(sender.url).origin !== new URL(API_BASE).origin) return false;
  void answerSite(req).then(respond, () => respond({ ok: false, code: "server", version: VERSION } satisfies ExternalReply));
  return true;
});

/**
 * Formulaire hébergé hors des domaines déclarés (le site d'un employeur) : le clic sur l'icône
 * donne accès à CET onglet, le temps d'y poser le script de page (`activeTab` + `scripting`,
 * spec § 12.4 — ni `<all_urls>` ni `tabs`). Une page déjà servie par le script du manifeste
 * n'en reçoit pas un second, et le script refuse de toute façon de tourner deux fois. Un échec
 * (page que Chrome ferme aux extensions, accès non accordé) ne dit rien : le panneau montre
 * « aucune candidature sur cette page ».
 */
async function injectOnDemand(tabId: number, url: string | undefined): Promise<void> {
  const declared = (chrome.runtime.getManifest().content_scripts ?? []).flatMap((script) => script.matches ?? []);
  if (!needsInjection(url, declared)) return;
  try {
    // Le document principal seulement : c'est le seul qui puisse servir un remplissage.
    await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
  } catch {
    // Volontairement muet.
  }
}

// Le panneau s'ouvre sur un geste (clic sur l'icône) — jamais tout seul (spec § 9.1).
chrome.action.onClicked.addListener((tab) => {
  if (tab.id === undefined) return;
  void chrome.sidePanel.open({ tabId: tab.id });
  void chrome.sidePanel.setOptions({ tabId: tab.id, path: `panel.html?tab=${tab.id}`, enabled: true });
  void injectOnDemand(tab.id, tab.url);
  // Ce clic rend l'adresse de l'onglet lisible : le panneau redemande si ce site attend un oui.
  void chrome.runtime.sendMessage({ type: "sw.notice", tabId: tab.id, notice: { type: "changed" } } satisfies PanelNotice).catch(() => undefined);
});

// Le navigateur démarre : ses numéros d'onglet repartent de zéro, les rattachements d'hier ne
// désignent plus rien (ils pourraient désigner un autre onglet).
chrome.runtime.onStartup.addListener(() => {
  void (async () => {
    const stale = Object.keys(await tabStore.get(null)).filter(forgottenAtStartup);
    if (stale.length) await tabStore.remove(stale);
  })();
});

// L'extension vient d'être rechargée ou mise à jour : les scripts de page des onglets ouverts
// sont morts avec l'ancienne version. Chaque onglet qui sert un remplissage reçoit le nouveau —
// il retrouve son remplissage par le rattachement gardé, et verra l'envoi (point 28).
chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason !== "update") return;
  void (async () => {
    for (const key of Object.keys(await tabStore.get(null))) {
      const tabId = tabIdOf(key);
      if (tabId === null) continue;
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      if (!tab) {
        await tabStore.remove(key);
        continue;
      }
      // Hors des domaines déclarés, l'accès donné par un clic ne survit pas au rechargement : la
      // page refuse, en silence — le prochain clic sur l'icône le reposera.
      await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] }).catch(() => undefined);
    }
  })();
});

// Onglet fermé en route : le remplissage est « interrompu », reprenable. Jamais après le clic de la personne.
chrome.tabs.onRemoved.addListener((tabId) => {
  void (async () => {
    const runId = (await bindingOf(tabId))?.runId;
    if (!runId) return;
    await tabStore.remove(tabKey(tabId));
    const view = await api<RunView>("GET", `/runs/${runId}`);
    if (view.ok && !["submitted", "abandoned", "unconfirmed", "blocked"].includes(view.data.run.state)) {
      await api("PATCH", `/runs/${runId}`, { state: "interrupted" });
    }
  })();
});
