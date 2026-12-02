"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { LanguageChoices, PlaceChoices } from "@/components/ui/feasibility-fields";
import { ChoiceTags } from "@/components/ui/choice-tags";
import { COUNTRIES, placeLabel } from "@/lib/feasibility";
import {
  CITIZENSHIPS_MAX,
  INSTITUTIONS,
  SCHOOL_MAX,
  STUDY_YEARS,
  cleanCitizenships,
  cleanCountry,
  cleanSchool,
  cleanStudyYear,
  recognizeSchool,
  yearLabel,
} from "@/lib/research";
import { TargetsPicker } from "@/components/ui/targets-picker";
import { TARGETS_UNAVAILABLE } from "@/lib/targets";
import { formatDateShort, formatRelative } from "@/lib/format";
import { rankStatus } from "@/lib/llm-jobs";
import { useAppState, useAppStore } from "@/lib/store";
import { ApplyProfileSection } from "./apply-profile-section";
import { ApplyStatsSection } from "./apply-stats-section";
import { InviteSection } from "./invite-section";
import { HealthSection } from "./health-section";
import { LaunchStatsSection } from "./launch-stats-section";
import { ConnectedAppsSection } from "./connected-apps-section";
import { Documents } from "@/components/documents/documents";
import { CoverageSection } from "./coverage-section";
import { LlmJobsSection } from "./llm-jobs-section";
import { MailSection } from "./mail-section";
import { SourcesSection } from "./sources-section";
import { SubscriptionSection } from "./subscription-section";
import { DeleteAccountSection } from "./delete-account-section";
import { SettingsPreloadProvider, type SettingsPreload } from "./preload";
import { STUDY_LEVEL_LABELS } from "@/lib/onboarding";
import { isStudyLevel, STUDY_LEVELS, type Profile, type Studies } from "@/lib/types";
import { Switch } from "@/components/ui/switch";
import { setTheme, useTheme } from "@/lib/theme-client";

/* ------------------------------------------------------------------ */
/* Effet d'un champ sur le catalogue (brief 17/09, « ne rien louper »)  */
/*                                                                     */
/* Vérifié dans scraper/scoring/rules.py et llm.py :                   */
/* - `exclude_keywords` est la SEULE liste éditable ici qui écarte une  */
/*   offre avant le LLM (score 0, rangée sous « Écartées ») ;           */
/* - `exclude_locations` (profile.yaml, vide) est la seule exclusion    */
/*   géographique — `locations` n'écarte rien ;                        */
/* - headline / keywords / locations ne font que peser sur la note ;    */
/* - pays, langues, niveau d'études (scoring/feasibility.py) corrigent  */
/*   la note sans rien écarter : même badge « Note seulement » ;        */
/* - le seuil ne touche ni la note ni le catalogue (email seulement).   */
/* ------------------------------------------------------------------ */
type Effect = "excludes" | "score" | "alerts" | "fit" | "programmes";

const EFFECT_LABEL: Record<Effect, string> = {
  excludes: "Exclut des offres",
  score: "Note seulement",
  alerts: "Alertes seulement",
  fit: "Éligibilité seulement",
  programmes: "Recherche",
};

const EFFECT_TITLE: Record<Effect, string> = {
  excludes: "Ce réglage écarte des offres avant la note : elles passent à 0 et restent visibles sous « Écartées » et dans ⌘K.",
  score: "Ce réglage n'écarte aucune offre : il ne fait que peser sur la note.",
  alerts: "Ce réglage ne touche ni les offres ni leur note : il ne pilote que l'e-mail du jour.",
  fit: "Ce réglage ne touche ni les offres ni leur note : il sert à signaler celles que tu ne peux pas faire.",
  programmes:
    "Ce réglage ne sert qu'aux programmes de recherche : il dit où tu es éligible. Un programme où tu ne l'es pas descend, il n'est jamais écarté.",
};

/** Nombre de tags affichés avant le bouton « Afficher les N autres ». */
const TAG_FOLD = 24;

