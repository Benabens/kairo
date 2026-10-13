"use client";

import { useActionState, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { ChoiceTags } from "@/components/ui/choice-tags";
import {
  COUNTRIES_MAX,
  LANGUAGE_GROUPS,
  LANGUAGES_MAX,
  PLACE_GROUPS,
  languageLabel,
  placeLabel,
  withPlace,
  type Places,
} from "@/lib/feasibility";
import { cleanTags, HEADLINE_MAX, STUDY_LEVEL_LABELS, TAGS_MAX, type OnboardingField } from "@/lib/onboarding";
import { STUDY_LEVELS } from "@/lib/types";
import { completeOnboarding, type WelcomeState } from "./actions";

const INITIAL: WelcomeState = {};
/** Ordre de lecture du formulaire : le premier champ en erreur reçoit le focus. */
const ORDER: OnboardingField[] = ["headline", "keywords", "locations", "studyLevel", "earliestStart", "maxFullTimeMonths"];

export function WelcomeForm() {
  const [state, action, pending] = useActionState(completeOnboarding, INITIAL);
  const form = useRef<HTMLFormElement>(null);
  // Listes fermées, tenues ici : un pays ajouté d'un côté quitte l'autre (`withPlace`).
  const [places, setPlaces] = useState<Places>({ workCountries: [], visaCountries: [] });
  const [languages, setLanguages] = useState<string[]>([]);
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

  return (
    <form ref={form} action={action} className="welcome-form" noValidate onInput={edit} onChange={edit}>
      <Field
        name="headline"
        label="Ce que tu cherches"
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
            required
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
        name="workCountries"
        label="Pays sans visa"
        optional
        help="Là où tu peux travailler sans démarche. Ailleurs, la note baisse ; aucune offre n'est écartée."
      >
        {(ids) => (
          <ChoiceTags
            id={ids.id}
            describedBy={ids["aria-describedby"]}
            name="workCountries"
            value={places.workCountries}
            groups={PLACE_GROUPS}
            labelOf={placeLabel}
            max={COUNTRIES_MAX}
            placeholder="Ajouter un pays…"
            ariaLabel="Ajouter un pays sans visa"
            onAdd={(code) => setPlaces(withPlace(places, "workCountries", code))}
            onRemove={(code) => setPlaces({ ...places, workCountries: places.workCountries.filter((c) => c !== code) })}
          />
        )}
      </Field>

      <Field
        name="visaCountries"
        label="Pays avec visa"
        optional
        help="Là où tu partirais si l'employeur sponsorise ton visa : la note y baisse moins qu'ailleurs. Ne compte que si les pays sans visa sont remplis."
      >
        {(ids) => (
          <ChoiceTags
            id={ids.id}
            describedBy={ids["aria-describedby"]}
            name="visaCountries"
            value={places.visaCountries}
            groups={PLACE_GROUPS}
            labelOf={placeLabel}
            max={COUNTRIES_MAX}
            placeholder="Ajouter un pays…"
            ariaLabel="Ajouter un pays avec visa"
            onAdd={(code) => setPlaces(withPlace(places, "visaCountries", code))}
            onRemove={(code) => setPlaces({ ...places, visaCountries: places.visaCountries.filter((c) => c !== code) })}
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
          <ChoiceTags
            id={ids.id}
            describedBy={ids["aria-describedby"]}
            name="languages"
            value={languages}
            groups={LANGUAGE_GROUPS}
            labelOf={languageLabel}
            max={LANGUAGES_MAX}
            placeholder="Ajouter une langue…"
            ariaLabel="Ajouter une langue de travail"
            onAdd={(code) => setLanguages([...languages, code])}
            onRemove={(code) => setLanguages(languages.filter((c) => c !== code))}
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

      {state.failure ? (
        <p className="login-msg error" role="alert">
          {state.failure}
        </p>
      ) : null}
      <button className="btn btn-primary btn-block welcome-go" disabled={pending}>
        {pending ? "Enregistrement…" : "Voir mes offres"}
      </button>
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
  name: OnboardingField | "workCountries" | "visaCountries" | "languages";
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
