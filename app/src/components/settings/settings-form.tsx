"use client";

import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { formatDateShort, formatRelative } from "@/lib/format";
import { useAppState, useAppStore } from "@/lib/store";
import { LlmJobsSection } from "./llm-jobs-section";
import { SubscriptionSection } from "./subscription-section";
import type { Profile } from "@/lib/types";

/* ------------------------------------------------------------------ */
/* Effet d'un champ sur le catalogue (brief 17/09, « ne rien louper »)  */
/*                                                                     */
/* Vérifié dans scraper/scoring/rules.py et llm.py :                   */
/* - `exclude_keywords` est la SEULE liste éditable ici qui écarte une  */
/*   offre avant le LLM (score 0, rangée sous « Écartées ») ;           */
/* - `exclude_locations` (profile.yaml, vide) est la seule exclusion    */
/*   géographique — `locations` n'écarte rien ;                        */
/* - headline / keywords / locations ne font que peser sur la note ;    */
/* - le seuil ne touche ni la note ni le catalogue (email seulement).   */
/* ------------------------------------------------------------------ */
type Effect = "excludes" | "score" | "alerts";

const EFFECT_LABEL: Record<Effect, string> = {
  excludes: "Exclut des offres",
  score: "Note seulement",
  alerts: "Alertes seulement",
};

const EFFECT_TITLE: Record<Effect, string> = {
  excludes: "Ce réglage écarte des offres avant la note : elles passent à 0 et restent visibles sous « Écartées » et dans ⌘K.",
  score: "Ce réglage n'écarte aucune offre : il ne fait que peser sur la note.",
  alerts: "Ce réglage ne touche ni les offres ni leur note : il ne pilote que l'email d'alerte.",
};

/** Nombre de tags affichés avant le bouton « Afficher les N autres ». */
const TAG_FOLD = 24;

export function SettingsForm() {
  const state = useAppState();
  const store = useAppStore();
  const [profile, setProfile] = useState<Profile>(state.profile);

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
          <p>Profil de notation et journal des scans. Enregistré automatiquement.</p>
        </div>

        <section className="set-sect">
          <h2>Profil de notation</h2>
          <p className="set-intro">
            Chaque champ affiche son effet. <b className="set-effect excludes">Exclut des offres</b>{" "}
            : écartée avant la note (score 0), jamais supprimée — elle reste sous « Écartées » et dans ⌘K.{" "}
            <b className="set-effect score">Note seulement</b> : rien n&apos;est perdu, seul le score bouge.
            Modifier l&apos;intitulé ou les mots-clés invalide les notes : re-notation progressive, plafonnée par scan.
          </p>

          <Field
            label="Intitulé"
            effect="score"
            help="N'exclut rien. Le profil que l'IA lit pour noter chaque offre : le champ qui pèse le plus."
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
            help="N'excluent rien : remontent la note. Dans un titre, un mot-clé recherché protège aussi l'offre d'un mot-clé exclu (l'IA tranche). Entrée pour ajouter."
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
            help="Écarte (score 0) une offre dont le titre ou l'entreprise contient un de ces mots entiers, sans mot-clé recherché à côté. Aussi « à éviter » pour l'IA. Entrée pour ajouter."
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
            help="N'excluent rien, la recherche reste mondiale. Zone cible : léger bonus sur la note de repli seulement (l'IA lit la géographie dans l'Intitulé). Entrée pour ajouter."
          >
            <TagField
              variant=""
              label="localisation"
              tags={profile.locations}
              onAdd={(t) => patch({ locations: [...profile.locations, t] })}
              onRemove={(t) => patch({ locations: profile.locations.filter((k) => k !== t) })}
            />
          </Field>

          <Field
            label="Localisations exclues"
            effect="excludes"
            help="Seule liste qui écarterait une offre pour son lieu. Vide, pilotée par scraper/profile.yaml (pas depuis l'app) : aucune offre n'est perdue pour sa géographie."
          >
            <p className="set-static">
              <span className="tag">Aucune</span>
              <span className="dim">liste vide — aucune exclusion géographique</span>
            </p>
          </Field>

          <Field
            label="Seuil d'alerte email"
            effect="alerts"
            help="N'exclut rien, ne change aucune note : score minimum de l'email immédiat (Resend)."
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
        </section>

        <LlmJobsSection />

        <SubscriptionSection />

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
