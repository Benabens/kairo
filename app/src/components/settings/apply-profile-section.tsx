"use client";

/**
 * Réglages → « Profil candidat » : ce que Kairo saisit dans les formulaires de candidature
 * d'un compte dont Candidater tourne dans le cloud (migration 050). Le propriétaire n'a pas
 * cette section : son profil vit sur son Mac (apply/profile.yaml).
 *
 * Enregistrement à la sortie d'un champ (texte) ou au choix (liste), comme le reste de
 * Réglages. Deux parties, deux destins : l'identité et les études partent en clair ; le droit
 * au travail et les questions facultatives sont chiffrés par le serveur avant d'être écrits
 * (lib/apply-cloud-actions.ts). Le CV va droit du navigateur au stockage privé du compte.
 * Rien ici n'envoie quoi que ce soit à une entreprise.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  loadApplyProfile,
  registerCv,
  saveApplyProfile,
  saveApplySensitive,
  type ApplyProfileState,
} from "@/lib/apply-cloud-actions";
import {
  CV_NAME,
  EEO_DECLINE,
  EEO_KEYS,
  EEO_LABELS,
  EEO_OPTIONS,
  MONTHS_FR,
  WORK_COUNTRIES,
  WORK_COUNTRY_LABELS,
  cvProblem,
  profileGaps,
  type ApplyProfileData,
  type ApplySensitive,
  type YesNo,
} from "@/lib/apply-profile";
import { getSupabase, supabaseConfigured } from "@/lib/supabase";

/** Pays de résidence proposés (ISO-2) : ceux que l'exécuteur sait lire dans une liste de formulaire. */
const COUNTRIES: [string, string][] = [
  ["CH", "Suisse"], ["FR", "France"], ["DE", "Allemagne"], ["GB", "Royaume-Uni"], ["US", "États-Unis"],
  ["AT", "Autriche"], ["AU", "Australie"], ["BE", "Belgique"], ["BR", "Brésil"], ["CA", "Canada"],
  ["CN", "Chine"], ["DK", "Danemark"], ["ES", "Espagne"], ["FI", "Finlande"], ["IE", "Irlande"],
  ["IL", "Israël"], ["IN", "Inde"], ["IT", "Italie"], ["JP", "Japon"], ["LU", "Luxembourg"],
  ["MX", "Mexique"], ["NL", "Pays-Bas"], ["NO", "Norvège"], ["PL", "Pologne"], ["PT", "Portugal"],
  ["SE", "Suède"], ["SG", "Singapour"],
];

const NBSP = "\u00a0";
const YES_NO: [YesNo, string][] = [["", "Non renseigné"], ["yes", "Oui"], ["no", "Non"]];
/** Un mois d'études : rien n'est supposé — « Non renseigné » veut dire que la question te sera posée. */
const MONTHS: [string, string][] = [["", "Non renseigné"], ...MONTHS_FR.map((name, i): [string, string] => [String(i + 1), name[0].toUpperCase() + name.slice(1)])];