/**
 * Réglages, rangés en onglets (retour de Ben du 02/11 : « il y a 1 milliard d'infos, je comprends
 * pas ») : chaque onglet est un sujet, un seul à l'écran. Tous les panneaux restent montés (`hidden`
 * sur les autres) : les lectures et les ancres de toujours marchent — `#candidat`, `#documents`,
 * `#ap-title`, `#recherche` (extension, aide), `#sub-title` / `#abonnement` (pastille de quota),
 * `#etudes` (Labos), `#sources` — l'ancre ouvre l'onglet qui la contient puis y mène.
 * L'onglet « Copilote » est devenu « Profil candidat » au retrait du copilote (02/12) : `#copilote` y mène encore.
 */
type TabKey = "profil" | "candidat" | "connexions" | "compte" | "apparence" | "avance";

const TABS: { key: TabKey; label: string }[] = [
  { key: "profil", label: "Profil de recherche" },
  { key: "candidat", label: "Profil candidat" },
  { key: "connexions", label: "Connexions" },
  { key: "compte", label: "Compte & abonnement" },
  { key: "apparence", label: "Apparence" },
  { key: "avance", label: "Avancé" },
];

/** Les ancres connues et leur onglet (certaines n'existent qu'une fois leur section chargée). */
const ANCHOR_TAB: Record<string, TabKey> = {
  "ce-que-tu-cherches": "profil",
  "ou-travailler": "profil",
  etudes: "profil",
  "set-etudes": "profil",
  sources: "profil",
  "set-cibles": "profil",
  "email-du-jour": "profil",
  copilote: "candidat",
  documents: "candidat",
  recherche: "candidat",
  "ap-title": "candidat",
  courrier: "connexions",
  applications: "connexions",
  "sub-title": "compte",
  abonnement: "compte",
  inviter: "compte",
  "set-apparence": "apparence",
  "candidater-plateformes": "avance",
  lancement: "avance",
  couverture: "avance",
};

function isTabKey(v: string): v is TabKey {
  return TABS.some((t) => t.key === v);
}

/** L'onglet d'une ancre : le sien, sinon celui que la carte connaît, sinon celui qui la contient. */
function tabOfAnchor(anchor: string): TabKey | null {
  if (isTabKey(anchor)) return anchor;
  if (ANCHOR_TAB[anchor]) return ANCHOR_TAB[anchor];
  const panel = document.getElementById(anchor)?.closest<HTMLElement>("[data-tab]");
  const key = panel?.dataset.tab ?? "";
  return isTabKey(key) ? key : null;
}

