"use client";

/**
 * Accueil : l'assistant en étapes (choix de Ben du 16/11). Plein écran, les sept étapes nommées
 * en haut (celles déjà vues se rouvrent), une question par page, le profil qui se construit à
 * droite, Retour · Plus tard · Continuer dans la barre du bas.
 */
import type { RefObject } from "react";
import { KairoLockup } from "@/components/shell/brand";
import { languageLabel, placeLabel } from "@/lib/feasibility";
import { monthLabel, ONBOARDING_STEPS, STEP_LABELS, STUDY_LEVEL_LABELS, type OnboardingScreen, type OnboardingStep } from "@/lib/onboarding";
import { isStudyLevel } from "@/lib/types";
import { finCopy, FirstOfferList, useFirstOffers, type FinState } from "./fin";
import { domainsFirst, headlineOf, SPACE_CHOICES, upperFirst, type Answers } from "./model";
import { StepBody, type StepContext, type StepCopy } from "./steps";

export interface AssistantProps {
  screen: OnboardingScreen;
  ctx: StepContext;
  copy: StepCopy | null;
  heading: RefObject<HTMLHeadingElement | null>;
  travel: "forward" | "back";
  pending: boolean;
  failure: string | null;
  skipped: ReadonlySet<OnboardingStep>;
  paid: boolean;
  canBack: boolean;
  onBack: () => void;
  onSkip: () => void;
  onNext: () => void;
  onJump: (step: OnboardingStep) => void;
  onOpenApp: () => void;
}

const TOTAL = ONBOARDING_STEPS.length;

export function stepIndex(screen: OnboardingScreen): number {
  return screen === "fin" ? TOTAL : ONBOARDING_STEPS.indexOf(screen);
}

/** Ce que la personne a répondu à une étape, en une ligne ; null = rien (pas encore, ou passé). */
function summaryOf(step: OnboardingStep, a: Answers, cvStored: boolean, cvName: string | null): string | null {
  const line = answerLine(step, a, cvStored, cvName);
  // Une réponse prend la majuscule ; un nom de fichier reste tel quel.
  return line && step !== "cv" ? upperFirst(line) : line;
}

function answerLine(step: OnboardingStep, a: Answers, cvStored: boolean, cvName: string | null): string | null {
  switch (step) {
    case "cv":
      return cvName ?? (cvStored ? "CV dans ton dossier" : null);
    case "parcours": {
      const parts = [isStudyLevel(a.studyLevel) ? STUDY_LEVEL_LABELS[a.studyLevel] : null, a.languages.map(languageLabel).join(", ") || null];
      return parts.filter(Boolean).join(" · ") || null;
    }
    case "cherche": {
      const kinds = SPACE_CHOICES.filter((s) => a.spaces.includes(s.id)).map((s) => s.label.replace(/^Un /, ""));
      const words = domainsFirst(a.keywords);
      const parts = [kinds.join(", ") || null, words.slice(0, 4).join(", ") + (words.length > 4 ? ` +${words.length - 4}` : "") || null];
      return parts.filter(Boolean).join(" · ") || null;
    }
    case "quand": {
      const parts = [a.earliestStart ? `dès ${monthLabel(a.earliestStart)}` : null, a.maxFullTimeMonths ? `${a.maxFullTimeMonths} mois au plus` : null];
      return parts.filter(Boolean).join(" · ") || null;
    }
    case "ou": {
      const places = [...a.locations, ...(a.worldwide ? ["partout dans le monde"] : [])];
      const rights = a.places.workCountries.length ? `sans visa : ${a.places.workCountries.map(placeLabel).join(", ")}` : null;
      return [places.join(", ") || null, rights].filter(Boolean).join(" · ") || null;
    }
    case "entreprises":
      return a.targets.length ? a.targets.slice(0, 3).map((t) => t.company).join(", ") + (a.targets.length > 3 ? ` +${a.targets.length - 3}` : "") : null;
    case "connecter":
      return a.alertEmail ? "e-mail du jour" : null;
  }
}

/** Rien à « Ce que tu cherches » : ni mot-clé, ni phrase (même composée). */
function searchEmpty(p: AssistantProps): boolean {
  return p.ctx.answers.keywords.length === 0 && !headlineOf(p.ctx.answers);
}

function cvName(ctx: StepContext): string | null {
  return ctx.cv.phase === "read" ? ctx.cv.name : null;
}

/** Retour de Stripe, paiement passé : confirmé sur le premier écran seulement. */
function PaidNote({ paid }: { paid: boolean }) {
  return paid ? (
    <p className="onb-paid" role="status">
      Ton abonnement Kairo Pro est actif.
    </p>
  ) : null;
}

function Failure({ text }: { text: string | null }) {
  return text ? (
    <p className="onb-error" role="alert">
      {text}
    </p>
  ) : null;
}