export function ApplyProfileSection() {
  const [loaded, setLoaded] = useState<ApplyProfileState | null>(null);
  const [profile, setProfile] = useState<ApplyProfileData | null>(null);
  const [sensitive, setSensitive] = useState<ApplySensitive | null>(null);
  const latest = useRef<ApplyProfileData | null>(null);

  useEffect(() => {
    let alive = true;
    void loadApplyProfile().then((s) => {
      if (!alive) return;
      setLoaded(s);
      setProfile(s.profile);
      setSensitive(s.sensitive);
      latest.current = s.profile;
    });
    return () => {
      alive = false;
    };
  }, []);

  // Pas encore lu, ou compte propriétaire : rien à montrer (son profil candidat vit sur son Mac).
  if (!loaded || loaded.owner || !profile || !sensitive) return null;

  function edit(next: ApplyProfileData) {
    setProfile(next);
    latest.current = next;
  }
  /** Écrit le profil tel qu'il est maintenant (sortie de champ) ou tel qu'on vient de le choisir (liste). */
  function save(next: ApplyProfileData | null = latest.current) {
    if (!next) return;
    edit(next);
    void saveApplyProfile(next).then((r) => {
      if (!r.ok) toast.error(`Profil candidat non enregistré : ${r.error}`);
    });
  }
  function saveSensitive(next: ApplySensitive) {
    setSensitive(next);
    void saveApplySensitive(next).then((r) => {
      if (!r.ok) toast.error(r.error);
    });
  }

  const text = <S extends "identity" | "links" | "education" | "employment" | "application">(section: S, key: keyof ApplyProfileData[S] & string) => ({
    value: String((profile[section] as Record<string, unknown>)[key] ?? ""),
    onChange: (value: string) => edit({ ...profile, [section]: { ...profile[section], [key]: value } }),
    onCommit: () => save(),
  });
  const yearField = (key: "start_year" | "graduation_year" | "high_school_year") => ({
    year: profile.education[key],
    onCommit: (year: number | null) => save({ ...profile, education: { ...profile.education, [key]: year } }),
  });
  const monthField = (key: "start_month" | "graduation_month") => ({
    value: profile.education[key] === null ? "" : String(profile.education[key]),
    options: MONTHS,
    onChange: (month: string) => save({ ...profile, education: { ...profile.education, [key]: month === "" ? null : Number(month) } }),
  });
  const dayField = (key: "semester_end" | "next_semester_start") => ({
    type: "date",
    value: profile.availability[key],
    onChange: (day: string) => edit({ ...profile, availability: { ...profile.availability, [key]: day } }),
    onCommit: () => save(),
  });

  const gaps = profileGaps(profile);
  const locked = loaded.sensitiveState !== "ok";
  const wa = sensitive.work_authorization;

  return (
    <section className="set-sect" aria-labelledby="ap-title">
      <h2 id="ap-title">Profil candidat</h2>
      <p className="set-intro">
        Ce que Kairo saisit pour toi dans les formulaires de candidature. Rien ne part vers une entreprise
        sans que tu aies relu et validé le dossier.
      </p>
      <p className="ap-state" data-ready={gaps.length === 0} role="status">
        {gaps.length === 0 ? "Profil prêt : Kairo peut préparer tes dossiers." : `Pour préparer un dossier, il manque : ${gaps.join(", ")}.`}
      </p>

      <Row label="Identité" help="Telle qu'elle doit apparaître dans tes candidatures.">
        <div className="ap-grid">
          <Text label="Prénom" autoComplete="given-name" {...text("identity", "first_name")} />
          <Text label="Nom" autoComplete="family-name" {...text("identity", "last_name")} />
          <Text label="E-mail" type="email" autoComplete="email" {...text("identity", "email")} />
          <Text label="E-mail universitaire" type="email" {...text("identity", "university_email")} />
          <Text label="Téléphone" type="tel" autoComplete="tel" placeholder="+41 79 000 00 00" {...text("identity", "phone")} />
          <Text label="Ville" autoComplete="address-level2" {...text("identity", "city")} />
          <Choice
            label="Pays de résidence"
            value={profile.identity.country}
            options={[["", "Non renseigné"], ...COUNTRIES]}
            onChange={(country) => save({ ...profile, identity: { ...profile.identity, country } })}
          />
        </div>
      </Row>

      <Row label="Études" help="En anglais de préférence : c'est la langue de la plupart des formulaires.">
        <div className="ap-grid">
          <Text label="École" placeholder="EPFL" {...text("education", "school")} />
          <Text label="Diplôme" placeholder="Bachelor of Science" {...text("education", "degree")} />
          <Text label="Domaine" placeholder="Computer Science" {...text("education", "field")} />
          <Choice label="Mois de début" {...monthField("start_month")} />
          <Year label="Année de début" {...yearField("start_year")} />
          <Choice label="Mois prévu du diplôme" {...monthField("graduation_month")} />
          <Year label="Année prévue du diplôme" {...yearField("graduation_year")} />
        </div>
      </Row>

      <Row label="Lycée" help="Certains formulaires le demandent, surtout américains.">
        <div className="ap-grid">
          <Text label="Nom du lycée" placeholder="Lycée Kléber, Strasbourg" {...text("education", "high_school")} />
          <Text label="Pays du lycée" placeholder="France" {...text("education", "high_school_country")} />
          <Year label="Année du bac" {...yearField("high_school_year")} />
        </div>
      </Row>

      <Row label="CV" help="Un PDF de 5 Mo au plus. Joint à chaque candidature.">
        <CvField
          userId={loaded.userId}
          present={profile.documents.cv_general === CV_NAME}
          onChange={(present) => edit({ ...profile, documents: { cv_general: present ? CV_NAME : "" } })}
        />
      </Row>

      <Row label="Liens et situation" help="Facultatif. Laisse vide ce qui ne s'applique pas.">
        <div className="ap-grid">
          <Text label="LinkedIn" type="url" {...text("links", "linkedin")} />
          <Text label="GitHub" type="url" {...text("links", "github")} />
          <Text label="Site personnel" type="url" {...text("links", "website")} />
          <Text label="Employeur ou poste actuel" {...text("employment", "current")} />
          <Text
            label="Langues parlées"
            placeholder="French, English"
            value={profile.spoken_languages.join(", ")}
            onChange={(value) => edit({ ...profile, spoken_languages: value.split(",").map((l) => l.trimStart()) })}
            onCommit={() => save({ ...profile, spoken_languages: profile.spoken_languages.map((l) => l.trim()).filter(Boolean) })}
          />
          <Text
            label="Disponible à partir de"
            type="month"
            value={profile.availability.earliest_start}
            onChange={(earliest_start) => edit({ ...profile, availability: { ...profile.availability, earliest_start } })}
            onCommit={() => save()}
          />
          <Choice
            label="Prêt·e à déménager"
            value={profile.availability.relocation}
            options={YES_NO}
            onChange={(relocation) => save({ ...profile, availability: { ...profile.availability, relocation } })}
          />
          <Choice
            label="Présence au bureau possible"
            value={profile.availability.onsite}
            options={YES_NO}
            onChange={(onsite) => save({ ...profile, availability: { ...profile.availability, onsite } })}
          />
        </div>
      </Row>

      <Row label="Stage d'été" help="Les dates de ton année en cours. Kairo ne les suppose jamais : sans elles, il te les demande.">
        <div className="ap-grid">
          <Text label="Fin de ton semestre (dernier examen)" {...dayField("semester_end")} />
          <Text label="Reprise des cours" {...dayField("next_semester_start")} />
        </div>
      </Row>

      <Row label="Questions fréquentes" help="Ce que tu réponds de la même façon d'une candidature à l'autre.">
        <div className="ap-grid">
          <Text label="Comment tu connais en général tes offres" placeholder="LinkedIn" {...text("application", "heard_from")} />
          <Choice
            label="Un proche travaille chez l'employeur"
            value={profile.application.relative_at_employer}
            options={[["", "Me demander à chaque entreprise"], ["yes", "Oui"], ["no", "Non"]] as [YesNo, string][]}
            onChange={(relative_at_employer) => save({ ...profile, application: { ...profile.application, relative_at_employer } })}
          />
        </div>
      </Row>

      <h3 className="ap-sub" id="ap-sensitive">Droit au travail et questions de diversité</h3>
      <p className="set-intro">
        Ces réponses sont chiffrées avant d&apos;être enregistrées, et ne sont jamais montrées à une IA. Elles
        pré-remplissent les questions correspondantes de tes dossiers, où tu peux encore les corriger une à
        une. Ce que tu laisses «{NBSP}Non renseigné{NBSP}» te sera demandé dans le formulaire : Kairo ne
        suppose jamais une réponse.
      </p>
      {locked ? (
        <p className="ap-state" role="status">
          {loaded.sensitiveState === "unreadable"
            ? "Tes réponses enregistrées ne peuvent plus être relues. Ressaisis-les : elles remplaceront les anciennes."
            : "Cette partie est momentanément indisponible. Le reste de ton profil est enregistré normalement."}
        </p>
      ) : null}
      <fieldset className="ap-fieldset" disabled={loaded.sensitiveState === "unavailable"} aria-labelledby="ap-sensitive">
        <Row label="Droit au travail" help="Par pays du poste. Un pays de l'Union sans ligne propre suit « Union européenne ».">
          <div className="ap-table" role="group" aria-label="Droit au travail par pays">
            {WORK_COUNTRIES.map((c) => (
              <div className="ap-line" key={c}>
                <span className="ap-line-name">{WORK_COUNTRY_LABELS[c]}</span>
                <Choice
                  label="Autorisé·e à y travailler"
                  hint={WORK_COUNTRY_LABELS[c]}
                  value={wa[c].authorized}
                  options={YES_NO}
                  onChange={(authorized) => saveSensitive({ ...sensitive, work_authorization: { ...wa, [c]: { ...wa[c], authorized } } })}
                />
                <Choice
                  label="Parrainage de visa requis"
                  hint={WORK_COUNTRY_LABELS[c]}
                  value={wa[c].sponsorship_required}
                  options={YES_NO}
                  onChange={(sponsorship_required) =>
                    saveSensitive({ ...sensitive, work_authorization: { ...wa, [c]: { ...wa[c], sponsorship_required } } })
                  }
                />
              </div>
            ))}
          </div>
          <div className="ap-grid ap-grid-gap">
            <Choice
              label="Visa nécessaire pour venir en entretien"
              value={wa.visitor_visa_required}
              options={YES_NO}
              onChange={(visitor_visa_required) => saveSensitive({ ...sensitive, work_authorization: { ...wa, visitor_visa_required } })}
            />
            <Text
              label="Type de parrainage demandé (si nécessaire)"
              placeholder="Skilled Worker visa"
              value={wa.sponsorship_support}
              onChange={(sponsorship_support) => setSensitive({ ...sensitive, work_authorization: { ...wa, sponsorship_support } })}
              onCommit={() => saveSensitive(sensitive)}
            />
          </div>
        </Row>

        <Row
          label="Questions de diversité"
          help="Genre, origine, handicap, statut d'ancien combattant : certaines entreprises, surtout américaines, les posent. Choisis tes réponses une fois ; « Ne pas répondre » en est une."
        >
          <div className="ap-grid" id="ap-diversity">
            {EEO_KEYS.map((k) => (
              <Choice
                key={k}
                label={EEO_LABELS[k]}
                value={sensitive.eeo[k]}
                options={[["", "Non renseigné"], ...EEO_OPTIONS[k].map((o): [string, string] => [o, o === EEO_DECLINE[k] ? "Ne pas répondre" : o])]}
                onChange={(value) => saveSensitive({ ...sensitive, eeo: { ...sensitive.eeo, [k]: value } })}
              />
            ))}
          </div>
        </Row>
      </fieldset>
    </section>
  );
}

