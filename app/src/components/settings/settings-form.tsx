"use client";

import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { ChoiceTags } from "@/components/ui/choice-tags";
import {
  COUNTRIES_MAX,
  LANGUAGE_GROUPS,
  LANGUAGES_MAX,
  PLACE_GROUPS,
  languageLabel,
  placeLabel,
  withPlace,
} from "@/lib/feasibility";
import { formatDateShort, formatRelative } from "@/lib/format";
import { rankStatus } from "@/lib/llm-jobs";
import { useAppState, useAppStore } from "@/lib/store";
import { ApplyProfileSection } from "./apply-profile-section";
import { ApplyStatsSection } from "./apply-stats-section";
import { CopilotSection } from "./copilot-section";
import { LlmJobsSection } from "./llm-jobs-section";
import { SourcesSection } from "./sources-section";
import { SubscriptionSection } from "./subscription-section";
import { STUDY_LEVEL_LABELS } from "@/lib/onboarding";
import { isStudyLevel, STUDY_LEVELS, type Profile } from "@/lib/types";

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
type Effect = "excludes" | "score" | "alerts" | "fit";

const EFFECT_LABEL: Record<Effect, string> = {
  excludes: "Exclut des offres",
  score: "Note seulement",
  alerts: "Alertes seulement",
  fit: "Éligibilité seulement",
};

const EFFECT_TITLE: Record<Effect, string> = {
  excludes: "Ce réglage écarte des offres avant la note : elles passent à 0 et restent visibles sous « Écartées » et dans ⌘K.",
  score: "Ce réglage n'écarte aucune offre : il ne fait que peser sur la note.",
  alerts: "Ce réglage ne touche ni les offres ni leur note : il ne pilote que l'email d'alerte.",
  fit: "Ce réglage ne touche ni les offres ni leur note : il sert à signaler celles que tu ne peux pas faire.",
};

/** Nombre de tags affichés avant le bouton « Afficher les N autres ». */
const TAG_FOLD = 24;

