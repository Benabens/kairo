import { VerreFrame } from "./frame";

/**
 * Option 3 : l'app elle-même, photographiée. La capture de l'écran « Aujourd'hui » (compte de démonstration)
 * est posée sur une dalle et rendue en lancer de rayons (scripts/entree-visuel/) : lumière, ombre, arête et
 * profondeur de champ sont calculées, pas imitées en CSS. La page ne reçoit qu'une image.
 */
export function HeroProduit() {
  return (
    <VerreFrame bg="3">
      <picture>
        <source media="(max-width: 960px)" srcSet="/entree/produit-mobile.webp" />
        <img
          className="eh-full eh-shot"
          src="/entree/produit-1440.webp"
          srcSet="/entree/produit-1440.webp 1440w, /entree/produit-2560.webp 2560w"
          sizes="max(100vw, 160vh)"
          width={2560}
          height={1600}
          alt="L'écran « Aujourd'hui » de Kairo : les meilleures offres notées, les candidatures en cours et les échéances."
          fetchPriority="high"
          decoding="async"
        />
      </picture>
      <p className="eh-demo">Données de démonstration</p>
    </VerreFrame>
  );
}
