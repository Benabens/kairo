"use server";

import { redirect } from "next/navigation";
import { finishOnboarding } from "@/lib/data-actions";
import { type OnboardingErrors, type OnboardingInput } from "@/lib/onboarding";

export interface WelcomeState {
  errors?: OnboardingErrors;
  /** Échec côté serveur (base injoignable…) : le formulaire garde la saisie. */
  failure?: string;
  /** Profil enregistré, la suite est hors de l'app (autorisation Google) : navigation complète. */
  goTo?: string;
}

/** Étiquettes du formulaire ; une saisie pas encore validée peut en porter plusieurs (virgules). */
const list = (formData: FormData, name: string): string[] =>
  formData.getAll(name).flatMap((v) => String(v).split(","));

/** Un champ caché en JSON ; illisible : rien. */
function parseJson(value: FormDataEntryValue | null): unknown {
  if (typeof value !== "string" || value === "") return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

/** Enregistre le profil de recherche du nouveau compte, puis ouvre l'app. */
export async function completeOnboarding(_prev: WelcomeState, formData: FormData): Promise<WelcomeState> {
  const input: OnboardingInput = {
    headline: String(formData.get("headline") ?? ""),
    keywords: list(formData, "keywords"),
    locations: list(formData, "locations"),
    studyLevel: String(formData.get("studyLevel") ?? ""),
    earliestStart: String(formData.get("earliestStart") ?? ""),
    maxFullTimeMonths: String(formData.get("maxFullTimeMonths") ?? ""),
    workCountries: formData.getAll("workCountries").map(String),
    visaCountries: formData.getAll("visaCountries").map(String),
    worldwide: formData.get("worldwide") === "on",
    languages: formData.getAll("languages").map(String),
    // Une case non cochée n'est pas envoyée par le navigateur : absente = non.
    alertEmail: formData.get("alertEmail") === "on",
    targets: parseJson(formData.get("targets")),
  };
  // « Plus tard » (bouton qui porte name=later) : on enregistre ce qui est saisi, rien n'est exigé.
  const result = await finishOnboarding(input, { later: formData.get("later") === "1" });
  if (!result.ok) return "errors" in result ? { errors: result.errors } : { failure: result.error };
  // « Retrouver mes candidatures dans Gmail » : la route part chez Google (redirection externe,
  // que la navigation de Next ne suit pas) — le navigateur y va lui-même.
  if (formData.get("connectGmail") === "on") return { goTo: "/api/mail/google/start" };
  redirect("/");
}
