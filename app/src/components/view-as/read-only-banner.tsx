"use client";

import { useLayoutEffect } from "react";
import { VIEW_AS_STOP_PATH } from "@/lib/view-as-core";
import "@/styles/view-as.css";

/**
 * Bandeau de la vue lecture seule, en tête de l'app. Il marque aussi la page (`data-kairo-read-only`,
 * `data-kairo-view-as`) : le client Supabase du navigateur lit alors comme le compte visé et refuse
 * toute écriture (lib/supabase.ts). La garantie reste en base (migration 240).
 */
export function ReadOnlyBanner({ userId, email }: { userId: string; email: string }) {
  useLayoutEffect(() => {
    const page = document.documentElement.dataset;
    page.kairoReadOnly = "1";
    page.kairoViewAs = userId;
    return () => {
      delete page.kairoReadOnly;
      delete page.kairoViewAs;
    };
  }, [userId]);

  return (
    <form className="ro-banner" action={VIEW_AS_STOP_PATH} method="post" role="region" aria-label="Vue lecture seule">
      <span className="ro-banner-text">
        <strong>Vue lecture seule</strong> · {email || "un compte"} · rien n’est enregistré.
      </span>
      <button type="submit" className="ro-banner-quit">
        Quitter la vue
      </button>
    </form>
  );
}
