/**
 * Service worker de l'extension. Seul à tenir la session et à parler à kairocareer.app ;
 * ne garde RIEN en mémoire entre deux réveils (Chrome l'arrête après 30 s d'inactivité) :
 * tout ce qu'il sait est en base, dans `chrome.storage.session` (onglet ↔ remplissage) ou
 * `chrome.storage.local` (jeton de rafraîchissement, documents de la personne).
 *
 * Il ne clique rien, n'écrit dans aucune page : il relaie.
 */
import type { RunSummary, RunView } from "@kairo/lib/copilot";
import { runCounts } from "@kairo/lib/copilot";
import { API_BASE, VERSION } from "../shared/config";
import type { ExternalRequest, FileKind, PageCommand, PanelNotice, Reply, Request, StoredFile } from "../shared/messages";
import { needsInjection } from "./inject";
import { runForJob } from "./runs";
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

const fail = (code: string, message: string): Reply<never> => ({ ok: false, code, message });

/** Appel de l'API de Kairo. Jamais d'attente d'un modèle ici : tout passe par la file. */
async function api<T>(method: string, path: string, body?: unknown, anonymous = false): Promise<Reply<T>> {
  const token = anonymous ? null : await session.accessToken();
  if (!anonymous && !token) return fail("unauthenticated", "Connecte-toi à Kairo dans le panneau.");
  try {
    const res = await fetch(`${API}${path}`, {
      method,
      headers: { "Content-Type": "application/json", "X-Kairo-Extension": VERSION, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = (await res.json().catch(() => null)) as { error?: { code: string; message: string } } | null;
    if (!res.ok) return fail(data?.error?.code ?? "server", data?.error?.message ?? "Kairo ne répond pas.");
    return { ok: true, data: data as T };
  } catch {
    return fail("offline", "Kairo est injoignable. Vérifie ta connexion.");
  }
}

// --- onglet ↔ remplissage -------------------------------------------------------------
const tabKey = (tabId: number): string => `tab:${tabId}`;
const stashKey = (runId: string): string => `stash:${runId}`;

async function runOfTab(tabId: number): Promise<string | null> {
  return ((await chrome.storage.session.get(tabKey(tabId)))[tabKey(tabId)] as string | undefined) ?? null;
}

async function bind(tabId: number, runId: string): Promise<void> {
  await chrome.storage.session.set({ [tabKey(tabId)]: runId });
  // Un onglet déchargé par Chrome (Memory Saver) perdrait tout ce qui y est écrit.
  await chrome.tabs.update(tabId, { autoDiscardable: false }).catch(() => undefined);
}

async function badge(tabId: number, view: RunView | undefined): Promise<void> {
  if (!view?.fields) return;
  const n = runCounts(view.fields).unreviewed;
  await chrome.action.setBadgeText({ tabId, text: n ? String(n) : "" }).catch(() => undefined);
  await chrome.action.setBadgeBackgroundColor({ tabId, color: "#3b3f4a" }).catch(() => undefined);
}

async function openRun(run: RunSummary): Promise<number | null> {
  if (!run.openUrl || !/^https:\/\//.test(run.openUrl)) return null;
  const tab = await chrome.tabs.create({ url: run.openUrl, active: true });
  if (tab.id === undefined) return null;
  await bind(tab.id, run.id);
  return tab.id;
}

// --- documents gardés sur l'appareil ---------------------------------------------------
const fileKey = (kind: FileKind): string => `file:${kind}`;

async function getFile(kind: FileKind): Promise<StoredFile | null> {
  return ((await chrome.storage.local.get(fileKey(kind)))[fileKey(kind)] as StoredFile | undefined) ?? null;
}

// --- messages ---------------------------------------------------------------------------
async function onPage(req: Extract<Request, { type: `page.${string}` }>, tabId: number): Promise<Reply> {
  if (req.type === "page.hello") {
    let runId = await runOfTab(tabId);
    if (!runId) {
      // Onglet ouvert par la personne elle-même (ou reprise) : un remplissage vivant vise-t-il cette annonce ?
      const live = await api<{ runs: RunSummary[] }>("GET", "/runs?live=1");
      const run = live.ok ? runForJob(live.data.runs, req.jobRef) : null;
      if (run) await bind(tabId, (runId = run.id));
    }
    return { ok: true, data: runId ? { runId } : null };
  }
  const runId = await runOfTab(tabId);
  if (!runId) return fail("not_found", "Aucun remplissage pour cet onglet.");
  if (req.type === "page.api") {
    // Le script de page ne peut viser QUE son propre remplissage.
    if (req.path !== "" && !/^\/(survey|submitted|fields(\/[^/?#]+)?(\?after=[^&#]*)?)$/.test(req.path)) return fail("invalid", "Appel refusé.");
    const reply = await api<RunView>(req.method, `/runs/${runId}${req.path}`, req.body);
    if (reply.ok) await badge(tabId, reply.data);
    return reply;
  }
  if (req.type === "page.file") return { ok: true, data: await getFile(req.kind) };
  if (req.type === "page.stash") {
    if (req.value !== undefined) await chrome.storage.session.set({ [stashKey(runId)]: req.value });
    return { ok: true, data: (await chrome.storage.session.get(stashKey(runId)))[stashKey(runId)] ?? null };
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
    case "panel.logout":
      await session.signOut();
      return { ok: true, data: null };
    case "panel.run":
      return { ok: true, data: await runOfTab(req.tabId) };
    case "panel.api":
      return api(req.method, req.path, req.body);
    case "panel.command":
      await chrome.tabs.sendMessage(req.tabId, { type: "sw.command", command: req.command } satisfies PageCommand).catch(() => undefined);
      return { ok: true, data: null };
    case "panel.file.set":
      await chrome.storage.local.set({ [fileKey(req.kind)]: req.file });
      return { ok: true, data: { name: req.file.name } };
    case "panel.file.get": {
      const f = await getFile(req.kind);
      return { ok: true, data: f ? { name: f.name } : null };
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
    work = onPage(req as Extract<Request, { type: `page.${string}` }>, tabId);
  }
  work.then(respond, () => respond(fail("server", "Erreur interne.")));
  return true;
});

// Le site ne peut dire qu'une chose : « ce lot existe » (spec § 12.1). L'identifiant est relu côté serveur.
chrome.runtime.onMessageExternal.addListener((req: ExternalRequest, sender, respond) => {
  if (!sender.url || new URL(sender.url).origin !== new URL(API_BASE).origin) return false;
  if (req.type === "kairo:ping") {
    respond({ ok: true, version: VERSION });
    return false;
  }
  if (req.type !== "kairo:batch" || !/^[0-9a-f-]{36}$/i.test(req.batchId)) return false;
  void (async () => {
    const live = await api<{ runs: RunSummary[] }>("GET", `/runs?live=1&batch=${req.batchId}`);
    if (!live.ok) return respond({ ok: false, code: live.code });
    let opened = 0;
    for (const run of live.data.runs) if ((await openRun(run)) !== null) opened += 1;
    respond({ ok: true, opened });
  })();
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
    await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ["content.js"] });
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
});

// Onglet fermé en route : le remplissage est « interrompu », reprenable. Jamais après le clic de la personne.
chrome.tabs.onRemoved.addListener((tabId) => {
  void (async () => {
    const runId = await runOfTab(tabId);
    if (!runId) return;
    await chrome.storage.session.remove(tabKey(tabId));
    const view = await api<RunView>("GET", `/runs/${runId}`);
    if (view.ok && !["submitted", "abandoned", "unconfirmed", "blocked"].includes(view.data.run.state)) {
      await api("PATCH", `/runs/${runId}`, { state: "interrupted" });
    }
  })();
});
