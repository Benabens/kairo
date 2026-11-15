"use client";

import { startTransition, useActionState, useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { LanguageChoices, PlaceChoices } from "@/components/ui/feasibility-fields";
import { TargetsPicker } from "@/components/ui/targets-picker";
import type { CompanyTarget } from "@/lib/targets";
import type { Places } from "@/lib/feasibility";
import { cleanTags, HEADLINE_MAX, STUDY_LEVEL_LABELS, TAGS_MAX, type OnboardingField } from "@/lib/onboarding";
import { DEFAULT_ALERT_THRESHOLD, STUDY_LEVELS } from "@/lib/types";
import { completeOnboarding, type WelcomeState } from "./actions";
import { Switch } from "@/components/ui/switch";
import { GmailConsentSteps } from "@/components/mail/gmail-connect";

const INITIAL: WelcomeState = {};
/** Ordre de lecture du formulaire : le premier champ en erreur reçoit le focus. */
const ORDER: OnboardingField[] = ["headline", "keywords", "locations", "studyLevel", "earliestStart", "maxFullTimeMonths"];

export function WelcomeForm({ gmailOffered = false }: { gmailOffered?: boolean }) {
  const [state, action, pending] = useActionState(completeOnboarding, INITIAL);
  const [gmail, setGmail] = useState(false);
  useEffect(() => {
    if (state.goTo) window.location.assign(state.goTo);
  }, [state.goTo]);
  const form = useRef<HTMLFormElement>(null);
  // Listes fermées, tenues ici : un pays ajouté d'un côté quitte l'autre (`withPlace`).
  const [places, setPlaces] = useState<Places>({ workCountries: [], visaCountries: [] });
  const [languages, setLanguages] = useState<string[]>([]);
  // Entreprises cibles (175) : rien de coché d'office ; la liste part en JSON avec le formulaire.
  const [targets, setTargets] = useState<CompanyTarget[]>([]);
  // Une erreur vaut pour la réponse qui l'a produite : dès que son champ est modifié, elle
  // s'efface (le serveur revalide à l'envoi suivant).
  const [touched, setTouched] = useState<{ after: WelcomeState; fields: Set<string> }>({ after: state, fields: new Set() });
  const edited = touched.after === state ? touched.fields : new Set<string>();
  const errors = Object.fromEntries(Object.entries(state.errors ?? {}).filter(([field]) => !edited.has(field))) as NonNullable<
    WelcomeState["errors"]
  >;
  const edit = (e: { target: EventTarget }) => {
    const field = (e.target as HTMLElement).closest("[data-name]")?.getAttribute("data-name");
    if (field && state.errors?.[field as OnboardingField] && !edited.has(field)) {
      setTouched({ after: state, fields: new Set([...edited, field]) });
    }
  };

  // Après un refus : le focus va au premier champ à corriger (lecteurs d'écran et clavier).
  useEffect(() => {
    const first = ORDER.find((f) => state.errors?.[f]);
    if (first) form.current?.querySelector<HTMLElement>(`[data-field="${first}"]`)?.focus();
  }, [state]);

  // L'envoi est tenu ici, pas par `action=` : React vide les champs non contrôlés après une
  // action, même refusée — une seule erreur effaçait toute la saisie (phrase, mots-clés, case).
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // Le bouton cliqué fait partie de l'envoi (« Plus tard » porte name=later).
    const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
    startTransition(() => action(data));
  };

  return (
    <form ref={form} onSubmit={submit} className="welcome-form" noValidate onInput={edit} onChange={edit}>
      <Field
        name="headline"
        label="Ce que tu cherches"
        optional
        help="Une phrase, comme tu le dirais à un recruteur. C'est ce qui pèse le plus sur la note."
        error={errors.headline}
      >
        {(ids) => (
          <textarea
            {...ids}
            name="headline"
            data-field="headline"
            className="field-in field-area"
            rows={3}
            maxLength={HEADLINE_MAX}
            autoFocus
            placeholder="Étudiante en master d'informatique, je cherche un stage de 6 mois en machine learning à partir de février 2027."
          />
        )}
      </Field>

      <Field
        name="keywords"
        label="Mots-clés"
        optional
        help="Technologies, métiers, domaines. Entrée ou virgule pour ajouter."
        error={errors.keywords}
      >
        {(ids) => <TagInput {...ids} name="keywords" placeholder="python, data, finance…" />}
      </Field>

      <Field
        name="locations"
        label="Lieux"
        optional
        help="Villes ou pays qui t'intéressent. Ils pèsent sur la note ; aucune offre n'est écartée pour son lieu."
        error={errors.locations}
      >
        {(ids) => <TagInput {...ids} name="locations" placeholder="Paris, Zurich, Londres…" />}
      </Field>

      <Field
        name="studyLevel"
        label="Niveau d'études"
        help="Une offre qui demande un niveau au-dessus du tien descend dans le classement."
        error={errors.studyLevel}
      >
        {(ids) => (
          <select {...ids} name="studyLevel" data-field="studyLevel" className="field-in" required defaultValue="">
            <option value="" disabled>
              Choisir…
            </option>
            {STUDY_LEVELS.map((level) => (
              <option key={level} value={level}>
                {STUDY_LEVEL_LABELS[level]}
              </option>
            ))}
          </select>
        )}
      </Field>

      {/* Faisabilité : facultatif. Vide, aucune offre n'est pénalisée pour son lieu ou sa langue. */}
      <Field
        name="worldwide"
        label="Zones de recherche"
        optional
        help="Le pays ne baisse jamais la note ; ce choix indique simplement que tu envisages tous les pays avec un visa."
      >
        {(ids) => <Switch {...ids} name="worldwide" data-field="worldwide" label="Partout dans le monde" />}
      </Field>

      <Field
        name="workCountries"
        label="Pays sans visa"
        optional
        help="Là où tu peux travailler sans démarche."
      >
        {(ids) => (
          <PlaceChoices
            list="workCountries"
            places={places}
            onChange={setPlaces}
            name="workCountries"
            id={ids.id}
            describedBy={ids["aria-describedby"]}
          />
        )}
      </Field>

      <Field
        name="visaCountries"
        label="Pays avec visa"
        optional
        help="Là où tu partirais avec un visa."
      >
        {(ids) => (
          <PlaceChoices
            list="visaCountries"
            places={places}
            onChange={setPlaces}
            name="visaCountries"
            id={ids.id}
            describedBy={ids["aria-describedby"]}
          />
        )}
      </Field>

      <Field
        name="languages"
        label="Langues de travail"
        optional
        help="Une annonce écrite dans une autre langue descend."
      >
        {(ids) => (
          <LanguageChoices
            value={languages}
            onChange={setLanguages}
            name="languages"
            id={ids.id}
            describedBy={ids["aria-describedby"]}
          />
        )}
      </Field>

      <Field
        name="targets"
        label="Entreprises que tu vises"
        optional
        help="Leurs stages montent dans ton classement, les rêves plus que les cibles. Tu pourras tout changer dans Réglages."
      >
        {(ids) => (
          <TargetsPicker
            value={targets}
            onChange={setTargets}
            name="targets"
            inputId={ids.id}
            describedBy={ids["aria-describedby"]}
          />
        )}
      </Field>

      <div className="welcome-pair">
        <Field
          name="earliestStart"
          label="Début au plus tôt"
          optional
          help="Pour repérer les offres qui commencent trop tôt pour toi."
          error={errors.earliestStart}
        >
          {(ids) => <input {...ids} type="month" name="earliestStart" data-field="earliestStart" className="field-in" />}
        </Field>
        <Field
          name="maxFullTimeMonths"
          label="Durée maximale"
          optional
          help="À temps plein, en mois."
          error={errors.maxFullTimeMonths}
        >
          {(ids) => (
            <input
              {...ids}
              type="number"
              name="maxFullTimeMonths"
              data-field="maxFullTimeMonths"
              className="field-in"
              inputMode="numeric"
              min={1}
              max={24}
              placeholder="ex. 6"
            />
          )}
        </Field>
      </div>

      {/* L'e-mail du jour : proposé, jamais coché à la place de la personne. */}
      <Field
        name="alertEmail"
        label="E-mail du jour"
        optional
        help={`Les nouvelles offres notées ${DEFAULT_ALERT_THRESHOLD} ou plus, par e-mail, après le scan du jour. Ce choix et le seuil se changent dans Réglages.`}
      >
        {(ids) => (
          <Switch {...ids} name="alertEmail" data-field="alertEmail" label="Recevoir l'e-mail du jour" />
        )}
      </Field>

      {/* Gmail : proposé, jamais coché à la place de la personne ; l'autorisation suit l'enregistrement. */}
      {gmailOffered ? (
        <Field
          name="connectGmail"
          label="Tes candidatures dans Gmail"
          optional
          help="Kairo lit ta boîte en lecture seule, retrouve les candidatures que tu as déjà envoyées depuis le 1er juillet et suit les réponses. Il ne garde jamais le corps d'un e-mail ; tu déconnectes quand tu veux."
        >
          {(ids) => (
            <Switch {...ids} name="connectGmail" data-field="connectGmail" label="Retrouver mes candidatures dans Gmail" checked={gmail} onChange={(e) => setGmail(e.target.checked)} />
          )}
        </Field>
      ) : null}
      {gmail ? <GmailConsentSteps /> : null}

      {state.failure ? (
        <p className="login-msg error" role="alert">
          {state.failure}
        </p>
      ) : null}
      <div className="welcome-actions">
        <button className="btn btn-ghost" name="later" value="1" disabled={pending}>Plus tard</button>
        <button className="btn btn-primary welcome-go" disabled={pending}>
          {pending || state.goTo ? "Enregistrement…" : gmail ? "Continuer vers Google" : "Voir mes offres"}
        </button>
      </div>
    </form>
  );
}

