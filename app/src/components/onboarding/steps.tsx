"use client";

/**
 * Accueil : le contenu de chaque étape (questions et contrôles) ; l'écran autour est
 * `assistant.tsx`. Contrôles natifs sous des puces
 * (cases, boutons radio) : clavier, lecteur d'écran et roue du téléphone sans rien réinventer.
 */
import { useId, useMemo, useRef, useState, type ReactNode } from "react";
import { LanguageChoices, PlaceChoices } from "@/components/ui/feasibility-fields";
import { Switch } from "@/components/ui/switch";
import { DOCUMENT_BUCKET, documentPath, documentProblem } from "@/lib/copilot-documents";
import { confirmDocument } from "@/lib/copilot-documents-actions";
import { languageLabel } from "@/lib/feasibility";
import { CONNECT_RESULT, type ConnectResult } from "@/lib/mail-gmail";
import { MCP_PAGE_URL_FR } from "@/lib/mcp/page";
import { monthLabel, STUDY_LEVEL_LABELS, type OnboardingErrors, type OnboardingStep } from "@/lib/onboarding";
import { factsFromCv, hasFacts, type CvFacts } from "@/lib/onboarding-cv";
import { splitCv } from "@/lib/cv/split";
import { browserSupabase } from "@/lib/supabase-env";
import { FAMILIES, isListed, setTier, TIER_LABEL, TARGETS_MAX, toggleFirm, type CompanyTarget } from "@/lib/targets";
import { STUDY_LEVELS } from "@/lib/types";
import {
  CITY_SUGGESTIONS,
  COMMON_LANGUAGES,
  DOMAIN_SUGGESTIONS,
  DURATION_CHOICES,
  headlineOf,
  SPACE_CHOICES,
  toggle,
  union,
  upcomingMonths,
  upperFirst,
  type Answers,
} from "./model";

export interface StepContext {
  answers: Answers;
  set: (next: Partial<Answers>) => void;
  errors: OnboardingErrors;
  cv: CvState;
  setCv: (next: CvState) => void;
  userId: string | null;
  gmail: { offered: boolean; connected: boolean; result: string | null };
  claudeConnected: boolean;
  onConnectGmail: () => void;
}

export type CvState =
  | { phase: "idle"; stored: boolean }
  | { phase: "reading"; name: string; stored: boolean }
  | { phase: "read"; name: string; facts: CvFacts; stored: boolean; storeError: string | null }
  | { phase: "error"; message: string; stored: boolean };

export interface StepCopy {
  title: string;
  lede: string;
  /** Libellé du bouton principal. */
  next: string;
}

export function stepCopy(step: OnboardingStep, ctx: Pick<StepContext, "cv" | "answers">): StepCopy {
  switch (step) {
    case "cv":
      return {
        title: "Commence par ton CV",
        lede: "Kairo le lit dans ton navigateur et préremplit les questions suivantes. Rien n'est envoyé à une IA ; tu corriges tout à l'étape d'après.",
        next: ctx.cv.phase === "read" ? "Continuer" : "Continuer sans CV",
      };
    case "parcours":
      return { title: "Où en es-tu dans tes études ?", lede: "Une offre qui demande un autre niveau descend dans ton classement, sans disparaître.", next: "Continuer" };
    case "cherche":
      return { title: "Qu'est-ce que tu cherches ?", lede: "C'est ce qui pèse le plus sur la note de chaque offre.", next: "Continuer" };
    case "quand":
      return { title: "À partir de quand, et pour combien de temps ?", lede: "Pour repérer les offres qui commencent trop tôt ou durent trop longtemps.", next: "Continuer" };
    case "ou":
      return { title: "Où aimerais-tu travailler ?", lede: "Le lieu pèse sur la note. Aucune offre n'est cachée pour son pays ou une question de visa.", next: "Continuer" };
    case "entreprises":
      return {
        title: "Des entreprises te font rêver ?",
        lede: "Leurs offres montent dans ton classement, les rêves plus que les cibles.",
        next: ctx.answers.targets.length > 0 ? "Continuer" : "Continuer sans entreprise",
      };
    case "connecter":
      return { title: "Deux connexions, si tu veux", lede: "Les deux sont facultatives et se coupent quand tu veux, dans Réglages.", next: "Voir mes offres" };
  }
}

