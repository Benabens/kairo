/**
 * Le logo d'une entreprise sur la page Entreprises (demande de Ben du 21/10/2026) : l'icône
 * publique de SON site, seulement quand Kairo connaît ce site avec certitude — sinon la tuile
 * d'initiales, comme partout ailleurs. Rien n'est copié ni gardé : le navigateur de la personne
 * demande l'icône au site de l'employeur, sans dire d'où vient la demande (`referrerPolicy`).
 *
 * Le site est prouvé quand l'offre vient d'une page carrière du registre (`ats:`, `custom:`,
 * vérifiée à la main, `scraper/registry.yaml`) servie par le domaine de l'employeur — pas par une
 * plateforme (Greenhouse, Workday…), un agrégateur (LinkedIn, Indeed) ni une adresse donnée par la
 * personne. Jamais deviné depuis un nom.
 */
import { aggregatorOf, platformOf } from "./ats";

/** Les suffixes publics à deux niveaux les plus courants (« co.uk ») : le domaine de l'employeur est le niveau d'avant. */
const TWO_LEVEL = new Set(["co.uk", "org.uk", "ac.uk", "com.au", "co.jp", "co.in", "com.br", "com.sg", "com.hk", "co.nz", "co.za", "com.cn", "co.kr", "com.mx", "com.tr"]);

/**
 * Les domaines de plateformes que `platformOf` ne reconnaît qu'avec un chemin (Oracle) ou pas du
 * tout : une page carrière qui y vit n'est pas le site de l'employeur.
 */
const PLATFORM_DOMAINS = new Set([
  "oraclecloud.com", "taleo.net", "myworkday.com", "workday.com", "jobvite.com", "recruitee.com", "bamboohr.com", "breezy.hr",
  "talent-soft.com", "talentsoft.com", "avature.net", "jibeapply.com", "phenompeople.com", "pinpointhq.com", "applytojob.com",
  "comeet.com", "rippling-ats.com", "hirevue.com", "hackerrank.com", "codesignal.com", "welcometothejungle.com", "jobteaser.com",
  "glassdoor.com", "efinancialcareers.com", "wellfound.com", "join.com", "softgarden.io", "dvinci-hr.com", "umantis.com",
]);

/** Le domaine de l'employeur que prouve l'annonce d'une offre ; null : rien de prouvé. */
export function employerDomain(url: string | null | undefined, source: string | null | undefined): string | null {
  if (!url || !/^(ats|custom):/.test(source ?? "")) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase().replace(/\.+$/, "");
  // Une adresse IP, un hôte sans point : pas un site d'employeur.
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host) || /^[\d.]+$/.test(host)) return null;
  if (platformOf(u) !== null || aggregatorOf(u) !== null) return null;
  const labels = host.split(".");
  const tail = labels.slice(-2).join(".");
  const domain = labels.slice(TWO_LEVEL.has(tail) ? -3 : -2).join(".");
  return PLATFORM_DOMAINS.has(domain) ? null : domain;
}

/** L'adresse de l'icône publique d'un domaine prouvé. */
export function iconUrl(domain: string): string {
  return `https://${domain}/favicon.ico`;
}
