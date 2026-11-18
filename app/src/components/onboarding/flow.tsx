"use client";

/**
 * Accueil d'un nouveau compte : l'enchaînement des étapes (l'écran : `assistant.tsx`). Chaque « Continuer » enregistre l'étape (rien n'est perdu si l'onglet se ferme) ; « Plus
 * tard » passe sans rien enregistrer ; « Retour » revient sans rien effacer. L'adresse suit
 * l'étape (`?step=`), le focus va au titre de chaque nouvelle question.
 */
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { GMAIL_START } from "@/components/mail/gmail-connect";
import { finish, saveStep } from "@/app/bienvenue/actions";
import { nextScreen, ONBOARDING_STEPS, previousScreen, type OnboardingErrors, type OnboardingScreen, type OnboardingStep } from "@/lib/onboarding";
import { CHECKLIST_PARAM } from "@/lib/profile-checklist";
import { savePayload } from "@/lib/targets";
import { patchFor, type Answers } from "./model";
import { OnboardingAssistant, stepIndex, type AssistantProps } from "./assistant";
import { stepCopy, type CvState, type StepContext } from "./steps";

export interface FlowProps {
  screen: OnboardingScreen;
  answers: Answers;
  cvStored: boolean;
  userId: string | null;
  gmail: { offered: boolean; connected: boolean; result: string | null };
  claudeConnected: boolean;
  /** Retour de Stripe, paiement passé (`?abonnement=actif`) : confirmé sur le premier écran seulement. */
  paid: boolean;
}

export function OnboardingFlow(props: FlowProps) {
  const [screen, setScreen] = useState<OnboardingScreen>(props.screen);
  const [answers, setAnswers] = useState<Answers>(props.answers);
  const [cv, setCv] = useState<CvState>({ phase: "idle", stored: props.cvStored });
  const [errors, setErrors] = useState<OnboardingErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<ReadonlySet<OnboardingStep>>(new Set());
  const [travel, setTravel] = useState<"forward" | "back">("forward");
  const [paid, setPaid] = useState(props.paid);
  const [pending, startTransition] = useTransition();
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);

  // L'adresse suit l'étape : un rechargement rouvre la même question ; le retour de Google
  // (`gmail=`) est lu une fois puis retiré.
  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("step", screen);
    url.searchParams.delete("gmail");
    url.searchParams.delete("abonnement");
    window.history.replaceState(null, "", url);
    if (first.current) {
      first.current = false;
      return;
    }
    heading.current?.focus({ preventScroll: false });
  }, [screen]);

  const set = useCallback((next: Partial<Answers>) => {
    setAnswers((a) => ({ ...a, ...next }));
    setErrors({});
  }, []);

  const go = (next: OnboardingScreen, way: "forward" | "back") => {
    setTravel(way);
    setPaid(false);
    setErrors({});
    setFailure(null);
    setScreen(next);
  };

  const advance = (step: OnboardingStep, skip: boolean) =>
    startTransition(async () => {
      const res = await saveStep({
        step,
        patch: skip ? {} : patchFor(step, answers),
        spaces: answers.spaces,
        targets: step === "entreprises" && !skip ? savePayload(answers.targets) : undefined,
      });
      if (!res.ok) {
        if ("errors" in res) setErrors(res.errors);
        else setFailure(res.error);
        return;
      }
      setSkipped((s) => {
        const out = new Set(s);
        if (skip) out.add(step);
        else out.delete(step);
        return out;
      });
      go(nextScreen(step), "forward");
    });

  const back = () => {
    const prev = previousScreen(screen);
    if (prev) go(prev, "back");
  };

  const jump = (step: OnboardingStep) => go(step, ONBOARDING_STEPS.indexOf(step) < stepIndex(screen) ? "back" : "forward");

  // Gmail : l'étape est enregistrée (sinon on reste ici, l'erreur affichée), puis Google ; le retour ramène ici (`from=bienvenue`).
  const connectGmail = () =>
    startTransition(async () => {
      const res = await saveStep({ step: "connecter", patch: patchFor("connecter", answers), spaces: answers.spaces });
      if (!res.ok) {
        if ("errors" in res) setErrors(res.errors);
        else setFailure(res.error);
        return;
      }
      window.location.assign(`${GMAIL_START}?from=bienvenue`);
    });

  const openApp = () =>
    startTransition(async () => {
      const res = await finish({});
      if (!res.ok) {
        setFailure("error" in res ? res.error : "Ton profil n'a pas pu être enregistré. Réessaie dans un instant.");
        return;
      }
      window.location.assign(`/?${CHECKLIST_PARAM}=1`);
    });

  const ctx: StepContext = {
    answers,
    set,
    errors,
    cv,
    setCv,
    userId: props.userId,
    gmail: props.gmail,
    claudeConnected: props.claudeConnected,
    onConnectGmail: connectGmail,
  };

  const view: AssistantProps = {
    screen,
    ctx,
    copy: screen === "fin" ? null : stepCopy(screen, ctx),
    heading,
    travel,
    pending,
    failure,
    skipped,
    paid,
    canBack: previousScreen(screen) !== null && screen !== "fin",
    onBack: back,
    onSkip: () => (screen === "fin" ? undefined : advance(screen, true)),
    onNext: () => (screen === "fin" ? openApp() : advance(screen, false)),
    onJump: jump,
    onOpenApp: openApp,
  };

  return <OnboardingAssistant {...view} />;
}
