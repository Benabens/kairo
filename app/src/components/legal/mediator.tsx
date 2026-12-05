import { MEDIATOR, MEDIATOR_PENDING, MEDIATOR_PENDING_EN } from "@/lib/legal";

/**
 * Le médiateur de la consommation dont relève l'éditeur, tel qu'il doit figurer dans les
 * mentions et les CGV (nom, adresse, site). Tant que l'adhésion n'est pas confirmée
 * (`MEDIATOR` nul dans lib/legal.ts), les pages le disent : adhésion en cours.
 * `lang` (chantier compte-legal, 05/12/2026) : pages EN, même composant.
 */
export function MediatorLine({ lang = "fr" }: { lang?: "fr" | "en" } = {}) {
  if (!MEDIATOR) return <>{lang === "en" ? MEDIATOR_PENDING_EN : MEDIATOR_PENDING}</>;
  return (
    <>
      {MEDIATOR.name}, {MEDIATOR.address} — <a href={MEDIATOR.url}>{MEDIATOR.url.replace(/^https?:\/\//, "")}</a>
    </>
  );
}