export function StepBody({ step, ctx }: { step: OnboardingStep; ctx: StepContext }) {
  switch (step) {
    case "cv":
      return <CvStep ctx={ctx} />;
    case "parcours":
      return <ParcoursStep ctx={ctx} />;
    case "cherche":
      return <ChercheStep ctx={ctx} />;
    case "quand":
      return <QuandStep ctx={ctx} />;
    case "ou":
      return <OuStep ctx={ctx} />;
    case "entreprises":
      return <EntreprisesStep ctx={ctx} />;
    case "connecter":
      return <ConnecterStep ctx={ctx} />;
  }
}

/* ------------------------------------------------------------------ */
/* Petits contrôles                                                    */
/* ------------------------------------------------------------------ */

function Group({ label, help, children, error }: { label: string; help?: string; children: ReactNode; error?: string }) {
  const id = useId();
  return (
    <fieldset className="onb-group" aria-describedby={help || error ? `${id}-h` : undefined}>
      <legend className="onb-legend">{label}</legend>
      {help ? (
        <p className="onb-help" id={`${id}-h`}>
          {help}
        </p>
      ) : null}
      {children}
      {error ? (
        <p className="onb-error" role="alert">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

function Chip({
  type,
  name,
  checked,
  onChange,
  children,
  hint,
}: {
  type: "checkbox" | "radio";
  name: string;
  checked: boolean;
  onChange: () => void;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <label className="onb-chip" data-on={checked ? "" : undefined}>
      <input type={type} name={name} checked={checked} onChange={onChange} />
      <span className="onb-chip-text">{children}</span>
      {hint ? <span className="onb-chip-hint">{hint}</span> : null}
    </label>
  );
}

/** Une étiquette libre : champ + « Ajouter » (Entrée ajoute aussi). */
function AddTag({ label, placeholder, onAdd }: { label: string; placeholder: string; onAdd: (tag: string) => void }) {
  const [draft, setDraft] = useState("");
  const id = useId();
  const add = () => {
    const tag = draft.replace(/\s+/g, " ").trim();
    if (!tag) return;
    onAdd(tag.slice(0, 60));
    setDraft("");
  };
  return (
    <div className="onb-add">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <input
        id={id}
        className="onb-input"
        value={draft}
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            add();
          }
        }}
      />
      <button type="button" className="onb-btn onb-btn-quiet" onClick={add} disabled={!draft.trim()}>
        Ajouter
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Ton CV                                                              */
/* ------------------------------------------------------------------ */

function CvStep({ ctx }: { ctx: StepContext }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const { cv } = ctx;

  const read = async (file: File) => {
    const head = new Uint8Array(await file.slice(0, 5).arrayBuffer());
    const problem = documentProblem(file, head);
    if (problem) return ctx.setCv({ phase: "error", message: problem, stored: cv.stored });
    ctx.setCv({ phase: "reading", name: file.name, stored: cv.stored });
    try {
      const { readPdf } = await import("@/components/cv/read-pdf");
      const facts = factsFromCv(splitCv(await readPdf(await file.arrayBuffer())));
      // Ce que le CV prouve s'ajoute à ce qui est déjà dit, sans jamais le remplacer.
      ctx.set({
        studyLevel: ctx.answers.studyLevel || facts.studyLevel?.value || "",
        languages: union(ctx.answers.languages, facts.languages.map((l) => l.value)),
        keywords: union(ctx.answers.keywords, facts.skills.map((s) => s.value)),
      });
      const storeError = await store(file);
      ctx.setCv({ phase: "read", name: file.name, facts, stored: storeError === null || cv.stored, storeError });
    } catch (err) {
      const message =
        err instanceof Error && err.name === "UnreadablePdf"
          ? err.message
          : err instanceof Error && /texte lisible/.test(err.message)
            ? err.message
            : "Ce PDF n'a pas pu être lu. Tu peux continuer sans : les questions suivantes suffisent.";
      ctx.setCv({ phase: "error", message, stored: cv.stored });
    }
  };

  // Le CV rejoint le dossier du compte (Mon CV, dossiers de candidature) : même dépôt que Réglages.
  const store = async (file: File): Promise<string | null> => {
    if (!ctx.userId) return null;
    // Le client est chargé à part : un import raté n'est pas un CV illisible, seulement un CV pas encore rangé.
    const up = await browserSupabase()
      .then((sb) => sb.storage.from(DOCUMENT_BUCKET).upload(documentPath(ctx.userId!, "cv"), file, { upsert: true, contentType: "application/pdf" }))
      .catch((error: unknown) => ({ error }));
    if (up.error) return "Ton CV est lu, mais pas encore rangé dans ton dossier. Tu pourras l'ajouter dans Réglages.";
    const done = await confirmDocument("cv");
    return done.ok ? null : "Ton CV est lu, mais pas encore rangé dans ton dossier. Tu pourras l'ajouter dans Réglages.";
  };

  return (
    <div className="onb-cv">
      <div
        className="onb-drop"
        data-over={over ? "" : undefined}
        data-phase={cv.phase}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const file = e.dataTransfer.files[0];
          if (file) void read(file);
        }}
      >
        <input
          ref={input}
          type="file"
          accept="application/pdf"
          className="sr-only"
          id="onb-cv-file"
          aria-label="Ton CV, en PDF"
          // Le bouton « Choisir un PDF » l'ouvre : un seul arrêt au clavier.
          tabIndex={-1}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void read(file);
            e.target.value = "";
          }}
        />
        {cv.phase === "reading" ? (
          <p className="onb-drop-line" role="status">
            Lecture de {cv.name}…
          </p>
        ) : (
          <>
            <p className="onb-drop-line">
              {cv.phase === "read" ? `${cv.name} est lu.` : cv.stored ? "Ton CV est déjà dans ton dossier." : "Dépose ton CV ici, en PDF."}
            </p>
            <button type="button" className="onb-btn onb-btn-quiet" onClick={() => input.current?.click()}>
              {cv.phase === "read" || cv.stored ? "Choisir un autre PDF" : "Choisir un PDF"}
            </button>
          </>
        )}
      </div>
      {cv.phase === "error" ? (
        <p className="onb-error" role="alert">
          {cv.message}
        </p>
      ) : null}
      {cv.phase === "read" ? <CvFound facts={cv.facts} storeError={cv.storeError} /> : null}
    </div>
  );
}

