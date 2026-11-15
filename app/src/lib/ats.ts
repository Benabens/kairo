/**
 * La table des plateformes de candidature (ATS) — module pur, partagé par l'app et l'extension.
 *
 * Deux questions, deux niveaux de confiance :
 *  - `platformOf(url)` : de quelle plateforme est cette adresse ? Une étiquette, pour dire à la
 *    personne ce que le copilote sait faire ici. Elle n'ouvre aucun droit.
 *  - `postingOf(url)` : quelle ANNONCE cette adresse désigne-t-elle, et où est son formulaire ?
 *    C'est par elle qu'un document se rattache à un remplissage — or une adresse est choisie
 *    par qui publie le lien. Seul compte donc ce qui CHOISIT le formulaire servi : l'hôte exact
 *    et le chemin entier, en https. Jamais le fragment, jamais un paramètre, jamais un hôte
 *    « qui ressemble » (revue de sécurité du 08/10, `extension/src/page/adapters/job-ref.ts`).
 *
 * Greenhouse garde sa lecture d'origine (`runJobRef`, `job-ref.ts` : référence `<board>/<id>`,
 * sans préfixe). Les autres plateformes ont une référence préfixée : `lever:<société>/<id>`,
 * `ashby:<organisation>/<id>`.
 *
 * Miroir Python : `scraper/apply/ats.py`. Les deux lisent les mêmes cas
 * (`fixtures/ats-vectors.json`). La session « sources » tient de son côté la clé d'annonce du
 * catalogue (`kairo_url_key`, migration 096) : à réunir en une seule table quand les deux
 * branches seront dans main.
 *
 * L'étiquette d'une OFFRE se lit par `platformOfOffer` : sa source d'abord (le collecteur sait
 * quelle plateforme il a lue, même sur le domaine de l'employeur — Eightfold sur
 * `campusjobs.mlp.com`), son adresse ensuite. Comme `platformOf`, elle n'ouvre aucun droit :
 * ce que le copilote remplit se décide sur la PAGE.
 */
import type { Provider } from "./copilot";

/** Toute plateforme reconnue — plus large que ce que le copilote remplit (`Provider`). */
export type Platform = Provider | "amazon" | "apple" | "eightfold" | "icims" | "oracle" | "successfactors" | "teamtailor" | "workable" | "personio" | "taleo";

/** Le nom à montrer d'une plateforme. `generic` : formulaire que Kairo ne connaît pas. */
export const PLATFORM_LABELS: Record<Platform, string> = {
  greenhouse: "Greenhouse",
  lever: "Lever",
  ashby: "Ashby",
  workday: "Workday",
  smartrecruiters: "SmartRecruiters",
  generic: "Site de l'employeur",
  amazon: "Amazon",
  apple: "Apple",
  eightfold: "Eightfold",
  icims: "iCIMS",
  oracle: "Oracle",
  successfactors: "SuccessFactors",
  teamtailor: "Teamtailor",
  workable: "Workable",
  personio: "Personio",
  taleo: "Taleo",
};
export const AGGREGATOR_LABELS = { linkedin: "LinkedIn", indeed: "Indeed" } as const;

/** Les plateformes dont le copilote sait remplir le formulaire aujourd'hui. */
export const FILLED_BY_COPILOT: readonly Provider[] = ["greenhouse", "lever", "ashby"];

/**
 * Les plateformes que le copilote ne remplit PAS, même au clic (mode générique) : Workday —
 * formulaire en étapes, listes maison, compte par employeur (test du 17/10, NVIDIA, points 31 et
 * 41 ; `docs/copilot-s5/WORKDAY.md`). La file le dit avant de partir, le panneau dès l'ouverture.
 */
export const NOT_FILLED: readonly Platform[] = ["workday"];

export function notFilled(platform: Platform | null | undefined): boolean {
  return platform != null && NOT_FILLED.includes(platform);
}

export type PostingStage = "posting" | "form" | "confirmation";

