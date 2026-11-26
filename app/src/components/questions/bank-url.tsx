"use client";

/**
 * Les filtres de la banque (Entraînement) tiennent dans l'adresse ET se lisent dans le navigateur.
 * Changer de compétence, d'épreuve, d'état, de tri ou chercher réécrit l'adresse sur place
 * (`history.pushState`, que Next synchronise avec `useSearchParams`) : la banque entière est déjà
 * dans la page, rien ne repart au serveur. Chantier fluidité (24/11/2026) : par le routeur, chaque
 * clic redemandait la page, et 4 clics sur 5 se perdaient (préchargement aliasé sans la requête,
 * correctif écarté par Next) — l'écran restait figé jusqu'à 10 s.
 *
 * Limite connue : Next, prévenu de la nouvelle adresse, jette une action serveur encore en vol (une
 * note qu'on vient de poser) et relit la page une fois — sans rien perdre, l'écriture est faite.
 * L'historique natif l'éviterait, mais Next ignore ces entrées au retour arrière depuis une autre
 * page (l'écran resterait sur la mauvaise page) ; les lectures au montage, elles, ne sont plus des
 * actions (`lib/read-registry.ts`).
 */
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useMemo, type ComponentProps } from "react";
import { modifiedClick } from "@/lib/click";
import { parseFilter } from "@/lib/questions/bank";
import type { BankFilter, BankSort } from "@/lib/questions/model";
import type { Space } from "@/lib/training/plan";

/** Le filtre et le tri de l'adresse ; `space` : l'espace du chemin (`/entrainement/fit`), qui l'emporte. */
export function useBankFilter(space?: Space | null): { filter: BankFilter; sort: BankSort } {
  const params = useSearchParams();
  return useMemo(() => {
    const parsed = parseFilter(Object.fromEntries(params.entries()));
    return space ? { filter: { ...parsed.filter, space }, sort: parsed.sort } : parsed;
  }, [params, space]);
}

/** Même page, même espace (`?espace=`, qui fixe la colonne rendue au serveur) : le filtre change sur place. */
function inPlace(href: string, here: URL): boolean {
  const url = new URL(href, here);
  return url.pathname === here.pathname && url.searchParams.get("espace") === here.searchParams.get("espace");
}

/**
 * Un lien de filtre : sur la même page, l'adresse change sur place (aucune requête) ; vers une
 * autre page (depuis la fiche d'une question) ou un autre espace, navigation ordinaire. Sur place,
 * pas de préchargement : une colonne de filtres en compte une vingtaine, qui ne servent qu'au clic
 * (`data-in-place` : ni préchargement à l'approche, ni trait de navigation, components/shell).
 */
export function FilterLink({ href, onClick, ...rest }: Omit<ComponentProps<typeof Link>, "href"> & { href: string }) {
  const pathname = usePathname();
  const samePage = href.startsWith("?") || href.split("?")[0] === pathname;
  return (
    <Link
      {...rest}
      href={href}
      scroll={false}
      prefetch={samePage ? false : undefined}
      data-in-place={samePage ? "" : undefined}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || modifiedClick(e)) return;
        const here = new URL(window.location.href);
        if (!inPlace(href, here)) return;
        e.preventDefault();
        const url = new URL(href, here);
        window.history.pushState(null, "", `${url.pathname}${url.search}`);
      }}
    />
  );
}

/** La recherche suit l'adresse sans nouvelle entrée d'historique (ni requête). */
export function replaceQuery(url: string): void {
  window.history.replaceState(null, "", url);
}