export function SettingsForm({ preload }: { preload?: SettingsPreload }) {
  const state = useAppState();
  const store = useAppStore();
  const [profile, setProfile] = useState<Profile>(state.profile);
  const [tab, setTab] = useState<TabKey>("profil");
  const tabsRef = useRef<HTMLDivElement>(null);
  const ids = useId();

  const rank = rankStatus(state.llmJobs);
  const theme = useTheme();

  function patch(next: Partial<Profile>) {
    const merged = { ...profile, ...next };
    setProfile(merged);
    store.saveProfile(merged);
  }

  // L'ancre de l'adresse ouvre son onglet, puis y mène (une section chargée après la page :
  // on la guette un moment). Au chargement, et à chaque lien interne vers une autre ancre.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    function follow() {
      clearTimeout(timer);
      const anchor = decodeURIComponent(window.location.hash.slice(1));
      if (!anchor) return;
      const key = tabOfAnchor(anchor);
      if (!key) return;
      setTab(key);
      if (isTabKey(anchor)) return;
      let tries = 0;
      const seek = () => {
        const el = document.getElementById(anchor);
        if (el && !el.closest("[hidden]")) return el.scrollIntoView({ block: "start" });
        if (++tries < 20) timer = setTimeout(seek, 150);
      };
      timer = setTimeout(seek, 0);
    }
    follow();
    window.addEventListener("hashchange", follow);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("hashchange", follow);
    };
  }, []);

  function choose(key: TabKey) {
    setTab(key);
    // L'adresse suit (historique natif, comme le Pipeline) : un lien vers cet onglet se partage.
    window.history.replaceState(window.history.state, "", `#${key}`);
  }

  /** Flèches dans la rangée d'onglets (motif des onglets ARIA). */
  function onTabsKey(e: KeyboardEvent<HTMLDivElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    const i = TABS.findIndex((t) => t.key === tab);
    const n = TABS.length;
    const j = e.key === "Home" ? 0 : e.key === "End" ? n - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + n) % n;
    e.preventDefault();
    choose(TABS[j].key);
    tabsRef.current?.querySelector<HTMLElement>(`#${CSS.escape(`${ids}-tab-${TABS[j].key}`)}`)?.focus();
  }

  const panel = (key: TabKey, children: ReactNode) => (
    <div
      key={key}
      role="tabpanel"
      id={`${ids}-panel-${key}`}
      aria-labelledby={`${ids}-tab-${key}`}
      data-tab={key}
      hidden={tab !== key}
      className="set-panel"
    >
      {children}
    </div>
  );

  return (
    <SettingsPreloadProvider preload={preload}>
    <div className="scroll">
      <main className="settings">
        <div className="settings-head">
          <h1>Réglages</h1>
          <p>Enregistré automatiquement.</p>
        </div>

        <div className="seg set-tabs" role="tablist" aria-label="Rubriques des réglages" ref={tabsRef} onKeyDown={onTabsKey}>
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              id={`${ids}-tab-${t.key}`}
              aria-selected={tab === t.key}
              aria-controls={`${ids}-panel-${t.key}`}
              tabIndex={tab === t.key ? 0 : -1}
              className={tab === t.key ? "on" : undefined}
              onClick={() => choose(t.key)}
            >
              {t.label}
            </button>
          ))}
        </div>

        {panel(
          "profil",
          <>
            <section className="set-sect" id="ce-que-tu-cherches" aria-labelledby="set-cherches">
              <h2 id="set-cherches">Ce que tu cherches</h2>
              <p className="set-intro">Ce que l&apos;IA lit pour noter chaque offre. Seuls les mots-clés exclus écartent des offres ; le reste ne fait que peser sur la note.</p>

              <Field label="Intitulé" help="Qui tu es et ce que tu cherches, en quelques phrases : le champ qui pèse le plus.">
                <AutoTextarea ariaLabel="Intitulé du profil de recherche" value={profile.headline} onChange={(v) => patch({ headline: v })} />
              </Field>

              <Field label="Mots-clés recherchés" count={profile.keywords.length} help="Remontent la note. Dans un titre, protègent aussi l'offre d'un mot-clé exclu.">
                <TagField
                  variant="pos"
                  label="mot-clé recherché"
                  tags={profile.keywords}
                  onAdd={(t) => patch({ keywords: [...profile.keywords, t] })}
                  onRemove={(t) => patch({ keywords: profile.keywords.filter((k) => k !== t) })}
                />
              </Field>

              <Field
                label="Mots-clés exclus"
                effect="excludes"
                count={profile.excludeKeywords.length}
                help="Une offre dont le titre ou l'entreprise contient l'un de ces mots passe à 0 (visible sous « Écartées »)."
              >
                <TagField
                  variant="neg"
                  label="mot-clé exclu"
                  tags={profile.excludeKeywords}
                  onAdd={(t) => patch({ excludeKeywords: [...profile.excludeKeywords, t] })}
                  onRemove={(t) => patch({ excludeKeywords: profile.excludeKeywords.filter((k) => k !== t) })}
                />
              </Field>

              <Field label="Localisations" count={profile.locations.length} help="Léger bonus sur la note ; la recherche reste mondiale.">
                <TagField
                  variant=""
                  label="localisation"
                  tags={profile.locations}
                  onAdd={(t) => patch({ locations: [...profile.locations, t] })}
                  onRemove={(t) => patch({ locations: profile.locations.filter((k) => k !== t) })}
                />
              </Field>
            </section>

            {/* Entreprises cibles (175, docs/RANKING.md § 14) : pour TOUS les comptes. Rien d'office ;
                un changement de nom ou de niveau enfile le recalcul du classement, sans IA. */}
            <section className="set-sect" aria-labelledby="set-cibles">
              <h2 id="set-cibles">Entreprises cibles</h2>
              <p className="set-intro">
                Les entreprises que tu vises. Leurs stages et programmes montent dans ton classement, les rêves plus que les cibles.
                Une exigence de niveau ou de langue peut encore les faire descendre.
              </p>
              <Switch
                label="Partout dans le monde"
                hint="Tous les pays sont envisagés avec un visa à obtenir."
                checked={profile.worldwide}
                onChange={(e) => patch({ worldwide: e.target.checked })}
              />
              {state.targetsAvailable ? (
                <TargetsPicker value={state.companyTargets} onChange={(list) => store.saveTargets(list)} />
              ) : (
                <p className="set-static">{TARGETS_UNAVAILABLE}</p>
              )}
            </section>

            {/* Faisabilité (docs/RANKING.md § 2) : pour TOUS les comptes, propriétaire compris. Le
                barème tourne dans le scraper ; un changement ici enfile le recalcul du classement. */}
            <section className="set-sect" id="ou-travailler" aria-labelledby="set-ou">
              <h2 id="set-ou">Où et comment tu peux travailler</h2>
              <p className="set-intro">
                Le visa à obtenir et le pays ne baissent plus la note ; ils restent indiqués sur l&apos;offre.
              </p>
              {rank ? (
                <div className="runs" aria-live="polite">
                  <div className="run-row" data-tone={rank.tone}>
                    <span className="when">{formatDateShort(rank.at)}</span>
                    <span className="what">{rank.label}</span>
                    <span className="trig">{formatRelative(rank.at)}</span>
                  </div>
                </div>
              ) : null}

              <Field
                label="Pays sans visa"
                count={profile.workCountries.length}
                help="Là où tu peux travailler sans démarche. Tes dossiers de candidature y répondent aussi « autorisé·e, sans parrainage »."
              >
                <PlaceChoices list="workCountries" places={profile} onChange={patch} />
              </Field>

              <Field
                label="Pays avec visa"
                count={profile.visaCountries.length}
                help="Là où tu partirais avec un visa. Tes dossiers y répondent « parrainage de visa requis »."
              >
                <PlaceChoices list="visaCountries" places={profile} onChange={patch} />
              </Field>

              <Field label="Langues de travail" count={profile.languages.length} help="Une annonce écrite dans une autre langue descend.">
                <LanguageChoices value={profile.languages} onChange={(languages) => patch({ languages })} />
              </Field>

              <Field label="Niveau d'études" help="Une offre qui demande un niveau au-dessus du tien descend.">
                <select
                  className="field-in"
                  aria-label="Niveau d'études"
                  value={profile.studyLevel ?? ""}
                  onChange={(e) => patch({ studyLevel: isStudyLevel(e.target.value) ? e.target.value : null })}
                >
                  <option value="">Non renseigné</option>
                  {STUDY_LEVELS.map((level) => (
                    <option key={level} value={level}>
                      {STUDY_LEVEL_LABELS[level]}
                    </option>
                  ))}
                </select>
              </Field>

              {/* Le calendrier de Ben vient de son fichier local (me.yaml) : rien à saisir ici pour lui. */}
              {state.owner ? null : (
                <>
                  <Field label="Début au plus tôt" help="Pour repérer les offres qui commencent trop tôt pour toi.">
                    <input
                      type="month"
                      className="field-in"
                      aria-label="Début au plus tôt"
                      value={profile.earliestStart ?? ""}
                      onChange={(e) => patch({ earliestStart: /^\d{4}-(0[1-9]|1[0-2])$/.test(e.target.value) ? e.target.value : null })}
                    />
                  </Field>
                  <Field label="Durée maximale" help="À temps plein, en mois.">
                    <input
                      type="number"
                      className="field-in"
                      aria-label="Durée maximale à temps plein, en mois"
                      inputMode="numeric"
                      min={1}
                      max={24}
                      value={profile.maxFullTimeMonths ?? ""}
                      onChange={(e) => {
                        const months = Number(e.target.value);
                        patch({ maxFullTimeMonths: e.target.value !== "" && Number.isInteger(months) && months >= 1 && months <= 24 ? months : null });
                      }}
                    />
                  </Field>
                </>
              )}
            </section>

            <StudiesSection studies={profile.studies} onChange={(studies) => patch({ studies })} />

            {/* L'e-mail du jour : chaque compte le demande (éteint par défaut, migration 101) ;
                il part à son adresse de connexion, après le scan. */}
            <section className="set-sect" id="email-du-jour">
              <h2>E-mail du jour</h2>
              <Switch
                label="Recevoir l'e-mail du jour"
                hint="Les nouvelles offres qui atteignent ton seuil, une fois par jour, après le scan."
                checked={profile.alertEmail}
                onChange={(e) => patch({ alertEmail: e.target.checked })}
              />
              {profile.alertEmail ? (
                <Field label="Seuil" help="Note à partir de laquelle une nouvelle offre part dans l'e-mail.">
                  <div className="thr">
                    <input
                      type="range"
                      min={50}
                      max={95}
                      step={1}
                      aria-label="Seuil de l'e-mail du jour"
                      aria-valuetext={`${profile.alertThreshold} sur 95`}
                      value={profile.alertThreshold}
                      onChange={(e) => patch({ alertThreshold: Number(e.target.value) })}
                    />
                    <span className="val">{profile.alertThreshold}</span>
                  </div>
                </Field>
              ) : null}
            </section>

            <div id="sources">
              <SourcesSection />
            </div>
          </>,
        )}

        {panel(
          "candidat",
          <>
            <ApplyProfileSection />
            {/* CV et relevé de notes du compte (Mon CV, dossiers de candidature) ; `#documents` y mène. */}
            <section className="set-sect" id="documents" aria-labelledby="set-documents">
              <h2 id="set-documents">Documents</h2>
              <Documents />
            </section>
          </>,
        )}

        {panel(
          "connexions",
          <>
            {/* Courrier : « Connecter Gmail » pour tous les comptes (177). */}
            <MailSection />
            {/* Serveur MCP : les clients OAuth autorisés (page /oauth/consent), révocables. */}
            <ConnectedAppsSection />
          </>,
        )}

        {panel(
          "compte",
          <>
            <SubscriptionSection />
            <DeleteAccountSection />
            <InviteSection />
          </>,
        )}

        {panel(
          "apparence",
          <section className="set-sect" aria-labelledby="set-apparence">
            <h2 id="set-apparence">Thème</h2>
            <Switch
              label="Thème clair"
              hint="Sombre par défaut. Le choix reste sur cet appareil."
              checked={theme === "light"}
              onChange={(e) => setTheme(e.currentTarget.checked ? "light" : "dark")}
            />
          </section>,
        )}

        {panel(
          "avance",
          <>
            <p className="set-intro set-panel-intro">Ce que Kairo fait en coulisses. Rien à régler ici : c&apos;est pour comprendre un retard ou un chiffre.</p>
            <LlmJobsSection />

            {/* Administration (propriétaire) : gardée côté serveur et en base, pas par ce test. */}
            {state.owner ? <LaunchStatsSection /> : null}
            {state.owner ? <HealthSection /> : null}
            {state.owner ? <ApplyStatsSection /> : null}

            {state.owner ? (
              <section className="set-sect">
                <h2>Historique des scans</h2>
                <div className="runs">
                  {state.runs.length === 0 && <p className="block-empty">Aucun scan pour l&apos;instant.</p>}
                  {state.runs.slice(0, 8).map((run) => (
                    <div className="run-row" key={run.id}>
                      <span className="when">{formatDateShort(run.startedAt)}</span>
                      <span className="what">
                        {run.newCount} nouvelle{run.newCount > 1 ? "s" : ""} · {run.scoredCount} notée{run.scoredCount > 1 ? "s" : ""}
                        {run.alertsSent > 0 ? ` · ${run.alertsSent} alerte${run.alertsSent > 1 ? "s" : ""}` : ""}
                      </span>
                      <span className="trig">
                        {run.trigger === "manual" ? "manuel" : "auto"} · {formatRelative(run.startedAt)}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {/* Garde-fou de couverture des firmes de tête (propriétaire : le journal des scans lui est réservé). */}
            {state.owner ? <CoverageSection /> : null}
          </>,
        )}
      </main>
    </div>
    </SettingsPreloadProvider>
  );
}

/**
 * Études (migration 192) : ce que l'éligibilité des programmes de recherche lit — école, pays
 * d'inscription, nationalités, année. Lu par le seul calcul déterministe du scraper
 * (`scoring/eligibility.py`) : rien ne part à une IA. Un champ vide laisse « à vérifier ».
 */
const NO_STUDIES: Studies = { school: "", schoolCountry: null, citizenships: [], studyYear: null };

function StudiesSection({ studies: given, onChange }: { studies: Studies | null | undefined; onChange: (next: Studies) => void }) {
  // `null` : la base n'a pas les colonnes (192) ; absent : profil pas encore enregistré — vide.
  const studies = given === null ? null : (given ?? NO_STUDIES);
  const [school, setSchool] = useState(studies?.school ?? "");
  const listId = useId();
  if (!studies) {
    return (
      <section className="set-sect" id="etudes" aria-labelledby="set-etudes">
        <h2 id="set-etudes">Études</h2>
        <p className="set-intro">Pas encore disponible : ces champs arrivent avec la prochaine mise à jour de la base.</p>
      </section>
    );
  }
  const recognized = recognizeSchool(school);
  const set = (next: Partial<Studies>) => onChange({ ...studies, ...next });
  return (
    <section className="set-sect" id="etudes" aria-labelledby="set-etudes">
      <h2 id="set-etudes">Études</h2>
      <p className="set-intro">
        Pour savoir à quels programmes de recherche tu peux postuler. Un champ vide laisse « À vérifier » ; rien de ceci ne part à une IA.
      </p>
      <Field
        label="École"
        effect="programmes"
        help={
          school.trim()
            ? recognized
              ? `Reconnue : ${recognized.name}.`
              : "Pas dans la liste de Kairo : les programmes qui réservent ou ferment leurs places à une école resteront « À vérifier »."
            : "Son nom officiel ou son sigle, tel que la liste le propose."
        }
      >
        <input
          className="field-in"
          aria-label="École"
          list={listId}
          maxLength={SCHOOL_MAX}
          placeholder="EPFL"
          value={school}
          onChange={(e) => {
            setSchool(e.target.value);
            set({ school: cleanSchool(e.target.value) });
          }}
        />
        <datalist id={listId}>
          {INSTITUTIONS.flatMap((i) => [i.name, ...i.aliases]).map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
      </Field>
      <Field label="Pays d'inscription" effect="programmes" help="Le pays de ton école : certains programmes sont réservés aux étudiants d'un pays.">
        <select
          className="field-in"
          aria-label="Pays d'inscription"
          value={studies.schoolCountry ?? ""}
          onChange={(e) => set({ schoolCountry: cleanCountry(e.target.value) })}
        >
          <option value="">Non renseigné</option>
          {COUNTRIES.map((c) => (
            <option key={c.code} value={c.code}>
              {c.label}
            </option>
          ))}
        </select>
      </Field>
      <Field
        label="Nationalités"
        effect="programmes"
        count={studies.citizenships.length}
        help="Certains programmes sont réservés aux citoyens d'un pays. Cinq au plus."
      >
        <ChoiceTags
          value={studies.citizenships}
          groups={[{ choices: COUNTRIES }]}
          labelOf={placeLabel}
          max={CITIZENSHIPS_MAX}
          placeholder="Choisir un pays…"
          what="une nationalité"
          onAdd={(code) => set({ citizenships: cleanCitizenships([...studies.citizenships, code]) })}
          onRemove={(code) => set({ citizenships: studies.citizenships.filter((c) => c !== code) })}
        />
      </Field>
      <Field label="Année d'études" effect="programmes" help="L'année en cours dans ton cursus actuel : 2e année de bachelor = 2.">
        <select
          className="field-in"
          aria-label="Année d'études"
          value={studies.studyYear ?? ""}
          onChange={(e) => set({ studyYear: cleanStudyYear(Number(e.target.value) || null) })}
        >
          <option value="">Non renseignée</option>
          {STUDY_YEARS.map((y) => (
            <option key={y} value={y}>
              {yearLabel(y)}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Année de diplôme" effect="score" help="L'année prévue, sans la déduire de ton cursus.">
        <input
          className="field-in"
          aria-label="Année de diplôme"
          inputMode="numeric"
          min={2020}
          max={2100}
          type="number"
          value={studies.graduationYear ?? ""}
          onChange={(e) => {
            const year = Number(e.target.value);
            set({ graduationYear: year >= 2020 && year <= 2100 ? year : null });
          }}
        />
      </Field>
    </section>
  );
}

/**
 * Un champ des réglages. Le badge d'effet n'est montré que pour l'exception (épure du 02/11) :
 * « Exclut des offres ». Le reste ne fait que peser sur la note, ou ne sert qu'aux programmes de
 * recherche (section Études) : l'intro de chaque section le dit une fois.
 */
function Field({
  label,
  effect,
  count,
  help,
  children,
}: {
  label: string;
  effect?: Effect;
  count?: number;
  help: string;
  children: ReactNode;
}) {
  return (
    <div className="set-field">
      <div className="lab">
        <b>
          {label}
          {count !== undefined && (
            <span className="set-count" aria-label={`${count} entrées`}>
              {count}
            </span>
          )}
        </b>
        {effect === "excludes" ? (
          <span className={`set-effect ${effect}`} title={EFFECT_TITLE[effect]}>
            {EFFECT_LABEL[effect]}
          </span>
        ) : null}
        <span>{help}</span>
      </div>
      {children}
    </div>
  );
}

/** Zone de texte qui grandit avec son contenu (mini ~5 lignes, jamais de scroll horizontal). */
function AutoTextarea({
  ariaLabel,
  value,
  onChange,
}: {
  ariaLabel: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      el.style.height = "auto";
      const border = el.offsetHeight - el.clientHeight;
      el.style.height = `${el.scrollHeight + border}px`;
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [value]);

  return (
    <textarea
      ref={ref}
      className="field-in field-area"
      rows={5}
      aria-label={ariaLabel}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

function TagField({
  variant,
  label,
  tags,
  onAdd,
  onRemove,
}: {
  variant: "pos" | "neg" | "";
  label: string;
  tags: string[];
  onAdd: (tag: string) => void;
  onRemove: (tag: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const [expanded, setExpanded] = useState(false);
  const folded = !expanded && tags.length > TAG_FOLD + 4;
  const visible = folded ? tags.slice(0, TAG_FOLD) : tags;
  const hidden = tags.length - visible.length;

  function commit(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const value = draft.trim();
    if (value && !tags.includes(value)) onAdd(value);
    setDraft("");
  }

  return (
    <div>
      <div className="taglist">
        {visible.map((tag) => (
          <span className={`tag ${variant}`} key={tag}>
            {tag}
            <button onClick={() => onRemove(tag)} aria-label={`Retirer ${tag}`}>
              <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M18 6 6 18M6 6l12 12" /></svg>
            </button>
          </span>
        ))}
        {tags.length > TAG_FOLD + 4 && (
          <button
            type="button"
            className="tag-more"
            aria-expanded={!folded}
            onClick={() => setExpanded((v) => !v)}
          >
            {folded ? `Afficher les ${hidden} autres` : "Replier"}
          </button>
        )}
      </div>
      <input
        className="field-in"
        placeholder="Ajouter…"
        aria-label={`Ajouter un ${label}`}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={commit}
      />
    </div>
  );
}
