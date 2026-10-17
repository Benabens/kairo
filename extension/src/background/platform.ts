/**
 * Les plateformes d'ATS que Kairo reconnaît mais que le copilote ne sait pas remplir (test du
 * 17/10, point 31 : NVIDIA sur Workday restait « Ouverture du formulaire… » à vie — aucun script
 * de page n'y est posé, rien ne le disait). Module pur.
 */
import { platformOf, type Platform } from "@kairo/lib/ats";

/**
 * Celles où même le mode générique (au clic sur l'icône) ne peut pas aller au bout, preuve à
 * l'appui : Workday (formulaire en étapes, listes maison, compte par employeur — constaté le
 * 17/10 sur NVIDIA) ; SmartRecruiters (DOM fantôme, défi anti-robot — docs/COPILOT-PLATFORMS.md).
 * Les autres plateformes reconnues restent au mode générique (Eightfold, après la connexion).
 */
const UNHANDLED: ReadonlySet<Platform> = new Set<Platform>(["workday", "smartrecruiters"]);

/** La plateforme de cette adresse que le copilote ne sait pas remplir ; null sinon. */
export function unhandledPlatform(url: string | null | undefined): Platform | null {
  const platform = url ? platformOf(url) : null;
  return platform && UNHANDLED.has(platform) ? platform : null;
}
