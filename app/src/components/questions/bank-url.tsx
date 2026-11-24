"use client";

/**
 * Les filtres de la banque (Entraînement) tiennent dans l'adresse ET se lisent dans le navigateur.
 * Changer de compétence, d'épreuve, d'état, de tri ou chercher réécrit l'adresse sur place
 * (`history.pushState`, que Next synchronise avec `useSearchParams`) : la banque entière est déjà
 * dans la page, rien ne repart au serveur. Chantier fluidité (24/11/2026) : par le routeur, chaque
 * clic redemandait la page, et 4 clics sur 5 se perdaient (préchargement aliasé sans la requête,
 * correctif écarté par Next) — l'écran restait figé jusqu'à 10 s.
 */
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, type ComponentProps } from "react";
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

function modified(e: React.MouseEvent): boolean {
  return e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;
}

/**
 * Un lien de filtre : vers la même page, l'adresse change sur place (aucune requête) ; vers une
 * autre page (depuis la fiche d'une question), navigation ordinaire. Pas de préchargement : une
 * colonne de filtres en compte une vingtaine, qui ne servent qu'au clic.
 */
export function FilterLink({ href, onClick, ...rest }: Omit<ComponentProps<typeof Link>, "href"> & { href: string }) {
  return (
    <Link
      {...rest}
      href={href}
      scroll={false}
      prefetch={false}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || modified(e)) return;
        const url = new URL(href, window.location.href);
        if (url.pathname !== window.location.pathname) return;
        e.preventDefault();
        window.history.pushState(null, "", `${url.pathname}${url.search}`);
      }}
    />
  );
}

/** La recherche suit l'adresse sans nouvelle entrée d'historique (ni requête). */
export function replaceQuery(url: string): void {
  window.history.replaceState(null, "", url);
}
