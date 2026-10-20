"use client";

/**
 * Les offres qui ont un PDF adapté (« Mon CV » adapté) : lues une fois, gardées une minute pour
 * toutes les listes de la page. Sert à dire « CV adapté » au lieu de « Adapter mon CV ».
 */
import { useEffect, useState } from "react";
import { adaptedOffersAction } from "@/lib/cv/adapt-actions";

let cache: { at: number; ids: Promise<Set<string>> } | null = null;

function adaptedOffers(): Promise<Set<string>> {
  if (!cache || Date.now() - cache.at > 60_000) {
    cache = { at: Date.now(), ids: adaptedOffersAction().then((ids) => new Set(ids), () => new Set<string>()) };
  }
  return cache.ids;
}

export function useAdaptedOffers(): Set<string> {
  const [ids, setIds] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    let live = true;
    void adaptedOffers().then((got) => live && setIds(got));
    return () => {
      live = false;
    };
  }, []);
  return ids;
}
