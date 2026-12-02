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
import { read } from "@/lib/read";
import {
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
  RESEARCH_ANCHOR,
  WORK_COUNTRIES,
  WORK_COUNTRY_LABELS,
  namesFromText,
  namesToText,
  profileGaps,
  type ApplyProfileData,
  type ApplySensitive,
  type YesNo,
} from "@/lib/apply-profile";
import { DocumentControl } from "@/components/documents/documents";
import { GradeTables } from "./grade-tables";
import { ResearchList } from "./research-list";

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
    void read("apply-profile").then((s) => {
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

  // Arrivée depuis le copilote (« Ajouter une publication ») : la section se charge après la
  // page, le navigateur ne l'a pas trouvée — on y va une fois qu'elle est là.
  useEffect(() => {
    if (loaded && window.location.hash === `#${RESEARCH_ANCHOR}`) document.getElementById(RESEARCH_ANCHOR)?.scrollIntoView({ block: "start" });
  }, [loaded]);

  // Compte propriétaire : son profil candidat vit sur son Mac. Le copilote peut l'envoyer ici
  // (« Ajouter une publication ») : la section lui dit où écrire.
  if (loaded?.owner) {
    return (
      <section className="set-sect" id={RESEARCH_ANCHOR} aria-labelledby="ap-research-owner">
        <h2 id="ap-research-owner">Recherche et publications</h2>
        <p className="set-intro">Ton profil candidat vit sur ton Mac : ajoute tes travaux dans apply/profile.yaml, section research.</p>
      </section>
    );
  }
  // Pas encore lu : rien à montrer.
  if (!loaded || !profile || !sensitive) return null;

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

      <Row
        label="Études"
        help="En anglais de préférence : c'est la langue de la plupart des formulaires. Autres noms de ton domaine : ceux que tu acceptes à sa place, du préféré au moins préféré. Sans eux, Kairo te pose la question plutôt que de choisir un domaine voisin."
      >
        <div className="ap-grid">
          <Text label="École" placeholder="EPFL" {...text("education", "school")} />
          <Text label="Diplôme" placeholder="Bachelor of Science" {...text("education", "degree")} />
          <Text label="Domaine" placeholder="Computer Science" {...text("education", "field")} />
          <Names
            label="Autres noms de ton domaine"
            placeholder="Computer Science, Informatics"
            names={profile.education.field_aliases}
            onCommit={(field_aliases) => save({ ...profile, education: { ...profile.education, field_aliases } })}
          />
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

      <Row
        label="Notes"
        help="Ta moyenne telle que tu la donnes. Vers une mention britannique ou un pourcentage, Kairo ne la convertit qu'avec ta table : sans elle, la question t'est posée."
      >
        <div className="ap-grid">
          <Text label="Moyenne, avec son échelle" placeholder="5.2 / 6" {...text("education", "gpa")} />
        </div>
        <GradeTables tables={profile.education.gpa_tables} onChange={(gpa_tables) => save({ ...profile, education: { ...profile.education, gpa_tables } })} />
      </Row>

      <Row label="CV" help="Un PDF de 5 Mo au plus. Joint à chaque candidature.">
        {/* Le même document que dans Copilote › Documents : un dépôt fait là se lit ici. */}
        <DocumentControl kind="cv" onChange={(present) => edit({ ...profile, documents: { cv_general: present ? CV_NAME : "" } })} />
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

      <Row
        label="Compétences"
        help="Tes langages de programmation, séparés par des virgules. Quand un formulaire les demande en cases à cocher, Kairo coche tous ceux de sa liste, et aucun autre."
      >
        <div className="ap-grid">
          <Names
            wide
            label="Langages de programmation"
            placeholder="Python, Java, C++, SQL"
            names={profile.skills.programming_languages}
            onCommit={(programming_languages) => save({ ...profile, skills: { programming_languages } })}
          />
        </div>
      </Row>

      <Row
        label="Recherche et publications"
        help="Articles, prépublications, posters, rapports, mémoires. Quand un formulaire demande tes publications, un lien arXiv ou ton expérience de recherche, Kairo cite ces travaux tels quels, avec leur statut : un travail soumis reste « soumis »."
      >
        {/* Le profil le plus récent : « Annuler » un retrait arrive après d'autres saisies. */}
        <ResearchList items={profile.research} onChange={(research) => save({ ...(latest.current ?? profile), research })} />
      </Row>

      <Row label="Stage d'été" help="Les dates de ton année en cours. Kairo ne les suppose jamais : sans elles, il te les demande.">
        <div className="ap-grid">
          <Text label="Fin de ton semestre (dernier examen)" {...dayField("semester_end")} />
          <Text label="Reprise des cours" {...dayField("next_semester_start")} />
        </div>
      </Row>

      <Row
        label="Questions fréquentes"
        help="Ce que tu réponds de la même façon d'une candidature à l'autre. Postes préférés : des mots, du préféré au moins préféré. Quand une liste n'admet qu'un choix, Kairo prend le premier qu'elle sait dire ; quand elle en admet plusieurs, tout ce qui correspond."
      >
        <div className="ap-grid">
          <Text label="Comment tu connais en général tes offres" placeholder="LinkedIn" {...text("application", "heard_from")} />
          <Text
            label="Postes préférés, dans l'ordre"
            placeholder="quant, trading, software"
            value={profile.role_preference.join(", ")}
            onChange={(value) => edit({ ...profile, role_preference: value.split(",").map((word) => word.trimStart()) })}
            onCommit={() => save({ ...profile, role_preference: profile.role_preference.map((word) => word.trim()).filter(Boolean) })}
          />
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
        <Row label="Droit au travail" help="Par pays du poste. Un pays de l'Union sans ligne propre suit « Union européenne ». Un pays sans réponse ici suit tes « Pays sans visa » et « Pays avec visa » ; si les deux se contredisent, la question t'est posée.">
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

/** Une liste de noms saisie d'un trait (« Python, C++ ») : libre pendant la frappe, rangée à la sortie du champ. */
function Names({
  label,
  names,
  placeholder,
  wide = false,
  onCommit,
}: {
  label: string;
  names: readonly string[];
  placeholder?: string;
  /** Une liste longue prend toute la largeur de la grille. */
  wide?: boolean;
  onCommit: (names: string[]) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(namesToText(names));
  return (
    <div className={wide ? "ap-cell ap-cell-wide" : "ap-cell"}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        className="field-in"
        value={draft}
        spellCheck={false}
        autoCapitalize="off"
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          const next = namesFromText(draft);
          setDraft(namesToText(next));
          if (namesToText(next) !== namesToText(names)) onCommit(next);
        }}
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
