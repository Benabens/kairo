/**
 * Les plateformes d'ATS que Kairo reconnaît mais que le copilote ne remplit pas encore (test du
 * 17/10, point 31 : NVIDIA sur Workday restait « Ouverture du formulaire… » à vie — aucun script
 * de page n'y est posé, rien ne le disait). Module pur.
 */
import { platformOf, type Platform } from "@kairo/lib/ats";

/** Celles que le copilote remplit : un adaptateur, un domaine au manifeste. */
const FILLED: ReadonlySet<Platform> = new Set<Platform>(["greenhouse", "lever", "ashby"]);

/** La plateforme connue de cette adresse que le copilote ne remplit pas ; null sinon (site d'employeur compris). */
export function unhandledPlatform(url: string | null | undefined): Platform | null {
  const platform = url ? platformOf(url) : null;
  return platform && !FILLED.has(platform) ? platform : null;
}