/** Champ : libellé lié, aide, erreur annoncée — les identifiants sont passés au contrôle. */
function Field({
  name,
  label,
  help,
  error,
  optional = false,
  children,
}: {
  /** Les listes fermées (pays, langues) ne peuvent pas être refusées : pas d'erreur pour elles. */
  name: OnboardingField | "workCountries" | "visaCountries" | "worldwide" | "languages" | "alertEmail" | "targets" | "connectGmail";
  label: string;
  help: string;
  error?: string;
  optional?: boolean;
  children: (ids: { id: string; "aria-describedby": string; "aria-invalid"?: true }) => React.ReactNode;
}) {
  const id = useId();
  const describedBy = error ? `${id}-help ${id}-err` : `${id}-help`;
  return (
    <div className="welcome-field" data-name={name}>
      <label htmlFor={id}>
        {label}
        {optional ? <span className="welcome-opt"> · facultatif</span> : null}
      </label>
      {children({ id, "aria-describedby": describedBy, ...(error ? { "aria-invalid": true as const } : {}) })}
      <p className="welcome-help" id={`${id}-help`}>
        {help}
      </p>
      {error ? (
        <p className="welcome-err" id={`${id}-err`} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Saisie d'étiquettes : Entrée ou virgule ajoute, Retour arrière sur un champ vide retire
 * la dernière. Ce qui reste tapé au moment de quitter le champ ou d'envoyer est ajouté —
 * rien de saisi n'est perdu. Chaque étiquette part dans un champ caché du formulaire.
 */
function TagInput({
  name,
  placeholder,
  id,
  ...aria
}: {
  name: "keywords" | "locations";
  placeholder: string;
  id: string;
  "aria-describedby": string;
  "aria-invalid"?: true;
}) {
  const [tags, setTags] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const full = tags.length >= TAGS_MAX;

  function commit(text: string) {
    const next = cleanTags([...tags, ...text.split(",")]);
    if (next.length !== tags.length) setTags(next);
    setDraft("");
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" || e.key === ",") {
      // Entrée dans un champ vide : laisser le formulaire s'envoyer.
      if (e.key === "Enter" && draft.trim() === "") return;
      e.preventDefault();
      commit(draft);
    } else if (e.key === "Backspace" && draft === "" && tags.length > 0) {
      setTags(tags.slice(0, -1));
    }
  }

  return (
    <div className="welcome-tags">
      {tags.length > 0 ? (
        <ul className="taglist" aria-label="Déjà ajoutés">
          {tags.map((tag) => (
            <li className="tag" key={tag}>
              {tag}
              <button type="button" onClick={() => setTags(tags.filter((t) => t !== tag))} aria-label={`Retirer ${tag}`}>
                <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
              <input type="hidden" name={name} value={tag} />
            </li>
          ))}
        </ul>
      ) : null}
      {/* Tapé mais pas encore validé : envoyé quand même (l'action sépare les virgules). */}
      {draft.trim() !== "" ? <input type="hidden" name={name} value={draft} /> : null}
      <input
        {...aria}
        id={id}
        data-field={name}
        className="field-in"
        value={draft}
        disabled={full}
        placeholder={full ? `${TAGS_MAX} au plus` : placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={() => draft.trim() !== "" && commit(draft)}
        autoComplete="off"
        enterKeyHint="done"
      />
    </div>
  );
}
