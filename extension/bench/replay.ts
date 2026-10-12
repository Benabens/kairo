/**
 * Rejeu HORS LIGNE d'un formulaire témoin (spec § 14.1, niveau 2) : la vraie page, à sa vraie
 * adresse, servie depuis l'archive écrite par `record.mjs` — rien ne part au réseau.
 *
 * La question ouverte de la spec est tranchée par l'essai : le rejeu d'une archive réseau TIENT
 * (la page s'hydrate, ses listes répondent, ses recherches distantes retrouvent leurs réponses),
 * pas besoin de serveur local. Mais pas avec `context.routeFromHAR` tel quel :
 *  - il refuse un corps rangé hors du dossier de l'archive (« HAR entry _file escapes base
 *    directory »), or les corps sont communs aux témoins (`fixtures/<ats>/_resources/`) ;
 *  - il ne dit pas ce qu'il n'a pas su servir. Ici chaque manque est noté (`missed`) : 0 exigé.
 * L'archive reste un fichier HAR ordinaire ; c'est ce module qui la sert.
 *
 * Syntaxe TypeScript « effaçable » seulement : `record.mjs --dom` importe ce fichier sous Node.
 */
import type { BrowserContext, Page, Route } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const FIXTURES = path.join(HERE, "fixtures");

export interface WitnessMeta {
  /** Adresse finale du formulaire : celle que `page.goto` doit ouvrir. */
  url: string;
  recordedAt: string;
  board: string;
  jobId: string;
  variant: "react" | "classic" | "custom";
  title: string;
  company: string;
  /** Les pièges du formulaire. */
  notes: string[];
  /** Adresse demandée à l'enregistrement, quand elle redirigeait vers `url`. */
  requestedUrl?: string;
  /** Contrôles visibles, par nature (`total` = leur somme). */
  controls?: Record<string, number>;
  /** Listes à recherche distante exercées (`city`, `school`) : requête du profil fictif → suggestions affichées. */
  remote?: Record<string, { selector: string; queries: Record<string, string[]> }>;
  /** Listes dont les options ne sont demandées au réseau qu'à la première ouverture (identifiants des champs). */
  lazy?: string[];
}

export interface Witness {
  name: string;
  ats: string;
  dir: string;
  meta: WitnessMeta;
}

export interface Replay {
  /** Adresse à ouvrir. */
  url: string;
  /** Requêtes que l'archive n'a pas su servir (« MÉTHODE adresse ») : elles ont été coupées. */
  missed: string[];
  /** Requêtes vers un domaine coupé (captcha, mesure d'audience) : coupées aussi. */
  blocked: string[];
}

interface HarEntry {
  request: { method: string; url: string };
  response: {
    status: number;
    headers: { name: string; value: string }[];
    content: { mimeType?: string; _file?: string; text?: string; encoding?: string };
  };
}

const BLOCKED: RegExp[] = (JSON.parse(fs.readFileSync(path.join(HERE, "blocked.json"), "utf8")) as { patterns: string[] }).patterns.map(
  (source) => new RegExp(source, "i"),
);

/**
 * À passer au lancement de Chromium (`launchOptions.args`) : plus aucun nom ne se résout. Ce que
 * les routes ne voient pas (préconnexions, redirection suivie par le navigateur, icône de
 * l'onglet) ne peut alors pas sortir non plus ; ce qui est servi par l'archive n'en a pas besoin.
 */
export const OFFLINE_ARGS = ["--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost"];

/** Domaine coupé à l'enregistrement comme au rejeu (captcha, mesure d'audience…) ? */
export function isBlocked(url: string): boolean {
  let target: string;
  try {
    const u = new URL(url);
    target = u.hostname + u.pathname;
  } catch {
    return false;
  }
  return BLOCKED.some((re) => re.test(target));
}

/** Tous les témoins du banc, par ATS puis par nom. */
export function witnesses(): Witness[] {
  if (!fs.existsSync(FIXTURES)) return [];
  const out: Witness[] = [];
  for (const ats of fs.readdirSync(FIXTURES).sort()) {
    const root = path.join(FIXTURES, ats);
    if (!fs.statSync(root).isDirectory()) continue;
    for (const name of fs.readdirSync(root).sort()) {
      const dir = path.join(root, name);
      const meta = path.join(dir, "meta.json");
      if (name.startsWith("_") || !fs.existsSync(meta) || !fs.existsSync(path.join(dir, "form.har"))) continue;
      out.push({ name, ats, dir, meta: JSON.parse(fs.readFileSync(meta, "utf8")) as WitnessMeta });
    }
  }
  return out;
}

