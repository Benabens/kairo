/**
 * Le formulaire OFFICIEL d'une offre vue sur un agrégateur (LinkedIn, Indeed) — module pur.
 *
 * « Candidater avec le copilote » ouvrait l'agrégateur, où le copilote ne lit ni n'écrit rien
 * (série du 13/10, point 14). Kairo ne lit jamais un agrégateur par robot : l'adresse où
 * candidater pour de bon vient
 *  - du CATALOGUE, quand il tient la même annonce d'une page carrière (`opportunity.duplicate_of`,
 *    migration 091 — la ligne gardée de son groupe de doublons) ;
 *  - sinon de la PERSONNE : elle choisit parmi les annonces officielles du même employeur, ou
 *    colle l'adresse (`application_official_form`, migration 112).
 * Rien n'est deviné : sans l'une ni l'autre, la fiche propose de le trouver.
 *
 * Ce module ne donne qu'une adresse. Ce que le copilote y remplit se décide, comme toujours,
 * sur la page (worker, `_form_of`) : une annonce reconnue, périmètre entier ; un site inconnu,
 * l'essentiel, après le oui de la personne.
 */
import { AGGREGATOR_LABELS, aggregatorOf } from "./ats";

/** Une adresse d'offre et la source qui la tient. */
export interface OfferAddress {
  url: string | null | undefined;
  source: string | null | undefined;
}

export interface OfficialTarget {
  url: string;
  /** La source de la ligne du catalogue ; null pour une adresse donnée par la personne. */
  source: string | null;
  /** D'où vient l'adresse : la personne, ou la même annonce au catalogue. */
  via: "chosen" | "catalogue";
}

const MAX_URL = 2048;

function safeUrl(url: string | null | undefined): URL | null {
  try {
    const u = new URL(String(url ?? "").trim());
    return u.protocol === "https:" && u.username === "" && u.password === "" && u.hostname.includes(".") ? u : null;
  } catch {
    return null;
  }
}

/** Une adresse où l'on peut candidater : https, sans identifiants, et pas un agrégateur (miroir SQL : `kairo_is_official_url`, 199). */
export const isOfficialUrl = (url: string | null | undefined): url is string => safeUrl(url) !== null && aggregatorOf(url) === null && String(url).length <= MAX_URL;
const isOfficial = isOfficialUrl;

/**
 * Pourquoi l'adresse qu'une personne colle n'est pas acceptée ; null : elle l'est. Toujours une
 * phrase qui dit quoi faire.
 */
export function officialUrlProblem(url: string): string | null {
  const text = url.trim();
  if (text.length > MAX_URL) return "Cette adresse est trop longue. Colle celle de la page de candidature, sans ses paramètres de suivi.";
  const aggregator = aggregatorOf(text);
  if (aggregator) return `C'est une adresse ${AGGREGATOR_LABELS[aggregator]} : colle celle du site de l'employeur, où se trouve le formulaire.`;
  if (/^http:\/\//i.test(text)) return "Cette adresse n'est pas en https : colle celle de la page de candidature de l'employeur.";
  if (!safeUrl(text)) return "Ce n'est pas une adresse de page. Colle l'adresse complète de la page de candidature (https://…).";
  return null;
}

/**
 * L'adresse que le copilote ouvre à la place de celle de l'offre ; null : celle de l'offre reste
 * (elle n'est pas d'un agrégateur, ou rien d'officiel n'est connu).
 */
export function officialTarget(offer: OfferAddress, known: { chosen?: string | null; kept?: OfferAddress | null }): OfficialTarget | null {
  // Ce que la personne a dit passe devant tout.
  if (isOfficial(known.chosen)) return { url: known.chosen.trim(), source: null, via: "chosen" };
  // La copie du catalogue ne sert qu'à sortir d'un agrégateur : une offre directe garde son adresse.
  if (aggregatorOf(offer.url) === null) return null;
  const kept = known.kept;
  return kept && isOfficial(kept.url) ? { url: kept.url, source: kept.source ?? null, via: "catalogue" } : null;
}

/**
 * Rien à ouvrir : l'offre vient d'un agrégateur et l'on SAIT (`known` lu) qu'aucune adresse
 * officielle n'est connue. Le copilote n'y remplirait rien : la fiche demande d'abord l'adresse.
 * `known` null — on ne sait pas (base d'avant la 112, lecture ratée) : rien n'est retenu.
 */
export function nothingToOpen(offer: OfferAddress, known: { chosen?: string | null; kept?: OfferAddress | null } | null): boolean {
  return known !== null && aggregatorOf(offer.url) !== null && officialTarget(offer, known) === null;
}

/** Une annonce officielle du même employeur, proposée à la personne. */
export interface OfficialCandidate {
  id: string;
  title: string;
  location: string | null;
  url: string | null;
}

const words = (text: string | null | undefined): Set<string> =>
  new Set(
    String(text ?? "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 1),
  );

const shared = (a: Set<string>, b: Set<string>): number => [...a].filter((w) => b.has(w)).length;

/**
 * Les annonces officielles du même employeur, les plus proches de l'offre d'abord (mots du titre
 * en commun, puis du lieu). Un ordre pour aider la personne à s'y retrouver — jamais un choix
 * fait à sa place : deux intitulés voisins sont deux postes.
 */
export function rankCandidates<T extends OfficialCandidate>(offer: { title: string; location: string | null }, candidates: T[]): T[] {
  const [title, place] = [words(offer.title), words(offer.location)];
  return candidates
    .filter((c) => isOfficial(c.url))
    .map((c, index) => ({ c, index, score: shared(title, words(c.title)) * 10 + shared(place, words(c.location)) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.c);
}

/**
 * Le motif `like` des annonces du MÊME employeur, d'après la clé de doublons du catalogue
 * (`opportunity.cluster_key`, 091 : `société|titre|ville|espace`, écrite par le scraper). Un
 * préfixe exact — jamais une ressemblance ; `%` et `_` de la société sont neutralisés. null :
 * pas de clé, pas de recherche.
 */
export function employerLikeOf(clusterKey: string | null | undefined): string | null {
  const parts = String(clusterKey ?? "").split("|");
  const company = parts.length >= 2 ? parts[0] : "";
  return company ? `${company.replace(/[\\%_]/g, (c) => `\\${c}`)}|%` : null;
}

/** Une recherche que la personne lance elle-même, dans un nouvel onglet : Kairo n'en lit rien. */
export function webSearchUrl(offer: { company: string; title: string }): string {
  const q = `"${offer.company.trim()}" "${offer.title.trim()}" careers apply`;
  return `https://duckduckgo.com/?q=${encodeURIComponent(q).replace(/%20/g, "+")}`;
}
