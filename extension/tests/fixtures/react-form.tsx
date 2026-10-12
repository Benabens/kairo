/**
 * Fixture : un formulaire React CONTRÔLÉ construit comme celui de Greenhouse (structure
 * relevée sur Pinterest le 05/10 : `.select__control`, `input.select__input[role=combobox]`,
 * `.phone-input`, `.file-upload`), avec la vraie bibliothèque react-select. L'état que React
 * connaît est exposé dans `window.__state` : c'est LUI que les tests relisent — un champ
 * dont le DOM a changé sans que React le sache partirait vide.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import Select from "react-select";
import AsyncSelect from "react-select/async";

type Option = { value: string; label: string };
const opts = (labels: string[]): Option[] => labels.map((l) => ({ value: l, label: l }));

const STATES = opts(["Alaska", "Arkansas", "California", "Kansas", "N/A - I do not reside in the above states"]);
const TEAMS = opts(["Mobile", "Security", "Backend", "Full Stack", "Web"]);
const YES_NO = opts(["Yes", "No"]);
const SCHOOLS = opts(["Ecole Polytechnique", "Ecole Polytechnique Fédérale de Lausanne", "ETH Zurich"]);
const COUNTRIES = opts(["United States +1", "Canada +1", "France +33", "Guernsey +44", "Switzerland +41", "United Kingdom +44"]);
const CITIES = [
  "Lausanne, Vaud, Switzerland", "Le Mont-sur-Lausanne, Vaud, Switzerland", "Lausanne 25, Vaud, Switzerland",
  "Springfield, Illinois, United States", "Springfield, Missouri, United States", "Paris, Île-de-France, France", "Paris, Texas, United States",
];

function Field({ id, label, required, children }: { id: string; label: string; required?: boolean; children: ReactNode }) {
  return (
    <div className="field-wrapper"><div className="select"><div className="select__container">
      <label id={`${id}-label`} htmlFor={id} className="label select__label">{label}{required ? <span aria-hidden="true">*</span> : null}</label>
      {children}
    </div></div></div>
  );
}

// `?refuse=1` : le site refuse l'envoi (erreur de validation affichée, formulaire toujours là).
const REFUSES = new URLSearchParams(location.search).has("refuse");

function App() {
  const [state, setState] = useState<Record<string, unknown>>({});
  const set = (key: string) => (value: unknown) => setState((s) => ({ ...s, [key]: value }));
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  useEffect(() => { (window as unknown as { __state: unknown }).__state = state; }, [state]);
  const single = (key: string) => ({
    inputId: key, instanceId: key, classNamePrefix: "select", className: "select-shell",
    value: (state[key] as Option | undefined) ?? null, onChange: set(key), placeholder: "Select...",
  });
  // Confirmation sans identifiant ni adresse commode : le formulaire disparaît, un merci le remplace.
  if (state.submitted) return <div className="flow"><h1>Thank you for applying.</h1><p>Your application has been received.</p></div>;
  return (
    <form id="application-form" className="application--form" onSubmit={(e) => { e.preventDefault(); set(REFUSES ? "refused" : "submitted")(true); }}>
      {state.refused ? <p className="field-error">Please complete the required fields.</p> : null}
      <div className="field-wrapper"><div className="text-input-wrapper"><div className="input-wrapper">
        <label id="first_name-label" htmlFor="first_name" className="label">First Name<span aria-hidden="true">*</span></label>
        <input id="first_name" className="input input__single-line" aria-required="true" type="text" value={(state.first_name as string) ?? ""} onChange={(e) => set("first_name")(e.target.value)} />
      </div></div></div>
      <div className="field-wrapper"><div className="input-wrapper">
        <label id="question_1-label" htmlFor="question_1" className="label">Why Pinterest?</label>
        <textarea id="question_1" className="input input__multi-line" value={(state.question_1 as string) ?? ""} onChange={(e) => set("question_1")(e.target.value)} />
      </div></div>
      <fieldset className="phone-input"><legend className="visually-hidden">Phone</legend>
        <div className="phone-input__country"><Field id="country" label="Country" required><Select {...single("country")} options={COUNTRIES} aria-labelledby="country-label"
          formatOptionLabel={(o, { context }) => (context === "value" ? o.label.replace(/^.*(\+\d+)$/, "$1") : o.label)} /></Field></div>
        <div className="phone-input__phone"><div className="input-wrapper">
          <label id="phone-label" htmlFor="phone" className="label">Phone<span aria-hidden="true">*</span></label>
          <input id="phone" className="input input__single-line" aria-required="true" type="tel" value={(state.phone as string) ?? ""} onChange={(e) => set("phone")(e.target.value)} />
        </div></div>
      </fieldset>
      <Field id="candidate-location" label="Location (City)" required>
        <AsyncSelect {...single("candidate-location")} cacheOptions={false} defaultOptions={false}
          loadOptions={(input: string) => new Promise<Option[]>((resolve) =>
            setTimeout(() => resolve(input.trim().length < 2 ? [] : opts(CITIES.filter((c) => c.toLowerCase().includes(input.toLowerCase())))), 350))} />
      </Field>
      <Field id="question_state" label="Which U.S. state do you live in?" required><Select {...single("question_state")} options={STATES} /></Field>
      <Field id="question_auth" label="Are you legally authorized to work in the United States?" required><Select {...single("question_auth")} options={YES_NO} /></Field>
      {(state.question_auth as Option | undefined)?.label === "No" ? (
        <div className="field-wrapper"><div className="input-wrapper">
          <label id="question_details-label" htmlFor="question_details" className="label">Please describe the sponsorship you need<span aria-hidden="true">*</span></label>
          <textarea id="question_details" className="input input__multi-line" aria-required="true" value={(state.question_details as string) ?? ""} onChange={(e) => set("question_details")(e.target.value)} />
        </div></div>
      ) : null}
      <Field id="school--0" label="School"><Select {...single("school--0")} options={SCHOOLS} /></Field>
      <Field id="question_teams" label="Which teams interest you?">
        <Select inputId="question_teams" instanceId="question_teams" classNamePrefix="select" className="select-shell" isMulti options={TEAMS}
          value={(state.question_teams as Option[] | undefined) ?? []} onChange={set("question_teams")} />
      </Field>
      <div className="field-wrapper"><div className="file-upload" role="group" aria-labelledby="upload-label-resume" aria-required="true">
        <div id="upload-label-resume" className="label upload-label">Resume/CV<span aria-hidden="true">*</span></div>
        {fileName ? <div className="file-upload__filename">{fileName}</div> : <button type="button" className="btn" onClick={() => fileRef.current?.click()}>Attach</button>}
        <input ref={fileRef} id="resume" type="file" className="visually-hidden" accept=".pdf,.doc,.docx,.txt,.rtf"
          onChange={(e) => { const f = e.target.files?.[0]; setFileName(f?.name ?? ""); set("resume")(f ? { name: f.name, size: f.size } : null); }} />
      </div></div>
      <div className="field-wrapper"><div className="checkbox__wrapper">
        <input type="checkbox" id="gdpr_demographic_data_consent_given" checked={Boolean(state.consent)} onChange={(e) => set("consent")(e.target.checked)} aria-required="true" />
        <label htmlFor="gdpr_demographic_data_consent_given">I consent to the processing of my data<span aria-hidden="true">*</span></label>
      </div></div>
      <button type="submit" className="btn btn--pill">Submit application</button>
    </form>
  );
}

// Journal des événements reçus par le bouton final et le formulaire (règle n° 1).
const w = window as unknown as { __final: { type: string; trusted: boolean }[] };
w.__final = [];
for (const type of ["click", "submit", "mousedown", "mouseup", "focus", "focusin", "mouseover", "pointerdown", "keydown"]) {
  document.addEventListener(type, (e) => {
    const t = e.target as Element | null;
    if (!t) return;
    const onFinal = t.closest?.("button[type=submit]") !== null;
    const enterOnForm = type === "keydown" && (e as KeyboardEvent).key === "Enter";
    if (onFinal || type === "submit" || enterOnForm) w.__final.push({ type, trusted: e.isTrusted });
  }, true);
}

// Deux façons dont une vraie page change sous le copilote après le chargement :
// `?ssr=<ms>`     — le serveur a rendu le formulaire (nœuds INERTES), React le remplace <ms> plus
//                   tard par des nœuds neufs : hydratation qui repart de zéro (constaté chez Doctolib) ;
// `?remount=<ms>` — le formulaire marche tout de suite, puis la page le remonte : tout ce qui y
//                   était écrit est perdu.
const params = new URLSearchParams(location.search);
const ssr = Number(params.get("ssr")), remount = Number(params.get("remount"));
const container = document.getElementById("root")!;
let root: Root | null = null;
const mount = (): void => {
  root?.unmount();
  root = createRoot(container);
  root.render(<App />);
};
if (ssr > 0) {
  container.innerHTML = renderToString(<App />);
  setTimeout(mount, ssr);
} else mount();
if (remount > 0) setTimeout(mount, remount);
// Le même remontage, déclenché par le test au moment qu'il choisit (sans dépendre de l'horloge).
(window as unknown as { __remount: () => void }).__remount = mount;