function Row({ label, help, children }: { label: string; help: string; children: ReactNode }) {
  return (
    <div className="set-field">
      <div className="lab">
        <b>{label}</b>
        <span>{help}</span>
      </div>
      <div>{children}</div>
    </div>
  );
}

function Text({
  label,
  value,
  onChange,
  onCommit,
  type = "text",
  ...rest
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onCommit: () => void;
  type?: string;
  placeholder?: string;
  autoComplete?: string;
}) {
  const id = useId();
  return (
    <div className="ap-cell">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        className="field-in"
        type={type}
        value={value}
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onCommit}
        {...rest}
      />
    </div>
  );
}

/** Une année : la saisie reste libre pendant la frappe, seule une année plausible est enregistrée. */
function Year({ label, year, onCommit }: { label: string; year: number | null; onCommit: (year: number | null) => void }) {
  const id = useId();
  const [draft, setDraft] = useState(year === null ? "" : String(year));
  return (
    <div className="ap-cell">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        className="field-in"
        inputMode="numeric"
        maxLength={4}
        placeholder="AAAA"
        value={draft}
        onChange={(e) => setDraft(e.target.value.replace(/\D/g, ""))}
        onBlur={() => {
          const n = Number(draft);
          const next = draft.length === 4 && n >= 1950 && n <= 2100 ? n : null;
          if (next === null) setDraft("");
          if (next !== year) onCommit(next);
        }}
      />
    </div>
  );
}

