"use client";

import { useState, type KeyboardEvent } from "react";
import { formatDateShort, formatRelative } from "@/lib/format";
import { useAppState, useAppStore } from "@/lib/store";
import type { Profile } from "@/lib/types";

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
          <p>Profil de scoring et journal du scraper. Enregistré automatiquement.</p>
        </div>

        <section className="set-sect">
          <h2>Profil de scoring</h2>

          <div className="set-field">
            <div className="lab">
              <b>Intitulé</b>
              <span>Ton contexte, passé au LLM pour noter la pertinence.</span>
            </div>
            <input
              className="field-in"
              aria-label="Intitulé du profil de scoring"
              value={profile.headline}
              onChange={(e) => patch({ headline: e.target.value })}
            />
          </div>

          <div className="set-field">
            <div className="lab">
              <b>Mots-clés recherchés</b>
              <span>
                Remontent le score. Entrée pour ajouter. Changer la liste invalide les
                scores existants : le re-scoring est plafonné par run et progressif —
                jamais massif sans confirmation explicite.
              </span>
            </div>
            <TagField
              variant="pos"
              label="mot-clé recherché"
              tags={profile.keywords}
              onAdd={(t) => patch({ keywords: [...profile.keywords, t] })}
              onRemove={(t) => patch({ keywords: profile.keywords.filter((k) => k !== t) })}
            />
          </div>

          <div className="set-field">
            <div className="lab">
              <b>Mots-clés exclus</b>
              <span>Éliminés avant même le scoring LLM.</span>
            </div>
            <TagField
              variant="neg"
              label="mot-clé exclu"
              tags={profile.excludeKeywords}
              onAdd={(t) => patch({ excludeKeywords: [...profile.excludeKeywords, t] })}
              onRemove={(t) => patch({ excludeKeywords: profile.excludeKeywords.filter((k) => k !== t) })}
            />
          </div>

          <div className="set-field">
            <div className="lab">
              <b>Localisations</b>
              <span>Pays, villes, ou « remote ».</span>
            </div>
            <TagField
              variant=""
              label="localisation"
              tags={profile.locations}
              onAdd={(t) => patch({ locations: [...profile.locations, t] })}
              onRemove={(t) => patch({ locations: profile.locations.filter((k) => k !== t) })}
            />
          </div>

          <div className="set-field">
            <div className="lab">
              <b>Seuil d&apos;alerte email</b>
              <span>Score minimum déclenchant une alerte immédiate (Resend).</span>
            </div>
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
          </div>
        </section>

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
                  {run.newCount} nouvelle{run.newCount > 1 ? "s" : ""} · {run.scoredCount} scorées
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

  function commit(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const value = draft.trim();
    if (value && !tags.includes(value)) onAdd(value);
    setDraft("");
  }

  return (
    <div>
      <div className="taglist" style={{ marginBottom: tags.length ? 8 : 0 }}>
        {tags.map((tag) => (
          <span className={`tag ${variant}`} key={tag}>
            {tag}
            <button onClick={() => onRemove(tag)} aria-label={`Retirer ${tag}`}>
              <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M18 6 6 18M6 6l12 12" /></svg>
            </button>
          </span>
        ))}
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