/** Ce que Kairo a lu, chaque fait avec sa ligne : la personne voit d'où il vient. */
export function CvFound({ facts, storeError }: { facts: CvFacts; storeError: string | null }) {
  if (!hasFacts(facts)) {
    return (
      <p className="onb-note" role="status">
        Kairo n&apos;a reconnu ni niveau d&apos;études, ni langue, ni compétence dans ce PDF. Les questions suivantes suffisent.
      </p>
    );
  }
  return (
    <div className="onb-found" role="status">
      <dl>
        {facts.studyLevel ? (
          <div>
            <dt>Niveau</dt>
            <dd>
              {STUDY_LEVEL_LABELS[facts.studyLevel.value]}
              <q>{facts.studyLevel.line}</q>
            </dd>
          </div>
        ) : null}
        {facts.languages.length ? (
          <div>
            <dt>Langues</dt>
            <dd>{upperFirst(facts.languages.map((l) => languageLabel(l.value)).join(", "))}</dd>
          </div>
        ) : null}
        {facts.skills.length ? (
          <div>
            <dt>Compétences</dt>
            <dd>{facts.skills.map((s) => s.value).join(", ")}</dd>
          </div>
        ) : null}
      </dl>
      {storeError ? <p className="onb-note">{storeError}</p> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Ton parcours                                                        */
/* ------------------------------------------------------------------ */

function ParcoursStep({ ctx }: { ctx: StepContext }) {
  const { answers: a } = ctx;
  const others = a.languages.filter((code) => !COMMON_LANGUAGES.includes(code));
  return (
    <>
      <Group label="Niveau d'études" error={ctx.errors.studyLevel}>
        <div className="onb-chips">
          {STUDY_LEVELS.map((level) => (
            <Chip key={level} type="radio" name="studyLevel" checked={a.studyLevel === level} onChange={() => ctx.set({ studyLevel: level })}>
              {STUDY_LEVEL_LABELS[level]}
            </Chip>
          ))}
        </div>
      </Group>
      <Group label="Langues dans lesquelles tu peux travailler" help="Une annonce écrite dans une autre langue descend un peu.">
        <div className="onb-chips">
          {COMMON_LANGUAGES.map((code) => (
            <Chip key={code} type="checkbox" name="languages" checked={a.languages.includes(code)} onChange={() => ctx.set({ languages: toggle(a.languages, code) })}>
              {upperFirst(languageLabel(code))}
            </Chip>
          ))}
        </div>
        <details className="onb-more" open={others.length > 0}>
          <summary>Une autre langue</summary>
          <LanguageChoices value={others} onChange={(next) => ctx.set({ languages: [...a.languages.filter((c) => COMMON_LANGUAGES.includes(c)), ...next] })} />
        </details>
      </Group>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Ce que tu cherches                                                  */
/* ------------------------------------------------------------------ */

function ChercheStep({ ctx }: { ctx: StepContext }) {
  const { answers: a } = ctx;
  const id = useId();
  // Les domaines proposés, puis ceux que la personne a déjà (CV, saisie) : tous en puces.
  const domains = union(DOMAIN_SUGGESTIONS, a.keywords);
  const composed = headlineOf({ ...a, headline: "" });
  return (
    <>
      <Group label="Type d'offre" help="Plusieurs choix possibles.">
        <div className="onb-chips onb-chips-wide">
          {SPACE_CHOICES.map((s) => (
            <Chip key={s.id} type="checkbox" name="spaces" checked={a.spaces.includes(s.id)} hint={s.help} onChange={() => ctx.set({ spaces: toggle(a.spaces, s.id) })}>
              {s.label}
            </Chip>
          ))}
        </div>
      </Group>
      <Group label="Domaines et compétences" help={a.keywords.length ? `${a.keywords.length} choisis.` : "Choisis-en quelques-uns, ou ajoute les tiens."}>
        <div className="onb-chips">
          {domains.map((d) => (
            <Chip key={d} type="checkbox" name="keywords" checked={a.keywords.some((k) => k.toLowerCase() === d.toLowerCase())} onChange={() => ctx.set({ keywords: a.keywords.some((k) => k.toLowerCase() === d.toLowerCase()) ? a.keywords.filter((k) => k.toLowerCase() !== d.toLowerCase()) : [...a.keywords, d] })}>
              {d}
            </Chip>
          ))}
        </div>
        <AddTag label="Ajouter un domaine ou une compétence" placeholder="Un autre domaine, une techno…" onAdd={(tag) => ctx.set({ keywords: union(a.keywords, [tag]) })} />
      </Group>
      <div className="onb-group">
        <label className="onb-legend" htmlFor={id}>
          En une phrase, si tu veux
        </label>
        <p className="onb-help" id={`${id}-h`}>
          {composed ? <>Sans phrase, Kairo retient : « {composed} »</> : "Comme tu le dirais à un recruteur."}
        </p>
        <textarea
          id={id}
          aria-describedby={`${id}-h`}
          className="onb-input onb-area"
          rows={3}
          maxLength={600}
          value={a.headline}
          onChange={(e) => ctx.set({ headline: e.target.value })}
          placeholder="Un stage de six mois en machine learning, idéalement dans une équipe de recherche appliquée."
        />
        {ctx.errors.headline ? (
          <p className="onb-error" role="alert">
            {ctx.errors.headline}
          </p>
        ) : null}
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Quand                                                               */
/* ------------------------------------------------------------------ */

function QuandStep({ ctx }: { ctx: StepContext }) {
  const { answers: a } = ctx;
  const months = useMemo(() => upcomingMonths(new Date()), []);
  const inList = a.earliestStart === "" || months.some((m) => m.value === a.earliestStart);
  return (
    <>
      <Group label="Début au plus tôt" error={ctx.errors.earliestStart}>
        <div className="onb-chips onb-months">
          <Chip type="radio" name="earliestStart" checked={a.earliestStart === ""} onChange={() => ctx.set({ earliestStart: "" })}>
            Dès que possible
          </Chip>
          {months.map((m, i) => (
            <Chip key={m.value} type="radio" name="earliestStart" checked={a.earliestStart === m.value} onChange={() => ctx.set({ earliestStart: m.value })}>
              {m.label}
              {i === 0 || m.label === "janv." ? <span className="onb-year"> {m.year}</span> : null}
            </Chip>
          ))}
        </div>
        {!inList ? <p className="onb-help">Choisi : {monthLabel(a.earliestStart)}.</p> : null}
      </Group>
      <Group label="Durée à temps plein, au plus" error={ctx.errors.maxFullTimeMonths}>
        <div className="onb-chips">
          {DURATION_CHOICES.map((d) => (
            <Chip key={d.label} type="radio" name="maxFullTimeMonths" checked={a.maxFullTimeMonths === d.value} onChange={() => ctx.set({ maxFullTimeMonths: d.value })}>
              {d.label}
            </Chip>
          ))}
        </div>
      </Group>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Où                                                                  */
/* ------------------------------------------------------------------ */

function OuStep({ ctx }: { ctx: StepContext }) {
  const { answers: a } = ctx;
  const cities = union(CITY_SUGGESTIONS, a.locations);
  return (
    <>
      <Group label="Villes ou pays">
        <div className="onb-chips">
          {cities.map((c) => (
            <Chip key={c} type="checkbox" name="locations" checked={a.locations.includes(c)} onChange={() => ctx.set({ locations: toggle(a.locations, c) })}>
              {c}
            </Chip>
          ))}
        </div>
        <AddTag label="Ajouter une ville ou un pays" placeholder="Une autre ville, un pays…" onAdd={(tag) => ctx.set({ locations: union(a.locations, [tag]) })} />
        <Switch className="onb-switch" label="Partout dans le monde" checked={a.worldwide} onChange={(e) => ctx.set({ worldwide: e.target.checked })} />
      </Group>
      <Group label="Là où tu peux travailler" help="Sans visa, ou avec un visa que l'employeur parraine. Une offre ailleurs porte un repère « visa », elle n'est jamais cachée.">
        <div className="onb-pair">
          <div>
            <p className="onb-sub">Sans visa</p>
            <PlaceChoices list="workCountries" places={a.places} onChange={(places) => ctx.set({ places })} />
          </div>
          <div>
            <p className="onb-sub">Avec un visa</p>
            <PlaceChoices list="visaCountries" places={a.places} onChange={(places) => ctx.set({ places })} />
          </div>
        </div>
      </Group>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Entreprises                                                         */
/* ------------------------------------------------------------------ */

function initials(name: string): string {
  const words = name.replace(/[^\p{L}\p{N} &]/gu, " ").split(/\s+/).filter((w) => w && w !== "&");
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "?").slice(0, 2)).toUpperCase();
}

function EntreprisesStep({ ctx }: { ctx: StepContext }) {
  const { answers: a } = ctx;
  const [family, setFamily] = useState(FAMILIES[0]?.key ?? "");
  const [query, setQuery] = useState("");
  const searchId = useId();
  const q = query.trim().toLowerCase();
  const firms = q
    ? FAMILIES.flatMap((f) => f.firms).filter((firm) => [firm.name, ...firm.aliases].some((n) => n.toLowerCase().includes(q)))
    : (FAMILIES.find((f) => f.key === family)?.firms ?? []);
  const full = a.targets.length >= TARGETS_MAX;
  const tierOf = (name: string) => a.targets.find((t) => t.company === name)?.tier;
  return (
    <>
      <div className="onb-firm-tools">
        <label htmlFor={searchId} className="sr-only">
          Chercher une entreprise
        </label>
        <input id={searchId} className="onb-input" type="search" placeholder="Chercher une entreprise" value={query} onChange={(e) => setQuery(e.target.value)} />
        {!q ? (
          <div className="onb-tabs" role="group" aria-label="Familles d'entreprises">
            {FAMILIES.map((f) => (
              <button key={f.key} type="button" aria-pressed={family === f.key} className="onb-tab" onClick={() => setFamily(f.key)}>
                {f.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <ul className="onb-firms" aria-label={q ? "Résultats" : (FAMILIES.find((f) => f.key === family)?.label ?? "Entreprises")}>
        {firms.map((firm) => {
          const on = isListed(a.targets, firm);
          return (
            <li key={firm.name}>
              <button
                type="button"
                className="onb-firm"
                aria-pressed={on}
                disabled={!on && full}
                onClick={() => ctx.set({ targets: toggleFirm(a.targets, firm) })}
              >
                <span className="onb-firm-mark" aria-hidden="true">
                  {initials(firm.name)}
                </span>
                <span className="onb-firm-name">{firm.name}</span>
              </button>
            </li>
          );
        })}
        {firms.length === 0 ? <li className="onb-note">Aucune entreprise de la liste ne correspond. Tu pourras en ajouter d&apos;autres dans Réglages.</li> : null}
      </ul>
      {a.targets.length > 0 ? <ChosenTargets targets={a.targets} tierOf={tierOf} onTier={(company, tier) => ctx.set({ targets: setTier(a.targets, company, tier) })} /> : null}
    </>
  );
}

function ChosenTargets({
  targets,
  onTier,
}: {
  targets: CompanyTarget[];
  tierOf: (name: string) => 1 | 2 | undefined;
  onTier: (company: string, tier: 1 | 2) => void;
}) {
  return (
    <div className="onb-chosen">
      <p className="onb-sub">{targets.length === 1 ? "1 entreprise choisie" : `${targets.length} entreprises choisies`}</p>
      <ul>
        {targets.map((t) => (
          <li key={t.company}>
            <span>{t.company}</span>
            <span className="onb-tier" role="group" aria-label={`Niveau pour ${t.company}`}>
              {([1, 2] as const).map((tier) => (
                <button key={tier} type="button" aria-pressed={t.tier === tier} onClick={() => onTier(t.company, tier)}>
                  {TIER_LABEL[tier]}
                </button>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Connecter                                                           */
/* ------------------------------------------------------------------ */

function ConnecterStep({ ctx }: { ctx: StepContext }) {
  const { answers: a } = ctx;
  const gmailNote = ctx.gmail.result && ctx.gmail.result in CONNECT_RESULT ? CONNECT_RESULT[ctx.gmail.result as ConnectResult] : null;
  return (
    <div className="onb-connect">
      <section className="onb-link-row" aria-labelledby="onb-gmail">
        <div>
          <h2 id="onb-gmail">Tes candidatures dans Gmail</h2>
          <p>
            Kairo lit ta boîte en lecture seule, retrouve les candidatures déjà envoyées et suit les réponses. Il ne garde jamais le corps d&apos;un
            e-mail.
          </p>
          {gmailNote ? (
            <p className="onb-note" role="status">
              {gmailNote}
            </p>
          ) : null}
        </div>
        {ctx.gmail.connected ? (
          <span className="onb-done">Connecté</span>
        ) : ctx.gmail.offered ? (
          <button type="button" className="onb-btn onb-btn-quiet" onClick={ctx.onConnectGmail}>
            Connecter Gmail
          </button>
        ) : (
          <span className="onb-note">Indisponible pour l&apos;instant</span>
        )}
      </section>
      <section className="onb-link-row" aria-labelledby="onb-claude">
        <div>
          <h2 id="onb-claude">Kairo dans Claude</h2>
          <p>Demande à Claude tes meilleures offres ou tes prochaines échéances : il lit ton compte Kairo, et rien ne s&apos;écrit sans ton accord.</p>
        </div>
        {ctx.claudeConnected ? (
          <span className="onb-done">Connecté</span>
        ) : (
          <a className="onb-btn onb-btn-quiet" href={MCP_PAGE_URL_FR} target="_blank" rel="noopener">
            Voir comment faire
          </a>
        )}
      </section>
      <Switch
        className="onb-switch"
        label="Recevoir l'e-mail du jour"
        hint="Les nouvelles offres bien notées, une fois par jour."
        checked={a.alertEmail}
        onChange={(e) => ctx.set({ alertEmail: e.target.checked })}
      />
    </div>
  );
}
