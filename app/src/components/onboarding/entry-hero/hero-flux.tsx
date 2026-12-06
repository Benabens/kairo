"use client";

import { useEffect, useState } from "react";
import { KairoLockup } from "@/components/shell/brand";
import { ENTRY_TITLE, type EntryStage } from "./copy";
import { HeroSteps } from "./steps";

/**
 * Ce que le scan lit vraiment : les fournisseurs du registre (scraper/registry.yaml) puis des pages
 * carrières lues par un lecteur maison (scraper/sources/boards/). Des noms, jamais un compte.
 */
const SOURCES = [
  "Greenhouse",
  "Ashby",
  "Lever",
  "Workday",
  "Eightfold",
  "SmartRecruiters",
  "Avature",
  "Jane Street",
  "Citadel",
  "G\u2011Research", // trait d'union insécable : jamais « G- / Research »
] as const;

/** Les passes de la prod, en UTC (docs/CRONS.md) : montrées à l'heure de la personne. */
const PASSES = [
  { label: "Lecture de toutes les sources", utc: [[6, 0]] },
  { label: "Résumé du jour, si tu le veux", utc: [[8, 15]] },
  { label: "Pages de saison relues toutes les 3 h", utc: [[8, 23], [11, 23], [14, 23], [17, 23], [20, 23]] },
] as const;

const ROW = 27;
const W = 600;
const H = SOURCES.length * ROW;
const HUB = { x: 404, y: H / 2 };
const OUT = { x: 596, y: H / 2 };

function localTime(h: number, m: number): Date {
  const d = new Date();
  d.setUTCHours(h, m, 0, 0);
  return d;
}

function hhmm(d: Date): string {
  return d.toLocaleTimeString("fr-CH", { hour: "2-digit", minute: "2-digit" });
}

/** Prochaine passe, toutes confondues, et le temps qui reste (minutes). */
function nextPass(now: Date): { label: string; minutes: number } {
  let best: { label: string; minutes: number } | null = null;
  for (const pass of PASSES) {
    for (const [h, m] of pass.utc) {
      const at = localTime(h, m);
      if (at <= now) at.setUTCDate(at.getUTCDate() + 1);
      const minutes = Math.round((at.getTime() - now.getTime()) / 60000);
      if (!best || minutes < best.minutes) best = { label: pass.label, minutes };
    }
  }
  return best!;
}

function at([h, m]: readonly [number, number]): string {
  return hhmm(localTime(h, m));
}

/** « Pages de saison relues toutes les 3 h de 09:23 à 21:23 », à l'heure de la personne. */
function scheduleLine(pass: (typeof PASSES)[number]): string {
  const times = pass.utc;
  return times.length > 1
    ? `${pass.label} de ${at(times[0])} à ${at(times[times.length - 1])}`
    : `${pass.label} à ${at(times[0])}`;
}

function inWords(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h} h ${String(m).padStart(2, "0")}` : `${m} min`;
}

function curve(i: number): string {
  const y = i * ROW + ROW / 2;
  return `M152 ${y} C 280 ${y}, 300 ${HUB.y}, ${HUB.x - 14} ${HUB.y}`;
}

/**
 * B · Le flux — ce que Kairo fait pendant que tu dors, rendu visible : les sources réelles convergent
 * vers Kairo, qui lit, trie et note, puis un seul fil sort vers ta file. Sous le schéma, les vraies
 * heures des passes à ton heure. SVG + CSS ; le JS ne fait que l'heure.
 */
export function HeroFlux({ stage }: { stage: EntryStage }) {
  // L'heure n'existe qu'au navigateur : le rendu serveur garde la place, sans chiffre inventé.
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  const next = now ? nextPass(now) : null;

  return (
    <aside className="eh eh-flux" data-hero="b" aria-label="Kairo">
      <KairoLockup height={24} />
      <p className="eh-title">{ENTRY_TITLE}</p>
      <p className="eh-promise">
        Kairo lit les pages carrières à ta place, garde les stages qui te correspondent, les note et dit pourquoi. Rien ne
        part sans toi.
      </p>

      <figure className="eh-flux-fig">
        <svg viewBox={`0 0 ${W} ${H}`} className="eh-flux-svg" role="img" aria-labelledby="eh-flux-cap">
          <g className="eh-flux-src">
            {SOURCES.map((s, i) => (
              <text key={s} x="144" y={i * ROW + ROW / 2} textAnchor="end" dominantBaseline="central">
                {s}
              </text>
            ))}
          </g>
          <g className="eh-flux-lines" aria-hidden="true">
            {SOURCES.map((s, i) => (
              <path key={s} d={curve(i)} />
            ))}
            <path d={`M${HUB.x + 14} ${HUB.y} L${OUT.x - 66} ${OUT.y}`} />
          </g>
          <g className="eh-flux-pulses" aria-hidden="true">
            {SOURCES.map((s, i) => (
              <path
                key={s}
                d={curve(i)}
                pathLength={100}
                style={{ animationDelay: `${-((i * 7) % 11) * 0.43}s`, animationDuration: `${3.4 + ((i * 5) % 7) * 0.31}s` }}
              />
            ))}
            <path className="eh-flux-out" d={`M${HUB.x + 14} ${HUB.y} L${OUT.x - 66} ${OUT.y}`} pathLength={100} />
          </g>
          <g className="eh-flux-hub" aria-hidden="true">
            <circle cx={HUB.x} cy={HUB.y} r="14" />
            <circle className="eh-flux-core" cx={HUB.x} cy={HUB.y} r="4.5" />
            <text x={HUB.x} y={HUB.y + 32} textAnchor="middle">lit · trie · note</text>
          </g>
          <g className="eh-flux-dest">
            <text x={OUT.x} y={OUT.y - 8} textAnchor="end">ta file</text>
            <text className="eh-flux-dest-sub" x={OUT.x} y={OUT.y + 12} textAnchor="end">
              notée, expliquée
            </text>
          </g>
        </svg>
        <figcaption id="eh-flux-cap" className="sr-only">
          Kairo lit {SOURCES.join(", ")} et d&apos;autres pages carrières, trie et note les offres, puis les range dans ta file.
        </figcaption>
      </figure>

      {/* Sur téléphone, le schéma serait illisible : les mêmes sources, en une ligne. */}
      <p className="eh-flux-list" aria-hidden="true">
        {SOURCES.join(" · ")} …
      </p>

      <div className="eh-flux-clock">
        <p className="eh-flux-next" aria-live="off">
          <span>Prochaine passe</span>
          <b>{next ? `dans ${inWords(next.minutes)}` : " "}</b>
          <em>{next?.label ?? " "}</em>
        </p>
        <p className="eh-flux-passes">
          {now
            ? PASSES.map(scheduleLine).join(" · ")
            : "\u00a0"}
        </p>
      </div>
      <HeroSteps stage={stage} className="eh-steps-row" />
    </aside>
  );
}