export function SettingsForm() {
  const state = useAppState();
  const store = useAppStore();
  const [profile, setProfile] = useState<Profile>(state.profile);

  const rank = rankStatus(state.llmJobs);

  function patch(next: Partial<Profile>) {
    const merged = { ...profile, ...next };
    setProfile(merged);
    store.saveProfile(merged);
  }

  return (
    <div className="scroll">
      <main className="settings">
        <div className="settings-head">
          <h1>Réglages</h1>
          <p>Enregistré automatiquement.</p>
        </div>

        <section className="set-sect">
          <h2>Profil de notation</h2>

          <Field
            label="Intitulé"
            effect="score"
            help="Ce que l'IA lit pour noter chaque offre : le champ qui pèse le plus."
          >
            <AutoTextarea
              ariaLabel="Intitulé du profil de notation"
              value={profile.headline}
              onChange={(v) => patch({ headline: v })}
            />
          </Field>

          <Field
            label="Mots-clés recherchés"
            effect="score"
            count={profile.keywords.length}
            help="Remontent la note. Dans un titre, protègent aussi l'offre d'un mot-clé exclu."
          >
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
            help="Une offre dont le titre ou l'entreprise contient l'un de ces mots passe à 0 (visible sous « Écartées »)."
          >
            <TagField
              variant="neg"
              label="mot-clé exclu"
              tags={profile.excludeKeywords}
              onAdd={(t) => patch({ excludeKeywords: [...profile.excludeKeywords, t] })}
              onRemove={(t) => patch({ excludeKeywords: profile.excludeKeywords.filter((k) => k !== t) })}
            />
          </Field>

          <Field
            label="Localisations"
            effect="score"
            count={profile.locations.length}
            help="Léger bonus sur la note de repli ; la recherche reste mondiale."
          >
            <TagField
              variant=""
              label="localisation"
              tags={profile.locations}
              onAdd={(t) => patch({ locations: [...profile.locations, t] })}
              onRemove={(t) => patch({ locations: profile.locations.filter((k) => k !== t) })}
            />
          </Field>

          {state.owner ? (
            <Field
              label="Localisations exclues"
              effect="excludes"
              help="Pilotée par scraper/profile.yaml : aucune offre n'est écartée pour son lieu."
            >
              <p className="set-static">
                <span className="tag">Aucune</span>
              </p>
            </Field>
          ) : null}

          {/* Les alertes e-mail partent du scan du propriétaire, vers sa seule adresse : un
              autre compte n'en reçoit pas encore, on ne lui montre pas un réglage sans effet. */}
          {state.owner ? (
            <Field
              label="Seuil d'alerte email"
              effect="alerts"
              help="Score minimum pour recevoir un email tout de suite."
            >
              <div className="thr">
                <input
                  type="range"
                  min={50}
                  max={95}
                  step={1}
                  aria-label="Seuil d'alerte email"
                  aria-valuetext={`${profile.alertThreshold} sur 95`}
                  value={profile.alertThreshold}
                  onChange={(e) => patch({ alertThreshold: Number(e.target.value) })}
                />
                <span className="val">{profile.alertThreshold}</span>
              </div>
            </Field>
          ) : null}
        </section>

        {/* Faisabilité (docs/RANKING.md § 2) : pour TOUS les comptes, propriétaire compris. Le
            barème tourne dans le scraper ; un changement ici enfile le recalcul du classement. */}
        <section className="set-sect">
          <h2>Faisabilité</h2>
          <p className="set-intro">
            Une offre que tu ne peux pas prendre descend dans le classement ; aucune n&apos;est écartée.
            Un champ laissé vide ne change aucune note.
          </p>
          <div className="runs" aria-live="polite">
            {rank ? (
              <div className="run-row" data-tone={rank.tone}>
                <span className="when">{formatDateShort(rank.at)}</span>
                <span className="what">{rank.label}</span>
                <span className="trig">{formatRelative(rank.at)}</span>
              </div>
            ) : null}
          </div>

          <Field
            label="Pays sans visa"
            effect="score"
            count={profile.workCountries.length}
            help="Là où tu peux travailler sans démarche. Ailleurs, la note baisse."
          >
            <ChoiceTags
              value={profile.workCountries}
              groups={PLACE_GROUPS}
              labelOf={placeLabel}
              max={COUNTRIES_MAX}
              placeholder="Ajouter un pays…"
              ariaLabel="Ajouter un pays sans visa"
              onAdd={(code) => patch(withPlace(profile, "workCountries", code))}
              onRemove={(code) => patch({ workCountries: profile.workCountries.filter((c) => c !== code) })}
            />
          </Field>

          <Field
            label="Pays avec visa"
            effect="score"
            count={profile.visaCountries.length}
            help="Là où tu partirais si l'employeur sponsorise ton visa : la note y baisse moins qu'ailleurs. Ne compte que si les pays sans visa sont remplis."
          >
            <ChoiceTags
              value={profile.visaCountries}
              groups={PLACE_GROUPS}
              labelOf={placeLabel}
              max={COUNTRIES_MAX}
              placeholder="Ajouter un pays…"
              ariaLabel="Ajouter un pays avec visa"
              onAdd={(code) => patch(withPlace(profile, "visaCountries", code))}
              onRemove={(code) => patch({ visaCountries: profile.visaCountries.filter((c) => c !== code) })}
            />
          </Field>

          <Field
            label="Langues de travail"
            effect="score"
            count={profile.languages.length}
            help="Une annonce écrite dans une autre langue descend."
          >
            <ChoiceTags
              value={profile.languages}
              groups={LANGUAGE_GROUPS}
              labelOf={languageLabel}
              max={LANGUAGES_MAX}
              placeholder="Ajouter une langue…"
              ariaLabel="Ajouter une langue de travail"
              onAdd={(code) => patch({ languages: [...profile.languages, code] })}
              onRemove={(code) => patch({ languages: profile.languages.filter((c) => c !== code) })}
            />
          </Field>

          <Field
            label="Niveau d'études"
            effect="score"
            help="Une offre qui demande un niveau au-dessus du tien descend."
          >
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
        </section>

        {/* Le calendrier de Ben vient de son fichier local (me.yaml) : rien à saisir ici pour lui. */}
        {state.owner ? null : (
          <section className="set-sect">
            <h2>Ta situation</h2>
            <Field label="Début au plus tôt" effect="fit" help="Pour repérer les offres qui commencent trop tôt pour toi.">
              <input
                type="month"
                className="field-in"
                aria-label="Début au plus tôt"
                value={profile.earliestStart ?? ""}
                onChange={(e) => patch({ earliestStart: /^\d{4}-(0[1-9]|1[0-2])$/.test(e.target.value) ? e.target.value : null })}
              />
            </Field>
            <Field label="Durée maximale" effect="fit" help="À temps plein, en mois.">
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
          </section>
        )}

        <SourcesSection />

        <ApplyProfileSection />

        {/* Copilote : pour tous les comptes (décision de Ben du 12/10) — extension, règles de cases. */}
        <CopilotSection />

        <LlmJobsSection />

        <SubscriptionSection />

        {/* Administration (propriétaire) : gardée côté serveur et en base, pas par ce test. */}
        {state.owner ? <ApplyStatsSection /> : null}

        {state.owner ? (
        <section className="set-sect">
          <h2>Historique des scans</h2>
          <div className="runs">
            {state.runs.length === 0 && (
              <p className="block-empty">
                Aucun scan pour l&apos;instant — lance-en un depuis la barre du haut.
              </p>
            )}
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
      </main>
    </div>
  );
}

/** Ligne de réglage : libellé, badge d'effet (exclut / note / alertes), aide courte. */
function Field({
  label,
  effect,
  count,
  help,
  children,
}: {
  label: string;
  effect: Effect;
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
        <span className={`set-effect ${effect}`} title={EFFECT_TITLE[effect]}>
          {EFFECT_LABEL[effect]}
        </span>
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
