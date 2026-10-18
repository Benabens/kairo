/**
 * Les plateformes d'ATS que Kairo reconnaît mais que le copilote ne sait pas remplir (test du
 * 17/10, point 31 : NVIDIA sur Workday restait « Ouverture du formulaire… » à vie — aucun script
 * de page n'y est posé, rien ne le disait). Module pur.
 */
import { notFilled, platformOf, type Platform } from "@kairo/lib/ats";

/** La plateforme de cette adresse que le copilote ne sait pas remplir ; null sinon. */
export function unhandledPlatform(url: string | null | undefined): Platform | null {
  const platform = url ? platformOf(url) : null;
  // Une seule table, partagée avec l'app (file « À envoyer ») : `NOT_FILLED`, lib/ats.ts.
  return platform && notFilled(platform) ? platform : null;
}
