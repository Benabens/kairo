"use client";

import { startTransition, useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { activeSection, navEntry } from "@/lib/admin/nav";
import { reportClientError } from "@/lib/client-error";
import { AdminPageHead } from "@/components/admin/admin-page-head";
import { AdminState } from "@/components/admin/block-state";

/**
 * Une section de l'administration qui n'a pas pu s'afficher. Cette frontière vit SOUS la mise en page :
 * la garde du propriétaire a déjà passé (un autre compte a reçu la page introuvable avant d'arriver ici,
 * et une erreur de la mise en page elle-même remonte à la frontière globale, hors de l'administration).
 * La barre latérale reste en place ; seule la page dit ce qui s'est passé, à sa place, sous son titre.
 *
 * Une lecture ratée ne passe pas par ici : chaque bloc le dit lui-même (`AdminState`). Cette page ne
 * sert qu'à l'imprévu, d'où une phrase qui ne promet rien sur l'état des données.
 */
export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const section = activeSection(usePathname() ?? "");
  const router = useRouter();
  useEffect(() => {
    reportClientError(error);
  }, [error]);
  return (
    <main className="adm adm-page-col">
      <AdminPageHead title={section ? navEntry(section).label : "Administration"} />
      <AdminState kind="failed" lead alert>
        Cette page n’a pas pu s’afficher. Réessaie, ou recharge la page dans un instant.
      </AdminState>
      <p className="adm-state-act">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() =>
            // `reset()` seul rejouerait le rendu déjà en erreur : la page est d'abord relue sur le serveur.
            startTransition(() => {
              router.refresh();
              reset();
            })
          }>
          Réessayer
        </button>
      </p>
    </main>
  );
}
