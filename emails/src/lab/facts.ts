/**
 * Une phrase lisible par offre, écrite à partir des FAITS (jamais la raison brute, jamais d'IA) :
 * type et période (titre), ville (lieu), visa (préfixe structuré de la raison), entreprise cible,
 * éligibilité à vérifier. Prototype du labo ; l'étape 2 le porte en Python (`scraper/mail/digest.py`)
 * en lisant les colonnes (company_target, feasibility) plutôt que le texte de la raison.
 */
import type { LabOffer } from "./data";

const COUNTRIES = new Set([
  "switzerland", "germany", "france", "united states", "united kingdom", "usa", "us", "uk",
  "netherlands", "ireland", "israel", "singapore", "canada", "australia", "spain", "italy",
]);

const ARTICLE: Record<string, string> = {
  "Royaume-Uni": "le Royaume-Uni", "États-Unis": "les États-Unis", Suisse: "la Suisse",
  Allemagne: "l'Allemagne", France: "la France", Israël: "Israël", Singapour: "Singapour",
  Canada: "le Canada", Irlande: "l'Irlande", "Pays-Bas": "les Pays-Bas", "Hong Kong": "Hong Kong",
};

export function cleanTitle(t: string): string {
  return t
    .replace(/\(\s+/g, "(")
    .replace(/\s+\)/g, ")")
    .replace(/\s{2,}/g, " ")
    .replace(/\b([A-Z]{4,})\b/g, (w) => w[0] + w.slice(1).toLowerCase())
    .trim();
}

/** « Switzerland, Zurich » → Zurich ; « Cambridge, ENG, GB » → Cambridge ; écriture non latine → null. */
export function cityOf(location: string): string | null {
  const parts = location.split(",").map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return null;
  const pick = COUNTRIES.has(parts[0].toLowerCase()) ? parts[parts.length - 1] : parts[0];
  if (!/^[\p{Script=Latin}\s.'-]+$/u.test(pick) || /\d/.test(pick)) return null;
  return pick;
}

export type Visa = { country: string; need: "none" | "needed" | "sponsored" } | null;

export function visaOf(reason: string): Visa {
  const m = reason.match(/(?:^|· )([^:·—]+?) : (sans visa|visa à obtenir(, sponsorisé par l'employeur)?)/);
  if (!m) return null;
  return { country: m[1].trim(), need: m[2] === "sans visa" ? "none" : m[3] ? "sponsored" : "needed" };
}

export function periodOf(title: string): string | null {
  const summer = title.match(/summer\s*(20\d\d)|(20\d\d)\s*summer/i);
  if (summer) return `d'été ${summer[1] ?? summer[2]}`;
  if (/off-?cycle/i.test(title)) return "hors été";
  return null;
}

export function sentenceOf(o: LabOffer): string {
  const kind = o.type === "Emploi" ? "Poste" : o.type;
  const period = periodOf(o.title);
  const city = cityOf(o.location);
  const visa = visaOf(o.reason);
  let s = kind + (period ? ` ${period}` : "");
  if (city) s += ` à ${city}`;
  if (visa?.need === "none") s += ", sans visa";
  else if (visa?.need === "needed") s += `, visa à obtenir pour ${ARTICLE[visa.country] ?? visa.country}`;
  else if (visa?.need === "sponsored") s += ", visa pris en charge par l'employeur";
  if (/firme (prioritaire|exception)/.test(o.reason)) s += ", dans tes entreprises cibles";
  if (/éligibilité à vérifier/.test(o.reason)) s += " ; vérifie que l'annonce t'est ouverte";
  return `${s}.`;
}

const DAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

export function dayLabel(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** « Clôture aujourd'hui / demain / jeudi 26 novembre » ; null au-delà de 7 jours. */
export function closingLabel(deadline: string | null, today: string): string | null {
  if (!deadline) return null;
  const days = Math.round((Date.parse(deadline) - Date.parse(today)) / 86_400_000);
  if (days < 0 || days > 7) return null;
  if (days === 0) return "Clôture aujourd'hui";
  if (days === 1) return "Clôture demain";
  return `Clôture ${dayLabel(deadline)}`;
}

export function placeOf(o: LabOffer): string {
  return cityOf(o.location) ?? visaOf(o.reason)?.country ?? "";
}

/** Tier de couleur, mêmes seuils que l'app (`scoreColorVar`). */
export function tierOf(score: number): "hi" | "mid" | "low" | "min" {
  return score >= 90 ? "hi" : score >= 75 ? "mid" : score >= 55 ? "low" : "min";
}
