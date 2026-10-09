import { MEDIATOR, MEDIATOR_PENDING } from "@/lib/legal";

/**
 * Le médiateur de la consommation dont relève l'éditeur, tel qu'il doit figurer dans les
 * mentions et les CGV (nom, adresse, site). Tant que l'adhésion n'est pas confirmée
 * (`MEDIATOR` nul dans lib/legal.ts), les pages le disent : adhésion en cours.
 */
export function MediatorLine() {
  if (!MEDIATOR) return <>{MEDIATOR_PENDING}</>;
  return (
    <>
      {MEDIATOR.name}, {MEDIATOR.address} — <a href={MEDIATOR.url}>{MEDIATOR.url.replace(/^https?:\/\//, "")}</a>
    </>
  );
}