function Choice<T extends string>({
  label,
  hint,
  value,
  options,
  onChange,
}: {
  label: string;
  /** Précision lue avec le libellé quand plusieurs listes portent le même (une par pays). */
  hint?: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <div className="ap-cell">
      <label htmlFor={id}>
        {label}
        {hint ? <span className="sr-only"> ({hint})</span> : null}
      </label>
      <select id={id} className="field-in ap-select" value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
}

function CvField({ userId, present, onChange }: { userId: string | null; present: boolean; onChange: (present: boolean) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();

  async function upload(file: File) {
    setError(null);
    const problem = cvProblem(file, new Uint8Array(await file.slice(0, 5).arrayBuffer()));
    if (problem) return setError(problem);
    setBusy(true);
    try {
      // Du navigateur au stockage privé du compte, sous sa session : le serveur de l'app ne voit pas le fichier.
      if (supabaseConfigured && userId) {
        const { error: failed } = await getSupabase()
          .storage.from("apply-documents")
          .upload(`${userId}/${CV_NAME}`, file, { upsert: true, contentType: "application/pdf" });
        if (failed) throw new Error(failed.message);
      }
      const done = await registerCv(true);
      if (!done.ok) throw new Error(done.error);
      onChange(true);
      toast.success("CV déposé");
    } catch {
      setError("Le CV n'a pas pu être déposé. Réessaie.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  async function remove() {
    setBusy(true);
    const done = await registerCv(false);
    setBusy(false);
    if (!done.ok) return setError("Le CV n'a pas pu être retiré. Réessaie.");
    onChange(false);
  }

  return (
    <div className="ap-cv">
      <p className="set-static">
        <span className={present ? "" : "dim"}>{present ? "CV déposé (PDF)" : "Aucun CV déposé"}</span>
        <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => input.current?.click()} aria-describedby={error ? errorId : undefined}>
          {busy ? "Dépôt…" : present ? "Remplacer" : "Déposer un PDF"}
        </button>
        {present ? (
          <button type="button" className="btn btn-subtle btn-sm" disabled={busy} onClick={() => void remove()}>
            Retirer
          </button>
        ) : null}
      </p>
      <input
        ref={input}
        type="file"
        accept="application/pdf,.pdf"
        className="sr-only"
        tabIndex={-1}
        aria-label="Fichier du CV (PDF)"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void upload(file);
        }}
      />
      {error ? (
        <p className="ap-error" id={errorId} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