/** Retour · Plus tard · Continuer (ou « Ouvrir Kairo » à la fin). */
function Actions({ p, fin }: { p: AssistantProps; fin?: FinState }) {
  if (p.screen === "fin") {
    return (
      <div className="onb-actions">
        <button type="button" className="onb-btn onb-btn-go" onClick={p.onOpenApp} disabled={p.pending}>
          {p.pending ? "Ouverture…" : fin?.phase === "ready" && fin.offers.length > 0 ? "Voir toutes mes offres" : "Ouvrir Kairo"}
        </button>
      </div>
    );
  }
  return (
    <div className="onb-actions">
      {p.canBack ? (
        <button type="button" className="onb-btn onb-btn-text onb-back" onClick={p.onBack} disabled={p.pending}>
          Retour
        </button>
      ) : null}
      <span className="onb-actions-end">
        <button type="button" className="onb-btn onb-btn-text" onClick={p.onSkip} disabled={p.pending}>
          Plus tard
        </button>
        <button type="button" className="onb-btn onb-btn-go" onClick={p.onNext} disabled={p.pending} aria-busy={p.pending || undefined}>
          {p.pending ? "Enregistrement…" : (p.copy?.next ?? "Continuer")}
        </button>
      </span>
    </div>
  );
}

export function OnboardingAssistant(p: AssistantProps) {
  const at = stepIndex(p.screen);
  const offers = useFirstOffers(p.ctx.answers.spaces, p.screen === "fin" ? "finish" : "off");
  const copy = p.screen === "fin" ? finCopy(offers, searchEmpty(p)) : p.copy!;
  return (
    <div className="onb onb-flow">
      <header className="onb-top">
        <KairoLockup height={22} />
        <nav aria-label="Étapes de l'accueil">
          <ol className="onb-steps">
            {ONBOARDING_STEPS.map((step, i) => {
              const state = i < at ? "done" : i === at ? "now" : "next";
              return (
                <li key={step} data-state={state}>
                  {/* À la fin, l'accueil est enregistré : plus rien à rouvrir d'ici (Réglages le fait). */}
                  {i < at && p.screen !== "fin" ? (
                    <button type="button" onClick={() => p.onJump(step)}>
                      <span className="onb-num" aria-hidden="true">
                        {i + 1}
                      </span>
                      <span className="onb-step-label">{STEP_LABELS[step]}</span>
                    </button>
                  ) : (
                    <span aria-current={i === at ? "step" : undefined}>
                      <span className="onb-num" aria-hidden="true">
                        {i + 1}
                      </span>
                      <span className="onb-step-label">{STEP_LABELS[step]}</span>
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
        </nav>
        <span className="onb-count">{p.screen === "fin" ? "Terminé" : `Étape ${at + 1} sur ${TOTAL}`}</span>
      </header>
      <div className="onb-body" data-solo={p.screen === "fin" || undefined}>
        <main className="onb-main" key={p.screen} data-travel={p.travel}>
          <PaidNote paid={p.paid} />
          <h1 ref={p.heading} tabIndex={-1}>
            {copy.title}
          </h1>
          <p className="onb-lede">{copy.lede}</p>
          <div className="onb-fields">{p.screen === "fin" ? <FirstOfferList state={offers} searchEmpty={searchEmpty(p)} /> : <StepBody step={p.screen} ctx={p.ctx} />}</div>
          <Failure text={p.failure} />
        </main>
        {p.screen !== "fin" ? <ProfileAside p={p} /> : null}
      </div>
      <footer className="onb-bar" data-solo={p.screen === "fin" || undefined}>
        <Actions p={p} fin={offers} />
      </footer>
    </div>
  );
}

/** Le profil qui se construit, réponse après réponse. */
function ProfileAside({ p }: { p: AssistantProps }) {
  const a = p.ctx.answers;
  const headline = headlineOf(a);
  return (
    <aside className="onb-side" aria-label="Ton profil">
      <h2>Ton profil</h2>
      <dl className="onb-profile">
        {ONBOARDING_STEPS.filter((s) => s !== "connecter").map((step) => {
          const said = summaryOf(step, a, p.ctx.cv.stored, cvName(p.ctx));
          return (
            <div key={step} data-filled={said ? "" : undefined}>
              <dt>{STEP_LABELS[step]}</dt>
              <dd>{said ?? (p.skipped.has(step) ? "Plus tard" : "—")}</dd>
            </div>
          );
        })}
      </dl>
      {headline ? (
        <p className="onb-headline">
          <span>Ce que Kairo retient</span>« {headline} »
        </p>
      ) : null}
      <p className="onb-note">Kairo note les offres sur ce profil à la fin de l&apos;accueil.</p>
    </aside>
  );
}
