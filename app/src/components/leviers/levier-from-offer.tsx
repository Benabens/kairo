"use client";

/**
 * Sur la fiche d'une offre qui EST un levier (un hackathon : une compétition) :
 * « Ajouter à mes leviers » en un clic — son titre, son annonce, pas commencé —, ou, s'il y est
 * déjà, « Dans tes leviers », qui mène à lui. Rien sans la migration 185, rien pour une offre
 * qui n'est pas un levier (une bourse, une conférence, un programme de recherche, un stage).
 */
import Link from "next/link";
import type { MouseEvent } from "react";
import { toast } from "sonner";
import { opensElsewhere } from "@/lib/offer-route";
import { draftFromOffer, levierHref, levierOfOffer } from "@/lib/leviers/levier";
import { useAppState, useAppStore } from "@/lib/store";
import type { Opportunity } from "@/lib/types";

export function LevierFromOffer({
  opp,
  replace,
  onLeave,
}: {
  opp: Pick<Opportunity, "id" | "title" | "url" | "kind">;
  /** La fiche est en fenêtre : quitter la fiche remplace son adresse (comme « Préparer l'entretien »). */
  replace: boolean;
  onLeave: () => void;
}) {
  const store = useAppStore();
  const leviers = useAppState().leviers;
  const draft = draftFromOffer(opp);
  if (!leviers || !draft) return null;

  const existing = levierOfOffer(leviers, opp.id);
  if (existing) {
    return (
      <Link
        className="btn btn-ghost btn-pill"
        href={levierHref(existing.id)}
        replace={replace}
        onClick={(e: MouseEvent<HTMLAnchorElement>) => {
          if (!opensElsewhere(e)) onLeave();
        }}
      >
        Dans tes leviers
      </Link>
    );
  }
  return (
    <button
      type="button"
      className="btn btn-ghost btn-pill"
      onClick={() => {
        const l = store.addLevier(draft);
        if (l) toast.success(`« ${l.title} » ajouté à tes leviers.`);
      }}
    >
      Ajouter à mes leviers
    </button>
  );
}
