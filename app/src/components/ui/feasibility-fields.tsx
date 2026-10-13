"use client";

import {
  COUNTRIES_MAX,
  LANGUAGE_GROUPS,
  LANGUAGES_MAX,
  PLACE_GROUPS,
  languageLabel,
  placeLabel,
  withPlace,
  type PlaceList,
  type Places,
} from "@/lib/feasibility";
import { ChoiceTags } from "./choice-tags";

/** Ce qu'un champ de formulaire passe à son contrôle (accueil : libellé, aide, champs cachés). */
interface FieldLink {
  name?: string;
  id?: string;
  describedBy?: string;
}

const PLACE_WHAT: Record<PlaceList, string> = {
  workCountries: "un pays sans visa",
  visaCountries: "un pays avec visa",
};

/**
 * Une des deux listes de pays du profil (docs/RANKING.md § 2), la même dans Réglages et à
 * l'accueil. Un pays ajouté d'un côté quitte l'autre (`withPlace`) : `onChange` reçoit
 * toujours les deux listes.
 */
export function PlaceChoices({
  list,
  places,
  onChange,
  ...field
}: FieldLink & { list: PlaceList; places: Places; onChange: (next: Places) => void }) {
  const remove = (code: string): Places => {
    const kept = places[list].filter((c) => c !== code);
    return list === "workCountries"
      ? { workCountries: kept, visaCountries: places.visaCountries }
      : { workCountries: places.workCountries, visaCountries: kept };
  };
  return (
    <ChoiceTags
      {...field}
      value={places[list]}
      groups={PLACE_GROUPS}
      labelOf={placeLabel}
      max={COUNTRIES_MAX}
      placeholder="Choisir un pays…"
      what={PLACE_WHAT[list]}
      onAdd={(code) => onChange(withPlace(places, list, code))}
      onRemove={(code) => onChange(remove(code))}
    />
  );
}

/** Les langues de travail du profil, la même liste dans Réglages et à l'accueil. */
export function LanguageChoices({
  value,
  onChange,
  ...field
}: FieldLink & { value: readonly string[]; onChange: (next: string[]) => void }) {
  return (
    <ChoiceTags
      {...field}
      value={value}
      groups={LANGUAGE_GROUPS}
      labelOf={languageLabel}
      max={LANGUAGES_MAX}
      placeholder="Choisir une langue…"
      what="une langue de travail"
      onAdd={(code) => onChange([...value, code])}
      onRemove={(code) => onChange(value.filter((c) => c !== code))}
    />
  );
}
