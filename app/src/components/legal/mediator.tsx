import { MEDIATOR } from "@/lib/legal";
import { Todo } from "./todo";

/**
 * Le médiateur de la consommation dont relève l'éditeur, tel qu'il doit figurer dans les
 * mentions et les CGV (nom, adresse, site). Tant que Ben n'a pas adhéré (`MEDIATOR` nul dans
 * lib/legal.ts), la mention reste à compléter — et la vente en live est refusée
 * (`sellingBlockers`, lib/billing.ts).
 */
export function MediatorLine() {
  if (!MEDIATOR) return <Todo k="mediator" />;
  return (
    <>
      {MEDIATOR.name}, {MEDIATOR.address} — <a href={MEDIATOR.url}>{MEDIATOR.url.replace(/^https?:\/\//, "")}</a>
    </>
  );
}
