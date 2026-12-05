import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { OnboardingFlow } from "@/components/onboarding/flow";
import { answersFrom } from "@/components/onboarding/model";
import { loadDocuments } from "@/lib/account-documents-actions";
import { EMPTY_PROFILE, readOwnProfile } from "@/lib/data";
import { serverHasAccess, serverOnboarded } from "@/lib/data-server";
import { fetchGmailState } from "@/lib/mail-actions";
import { connectResult, gmailFull } from "@/lib/mail-gmail";
import { fetchConnectedApps } from "@/lib/oauth-grants-actions";
import { isOnboardingScreen, ONBOARDING_COOKIE, resumeScreen, resumeSpaces } from "@/lib/onboarding";
import { PAYWALL_PATH } from "@/lib/paywall";
import { accountId, serverSupabase } from "@/lib/server-supabase";
import { readCompanyTargets } from "@/lib/targets-db";
import { ViewAsBanner } from "@/components/view-as/view-as-banner";

export const metadata: Metadata = { title: "Bienvenue" };
export const dynamic = "force-dynamic";

/**
 * Accueil d'un nouveau compte (hors shell), après le paiement : sept questions, une par écran,
 * toutes passables ; chacune est enregistrée dès « Continuer » et l'accueil reprend où il s'est
 * arrêté. Puis les premières offres notées pour ce profil, et l'app. Tout se reprend ensuite
 * dans Réglages. L'écran : l'assistant en étapes (`components/onboarding/assistant.tsx`).
 */
export default async function WelcomePage({
  searchParams,
}: {
  searchParams: Promise<{ step?: string; gmail?: string; abonnement?: string }>;
}) {
  const params = await searchParams;
  // Paywall : sans abonnement, l'accueil ne s'écrit pas (la base le refuserait) — le paiement d'abord.
  if (!(await serverHasAccess())) redirect(PAYWALL_PATH);
  // Un compte accueilli repart vers l'app ; sauf l'écran de fin, qui se rend encore une fois
  // juste après « Voir mes offres » (le cookie retiré par `finish` relance la page).
  if ((await serverOnboarded()) && params.step !== "fin") redirect("/");

  const jar = await cookies();
  const sb = await serverSupabase();
  const account = sb ? await accountId(sb) : null;
  const resume = jar.get(ONBOARDING_COOKIE)?.value;
  const screen = isOnboardingScreen(params.step) ? params.step : resumeScreen(resume, account);

  const [profile, targets, gmail, apps, documents] = await Promise.all([
    sb ? readOwnProfile(sb).catch(() => EMPTY_PROFILE) : EMPTY_PROFILE,
    sb ? readCompanyTargets(sb).then((r) => r.targets).catch(() => []) : [],
    fetchGmailState(),
    fetchConnectedApps(),
    loadDocuments(),
  ]);
  // Gmail proposé seulement s'il est ouvert et qu'il reste de la place (sinon : Courrier le dira).
  const gmailOffered = gmail.available && gmail.configured && (!!gmail.box || !gmailFull(gmail));

  return (
    <>
    <OnboardingFlow
      screen={screen}
      answers={answersFrom(profile, resumeSpaces(resume, account), targets)}
      cvStored={documents.ok && documents.documents.cv}
      userId={documents.ok ? documents.userId : null}
      gmail={{ offered: gmailOffered, connected: !!gmail.box, result: connectResult(params.gmail) }}
      claudeConnected={apps.ok && apps.apps.length > 0}
      paid={params.abonnement === "actif"}
    />
    <ViewAsBanner />
    </>
  );
}
