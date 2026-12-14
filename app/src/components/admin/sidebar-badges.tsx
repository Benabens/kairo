"use client";

import { useEffect, useState } from "react";
import type { AdminSection, NavBadge } from "@/lib/admin/nav";
import type { SessionUser } from "@/lib/user";
import { AdminSidebar } from "@/components/admin/admin-sidebar";

type Badges = Partial<Record<AdminSection, NavBadge>>;

const NO_BADGES: Badges = {};

/**
 * La barre, montée une seule fois ; ses pastilles arrivent après elle. La mise en page passe la lecture
 * en cours (une promesse), sans l'attendre : la barre part tout de suite, sans pastille, puis les reçoit
 * à leur place réservée. Elle n'est jamais démontée pour autant : ni le focus, ni une bulle, ni la feuille
 * « Plus » ouverte ne se perdent à l'arrivée des pastilles. Après un geste, la mise en page relit : les
 * pastilles affichées restent jusqu'à ce que les nouvelles soient là (aucun clignotement).
 */
export function SidebarWithBadges({ badges, user }: { badges: Promise<Badges>; user: SessionUser }) {
  const [known, setKnown] = useState<Badges>(NO_BADGES);
  useEffect(() => {
    let live = true;
    void badges.then((next) => {
      if (live) setKnown(next);
    });
    return () => {
      live = false;
    };
  }, [badges]);
  return <AdminSidebar badges={known} user={user} />;
}
