"use server";

import { cookies } from "next/headers";
import { finishOnboarding, onboardingFirstOffers, saveOnboardingStep, type FirstOffers, type OnboardingActionResult } from "@/lib/data-actions";
import { SPACE_STORAGE_KEY } from "@/lib/constants";
import { ONBOARDING_COOKIE, onboardingCookie, type OnboardingPatch, type OnboardingStep } from "@/lib/onboarding";
import { accountId, serverSupabase } from "@/lib/server-supabase";
import type { Space } from "@/lib/types";

const YEAR = 60 * 60 * 24 * 365;

/**
 * Une étape de l'accueil : son morceau du profil (vide = « Plus tard »), puis le repère de
 * reprise. Les espaces choisis à « Ce que tu cherches » ouvrent l'app sur le premier d'entre eux.
 */
export async function saveStep(input: {
  step: OnboardingStep;
  patch: OnboardingPatch;
  spaces: Space[];
  targets?: unknown;
}): Promise<OnboardingActionResult> {
  const result = await saveOnboardingStep(input.step, input.patch, input.targets);
  if (!result.ok) return result;
  const sb = await serverSupabase();
  const account = sb ? ((await accountId(sb)) ?? "") : "";
  const jar = await cookies();
  jar.set(ONBOARDING_COOKIE, onboardingCookie(input.step, input.spaces, account), { path: "/", maxAge: 60 * 60 * 24 * 30, sameSite: "lax", httpOnly: true });
  if (input.step === "cherche" && input.spaces[0]) {
    jar.set(SPACE_STORAGE_KEY, input.spaces[0], { path: "/", maxAge: YEAR, sameSite: "lax" });
  }
  return result;
}

/**
 * La fin : le profil est marqué fini, le repère de reprise n'a plus lieu d'être. Le cookie
 * retiré relance le rendu de la page : `?step=fin` la garde affichée (page.tsx).
 */
export async function finish(patch: OnboardingPatch): Promise<OnboardingActionResult> {
  const result = await finishOnboarding(patch);
  if (result.ok) (await cookies()).delete(ONBOARDING_COOKIE);
  return result;
}

export async function firstOffers(spaces: Space[]): Promise<FirstOffers> {
  return onboardingFirstOffers(spaces);
}
