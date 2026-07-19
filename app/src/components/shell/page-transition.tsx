"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/**
 * Transition de page : rejoue une entrée (crossfade + léger décalage vertical)
 * à chaque changement de route via un remount clé sur le pathname. La sidebar
 * et la topbar vivent dans le layout, hors de ce wrapper → parfaitement stables.
 * L'animation elle-même est en CSS (`.page-transition`), transform/opacity only.
 */
export function PageTransition({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <div key={pathname} className="page-transition">
      {children}
    </div>
  );
}