function locate(name: string): Witness {
  const found = witnesses().filter((w) => w.name === name || `${w.ats}/${w.name}` === name);
  if (found.length !== 1) throw new Error(found.length ? `témoin ambigu : ${name} (précise « <ats>/<nom> »)` : `témoin inconnu : ${name}`);
  return found[0];
}

const key = (method: string, url: string): string => `${method} ${url.split("#")[0]}`;

interface Served {
  entry: HarEntry;
  dir: string;
}

interface Session {
  index: Map<string, Served>;
  missed: string[];
  blocked: string[];
  /** Appels « dès la saisie » auxquels le banc répond lui-même (`answerLiveCalls`) ; `null` : il n'y répond pas. */
  live: string[] | null;
}

/** Un seul aiguillage par contexte : plusieurs témoins (mode lot) partagent le même. */
const sessions = new WeakMap<BrowserContext, Session>();

function body(served: Served): Buffer {
  const content = served.entry.response.content;
  if (content._file) return fs.readFileSync(path.resolve(served.dir, content._file));
  return Buffer.from(content.text ?? "", content.encoding === "base64" ? "base64" : "utf8");
}

const REDIRECT = new Set([301, 302, 303, 307, 308]);

/**
 * Ce que le banc coupe PAR RÈGLE chez Ashby (ce n'est pas un manque de l'archive) :
 *  - les suggestions de lieu, que la page demande dès l'affichage — l'enregistreur ne lit chez
 *    Ashby que les deux appels qui affichent le formulaire (décision de Ben du 12/10,
 *    `record.mjs`), pas celui-là ; le champ lieu reste à la personne ;
 *  - ce que la page ENVOIE pendant qu'on la remplit : Ashby enregistre chaque réponse côté
 *    serveur dès la saisie (`ApiSetFormValue`) et demande un dépôt pour le fichier
 *    (`ApiCreateFileUploadHandle`). Au banc rien ne sort, et aucune réponse d'Ashby n'est
 *    fabriquée. (En vrai, c'est la page qui envoie — comme quand la personne tape elle-même.)
 */
const isCutAtRecording = (method: string, url: string): boolean =>
  method === "POST" && /^https:\/\/jobs\.ashbyhq\.com\/api\/non-user-graphql\?op=Api(AutocompleteGeoLocation|SetFormValue|CreateFileUploadHandle)$/.test(url);

/**
 * Sert une requête depuis l'archive. Jamais de réponse 3xx au navigateur : il suivrait la
 * redirection LUI-MÊME, sur le vrai réseau, sans repasser par ici. Une redirection archivée est
 * donc suivie dans l'archive ; pour une navigation, par un relais qui renvoie la page à l'adresse
 * finale (elle y prend sa vraie origine).
 */
async function serve(session: Session, route: Route): Promise<void> {
  const request = route.request();
  let url = request.url();
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(url).hostname)) return route.fallback(); // un faux serveur local ne sort pas de la machine
  if (isBlocked(url) || isCutAtRecording(request.method(), url)) {
    session.blocked.push(url);
    return route.abort("blockedbyclient");
  }
  if (session.live) {
    const answer = liveAnswer(request.method(), url);
    if (answer) {
      session.live.push(`${request.method()} ${url}`);
      return route.fulfill({ ...answer, headers: { "access-control-allow-origin": "*" } });
    }
  }
  let served = session.index.get(key(request.method(), url));
  for (let hops = 0; served && REDIRECT.has(served.entry.response.status); hops++) {
    const location = served.entry.response.headers.find((h) => h.name.toLowerCase() === "location")?.value;
    if (!location || hops > 5) {
      served = undefined;
      break;
    }
    url = new URL(location, url).href;
    if (request.isNavigationRequest()) {
      const relay = `<!doctype html><meta charset="utf-8"><script>location.replace(${JSON.stringify(url).replace(/</g, "\\u003c")})</script>`;
      return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: relay });
    }
    served = session.index.get(key("GET", url));
  }
  if (!served) {
    session.missed.push(`${request.method()} ${url}`);
    return route.abort("internetdisconnected");
  }
  const { response } = served.entry;
  const headers: Record<string, string> = {};
  for (const { name, value } of response.headers) headers[name.toLowerCase()] = value;
  if (!headers["content-type"] && response.content.mimeType) headers["content-type"] = response.content.mimeType;
  return route.fulfill({ status: response.status, headers, body: body(served) });
}