export interface Posting {
  provider: Provider;
  /** Identité de l'annonce : `<plateforme>:<société>/<identifiant>`, en minuscules. */
  ref: string;
  /** Adresse directe du formulaire de candidature. */
  formUrl: string;
  /** Ce que cette adresse affiche : l'annonce, son formulaire, ou la page d'après l'envoi. */
  stage: PostingStage;
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const SLUG = "[a-z0-9][a-z0-9_-]{0,63}";

const LEVER_HOSTS = ["jobs.lever.co", "jobs.eu.lever.co"];
const LEVER_PATH = new RegExp(`^/(${SLUG})/(${UUID})(?:/(apply|thanks))?/?$`, "i");
const LEVER_REF = new RegExp(`^lever:(${SLUG})/(${UUID})$`);

// Ashby : `jobs.ashbyhq.com/<organisation>/<identifiant>[/application]`. L'organisation peut porter
// un point (`mistral.ai`) et des majuscules : sa casse est gardée dans l'adresse du formulaire,
// l'identité de l'annonce est en minuscules.
const ASHBY_HOST = "jobs.ashbyhq.com";
const ASHBY_ORG = "[a-z0-9][a-z0-9._-]{0,63}";
const ASHBY_PATH = new RegExp(`^/(${ASHBY_ORG})/(${UUID})(?:/(application))?/?$`, "i");
const ASHBY_REF = new RegExp(`^ashby:(${ASHBY_ORG})/(${UUID})$`);

function parse(url: string | URL): URL | null {
  try {
    return url instanceof URL ? url : new URL(url);
  } catch {
    return null;
  }
}

/** L'annonce que cette adresse désigne ; null : aucune que le copilote sache rattacher. */
export function postingOf(url: string | URL): Posting | null {
  const u = parse(url);
  // Ni identifiants dans l'adresse, ni port : une annonce se lit sur l'hôte nu de sa plateforme
  // (même lecture que `scraper/apply/ats.py` — revue de sécurité du 12/10).
  if (!u || u.protocol !== "https:" || u.username !== "" || u.password !== "" || u.port !== "") return null;
  const host = u.hostname.toLowerCase();
  if (LEVER_HOSTS.includes(host)) {
    const m = LEVER_PATH.exec(u.pathname);
    if (!m) return null;
    const [company, id, tail] = [m[1].toLowerCase(), m[2].toLowerCase(), (m[3] ?? "").toLowerCase()];
    return {
      provider: "lever",
      ref: `lever:${company}/${id}`,
      formUrl: `https://${host}/${company}/${id}/apply`,
      stage: tail === "apply" ? "form" : tail === "thanks" ? "confirmation" : "posting",
    };
  }
  if (host === ASHBY_HOST) {
    const m = ASHBY_PATH.exec(u.pathname);
    if (!m) return null;
    const id = m[2].toLowerCase();
    return {
      provider: "ashby",
      ref: `ashby:${m[1].toLowerCase()}/${id}`,
      formUrl: `https://${ASHBY_HOST}/${m[1]}/${id}/application`,
      // Ashby confirme dans la page, sans changer d'adresse : pas d'étape « confirmation » ici.
      stage: m[3] ? "form" : "posting",
    };
  }
  return null;
}

/**
 * L'annonce d'une référence gardée en base (dossier, remplissage) : son formulaire sur l'hôte
 * par défaut de la plateforme. Une référence mal formée ne désigne rien.
 */
export function postingFromRef(ref: unknown): Posting | null {
  if (typeof ref !== "string") return null;
  const lever = LEVER_REF.exec(ref);
  if (lever) return { provider: "lever", ref, formUrl: `https://${LEVER_HOSTS[0]}/${lever[1]}/${lever[2]}/apply`, stage: "form" };
  const ashby = ASHBY_REF.exec(ref);
  return ashby ? { provider: "ashby", ref, formUrl: `https://${ASHBY_HOST}/${ashby[1]}/${ashby[2]}/application`, stage: "form" } : null;
}

/**
 * Un agrégateur d'annonces : le copilote n'y lit ni n'y remplit rien, la personne passe par le
 * site de l'employeur. « www.linkedin.com. » est le même site : le point final d'un nom d'hôte
 * ne change rien (revue de sécurité du 12/10).
 */
const AGGREGATORS: readonly { name: "linkedin" | "indeed"; host: RegExp }[] = [
  { name: "linkedin", host: /(^|\.)(linkedin\.com|licdn\.com|lnkd\.in)$/i },
  { name: "indeed", host: /(^|\.)indeed\.[a-z]{2,4}(\.[a-z]{2})?$/i },
];

export function aggregatorOf(url: string | URL | undefined | null): "linkedin" | "indeed" | null {
  const u = parse(url ?? "");
  if (!u) return null;
  const host = u.hostname.replace(/\.+$/, "");
  return AGGREGATORS.find((a) => a.host.test(host))?.name ?? null;
}

/** Hôtes (suffixes) et, pour les domaines d'employeurs, chemins qui signent une plateforme. */
const PLATFORMS: readonly { platform: Platform; host: RegExp; path?: RegExp }[] = [
  { platform: "amazon", host: /(^|\.)amazon\.jobs$/ },
  { platform: "apple", host: /(^|\.)jobs\.apple\.com$/ },
  { platform: "greenhouse", host: /(^|\.)greenhouse\.io$/ },
  { platform: "lever", host: /(^|\.)lever\.co$/ },
  { platform: "ashby", host: /(^|\.)ashbyhq\.com$/ },
  { platform: "workday", host: /(^|\.)(myworkdayjobs|myworkdaysite)\.com$/ },
  { platform: "smartrecruiters", host: /(^|\.)smartrecruiters\.com$/ },
  { platform: "eightfold", host: /(^|\.)eightfold\.ai$/ },
  { platform: "icims", host: /(^|\.)icims\.com$/ },
  { platform: "oracle", host: /(^|\.)oraclecloud\.com$/, path: /\/hcmUI\/CandidateExperience\//i },
  { platform: "successfactors", host: /(^|\.)(successfactors\.(com|eu)|sapsf\.(com|eu))$/ },
  { platform: "teamtailor", host: /(^|\.)teamtailor\.com$/ },
  { platform: "workable", host: /(^|\.)workable\.com$/ },
  { platform: "personio", host: /\.jobs\.personio\.(de|com)$/ },
  { platform: "taleo", host: /(^|\.)taleo\.net$/ },
];

/** La plateforme d'une adresse, d'après son hôte ; null : inconnue (site d'employeur, agrégateur). */
export function platformOf(url: string | URL): Platform | null {
  const u = parse(url);
  if (!u || !/^https?:$/.test(u.protocol)) return null;
  const host = u.hostname.toLowerCase();
  return PLATFORMS.find((p) => p.host.test(host) && (!p.path || p.path.test(u.pathname)))?.platform ?? null;
}

/** Les plateformes qu'une source de collecte peut nommer (`ats:<plateforme>:<board>`, `scraper/registry.yaml`). */
const SOURCE_PLATFORMS: ReadonlySet<string> = new Set(Object.keys(PLATFORM_LABELS).filter((p) => p !== "generic"));

/**
 * La plateforme que dit la SOURCE d'une offre : `ats:eightfold:campusjobs.mlp.com` → Eightfold.
 * null : la source n'en nomme aucune (reprise LinkedIn, ajout à la main, site lu par un
 * connecteur maison) — rien n'est deviné.
 */
export function platformOfSource(source: string | null | undefined): Platform | null {
  const [family, platform, board] = (source ?? "").split(":");
  return family === "ats" && board && SOURCE_PLATFORMS.has(platform) ? (platform as Platform) : null;
}

/** LA règle pour une offre : ce que dit sa source quand elle le sait, sinon la signature de son adresse. */
export function platformOfOffer(offer: { source?: string | null; url?: string | null }): Platform | null {
  return platformOfSource(offer.source) ?? (offer.url ? platformOf(offer.url) : null);
}

/**
 * Les plateformes qui demandent un compte candidat AVANT d'afficher le formulaire, et ce que ce
 * compte demande en plus. La personne s'y connecte elle-même : le copilote ne crée jamais de
 * compte et ne tape jamais de mot de passe. Eightfold : constaté le 13/10 (Millennium) — après
 * la connexion, une étape « crée ton profil » dont elle clique elle-même le bouton ; Workday,
 * Oracle : `docs/COPILOT-PLATFORMS.md`.
 */
const LOGIN_FIRST: Partial<Record<Platform, { profileStep: boolean }>> = {
  workday: { profileStep: false },
  oracle: { profileStep: false },
  eightfold: { profileStep: true },
};

export function loginFirst(platform: Platform | null | undefined): boolean {
  return platform != null && platform in LOGIN_FIRST;
}

/**
 * « Compte requis » (décision de Ben du 04/11 : un BADGE de l'Inbox, jamais un filtre) : la
 * plateforme demande un compte candidat avant le formulaire — celles de `LOGIN_FIRST`, plus iCIMS
 * et Taleo. Miroir SQL : `kairo_account_required` (migration 199).
 */
const ACCOUNT_REQUIRED: readonly Platform[] = ["amazon", "apple", "icims", "taleo"];

export function accountRequired(platform: Platform | string | null | undefined): boolean {
  return platform != null && (loginFirst(platform as Platform) || ACCOUNT_REQUIRED.includes(platform as Platform));
}

/** Après la connexion, le site demande encore un geste à la personne (« crée ton profil »). */
export function profileStepAfterLogin(platform: Platform | null | undefined): boolean {
  return platform != null && LOGIN_FIRST[platform]?.profileStep === true;
}
