/**
 * L'adaptateur d'une page. Une page est d'UNE plateforme au plus : le premier adaptateur qui la
 * reconnaît la sert. Le générique passe en dernier, et ne reconnaît qu'un formulaire qui a
 * l'allure d'une candidature. null : rien à faire ici.
 */
import { createAshbyAdapter } from "./ashby";
import { createGenericAdapter } from "./generic";
import { createGreenhouseAdapter } from "./greenhouse";
import { createLeverAdapter } from "./lever";
import type { Adapter, PageInfo } from "./types";

export function pickAdapter(page: PageInfo): Adapter | null {
  return [createGreenhouseAdapter(page), createLeverAdapter(page), createAshbyAdapter(page), createGenericAdapter(page)].find((a) => a.match() !== null) ?? null;
}