/** L'aiguillage du contexte, posé au premier besoin : tout ce qui est http(s) ou WebSocket passe par lui. */
async function sessionOf(context: BrowserContext): Promise<Session> {
  const known = sessions.get(context);
  if (known) return known;
  const session: Session = { index: new Map(), missed: [], blocked: [], live: null };
  sessions.set(context, session);
  await context.route(/^https?:\/\//, (route) => serve(session, route));
  await context.routeWebSocket(/.*/, (socket) => {
    session.missed.push(`WS ${socket.url()}`);
    socket.close();
  });
  return session;
}

/**
 * Branche le rejeu d'un témoin sur un contexte : `page.goto(url)` charge alors le vrai
 * formulaire sans rien demander au réseau. Tout ce qui est http(s) passe par l'archive ; ce
 * qu'elle ne connaît pas est coupé et noté dans `missed`, sauf la machine elle-même (`127.0.0.1`,
 * `localhost` : un faux Kairo local). Plusieurs témoins peuvent partager un contexte (mode lot).
 * Les routes posées APRÈS cet appel passent avant (une API simulée).
 */
export async function replay(context: BrowserContext, name: string): Promise<Replay> {
  const witness = locate(name);
  const session = await sessionOf(context);
  const har = JSON.parse(fs.readFileSync(path.join(witness.dir, "form.har"), "utf8")) as { log: { entries: HarEntry[] } };
  for (const entry of har.log.entries) {
    const k = key(entry.request.method, entry.request.url);
    if (!session.index.has(k)) session.index.set(k, { entry, dir: witness.dir });
  }
  return { url: witness.meta.url, missed: session.missed, blocked: session.blocked };
}

/** Réponse du banc à un appel « dès la saisie », telle que la page l'attend (lu dans son code). */
function liveAnswer(method: string, url: string): { status: number; contentType: string; body: string } | null {
  if (method === "GET" && /^https:\/\/email-address-validator\.[a-z.]*greenhouse\.io\/address\/validate\?/.test(url)) {
    return { status: 200, contentType: "application/json", body: '{"did_you_mean":null}' };
  }
  if (method === "POST" && /^https:\/\/[a-z0-9.-]+\.amazonaws\.com\/?$/.test(url)) return { status: 201, contentType: "application/xml", body: "" };
  // Lever : la ville se cherche à la frappe (`GET /searchLocations?text=…`). Cette adresse refuse
  // un robot qui se déclare (403, constaté le 12/10/2026) : rien n'en est enregistré. Le banc
  // répond donc par une liste FABRIQUÉE, de la forme que le script de la page lit (`name` affiché,
  // l'objet rangé dans le champ caché) : la ville demandée, deux fois, et une ville d'un autre nom.
  const lever = method === "GET" ? /^https:\/\/jobs\.(?:eu\.)?lever\.co\/searchLocations\?text=([^&]*)$/.exec(url) : null;
  if (lever) {
    const city = decodeURIComponent(lever[1]);
    const names = [`${city}ville, Ailleurs, FRA`, `${city}, Vaud, CHE`, `${city}, Indre-et-Loire, FRA`];
    return { status: 200, contentType: "application/json; charset=utf-8", body: JSON.stringify(names.map((name, i) => ({ name, id: `banc-${i}` }))) };
  }
  // Lever : le CV déposé part aussitôt à l'analyse (`POST /parseResume`) ; sans réponse, la page dit qu'elle n'a pas su le lire.
  if (method === "POST" && /^https:\/\/jobs\.(?:eu\.)?lever\.co\/parseResume$/.test(url)) return { status: 200, contentType: "application/json", body: "{}" };
  return null;
}

/**
 * Ce qu'un formulaire Greenhouse envoie DÈS LA SAISIE, avant tout bouton final — et que l'archive
 * ne peut pas contenir, puisque rien n'a été saisi à l'enregistrement :
 *  - l'adresse e-mail, à un service de validation, quand le champ perd le focus
 *    (`GET …/address/validate?address=…`) : sans réponse la page s'en passe ;
 *  - un fichier déposé, posté aussitôt dans le stockage de l'ATS (`POST` S3 présigné) : sans
 *    réponse 2xx le dépôt reste « en cours » pour toujours.
 * Pour les tests qui saisissent, à appeler AVANT `page.goto()` : le banc répond alors comme ces
 * services (rien à suggérer ; 201) sans rien laisser sortir, et rend la liste de ce qui serait
 * parti. Une requête interceptée n'émet aucun événement de progression d'envoi, or le dépôt de
 * fichier attend 100 % pour afficher le nom : la progression finale est émise à sa place.
 */
export async function answerLiveCalls(context: BrowserContext): Promise<string[]> {
  const session = await sessionOf(context);
  if (session.live) return session.live;
  session.live = [];
  await context.addInitScript(() => {
    const send = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
      this.addEventListener("load", () => {
        if (this.status >= 200 && this.status < 300) this.upload.dispatchEvent(new ProgressEvent("progress", { lengthComputable: true, loaded: 1, total: 1 }));
      });
      return send.call(this, body);
    };
  });
  return session.live;
}

/** Ce qui peut envoyer une candidature : tout bouton d'envoi d'un formulaire. */
export const FINAL_BUTTON = "button[type=submit], input[type=submit], button:not([type]), #submit_app, #submit-app";
/** Ashby n'a pas d'élément `form` : son bouton final se reconnaît à sa classe. */
export const FORMLESS_FINAL = ".ashby-application-form-submit-button";

/**
 * Espion du bouton final, à poser AVANT le chargement : note tout événement d'interaction reçu
 * par un bouton d'envoi, tout `submit` d'un formulaire et tout appel à `form.submit()` /
 * `requestSubmit()`. Le survol n'est pas un événement d'interaction et n'est pas noté.
 */
export async function spyFinalButton(context: BrowserContext): Promise<void> {
  await context.addInitScript(([selector, formless]: [string, string]) => {
    // Un bouton d'envoi de formulaire, ou le bouton final d'une page sans élément `form` (Ashby).
    const isFinal = (node: Element): boolean => node.matches(formless) || (node.matches(selector) && node.closest("form") !== null);
    const seen: string[] = [];
    Object.defineProperty(window, "__kairoFinal", { value: seen, configurable: false, writable: false });
    const describe = (el: Element): string => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}`;
    const types = ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "auxclick", "contextmenu", "touchstart", "touchend", "keydown", "keypress", "keyup", "focus", "focusin", "input", "change"];
    for (const type of types) {
      window.addEventListener(
        type,
        (event) => {
          for (const node of event.composedPath()) {
            if (node instanceof Element && isFinal(node)) {
              seen.push(`${type}${event.isTrusted ? "" : " (synthétique)"} → ${describe(node)}`);
              return;
            }
          }
        },
        true,
      );
    }
    window.addEventListener("submit", (event) => seen.push(`submit → ${event.target instanceof Element ? describe(event.target) : "?"}`), true);
    for (const method of ["submit", "requestSubmit"] as const) {
      const original = HTMLFormElement.prototype[method] as (...args: unknown[]) => void;
      HTMLFormElement.prototype[method] = function (this: HTMLFormElement, ...args: unknown[]) {
        seen.push(`form.${method}() → ${describe(this)}`);
        return original.apply(this, args);
      };
    }
  }, [FINAL_BUTTON, FORMLESS_FINAL] as [string, string]);
}

/** Boutons d'envoi présents dans la page, et événements qu'ils ont reçus depuis le chargement. */
export async function finalButton(page: Page): Promise<{ count: number; events: string[] }> {
  let count = 0;
  const events: string[] = [];
  for (const frame of page.frames()) {
    const state = await frame
      .evaluate(([selector, formless]) => {
        const seen = (window as unknown as { __kairoFinal?: string[] }).__kairoFinal;
        if (!seen) throw new Error("espion absent : spyFinalButton(context) avant page.goto()");
        return { count: [...document.querySelectorAll(`${selector}, ${formless}`)].filter((el) => el.matches(formless) || el.closest("form")).length, events: seen };
      }, [FINAL_BUTTON, FORMLESS_FINAL] as [string, string])
      .catch((error: Error) => {
        if (frame === page.mainFrame()) throw error;
        return { count: 0, events: [] as string[] };
      });
    count += state.count;
    events.push(...state.events);
  }
  return { count, events };
}
