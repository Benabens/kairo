"use client";

import { useEffect, useMemo, useState } from "react";
import { KairoLockup } from "@/components/shell/brand";
import { ENTRY_PROMISE, ENTRY_TITLE, type EntryStage } from "./copy";
import { GoldDefs } from "./gold";
import { HeroSteps } from "./steps";

// La règle court d'un bord à l'autre de la page (la carte passe dessus) : assez de jours de chaque côté.
const BEFORE = 210; // jours avant aujourd'hui
const AFTER = 560; // et après (l'été suivant compris)
const PX = 2; // un jour, en unités du SVG (= px)
const H = 128;
const BASE = 68; // ligne de la règle

const DAY = 86_400_000;
const MONTH = new Intl.DateTimeFormat("fr-CH", { month: "short" });
const TODAY = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "long" });

type Tick = { x: number; kind: "week" | "month"; label?: string; year?: string };

function midnight(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Les graduations : un trait par lundi, un plus long au premier du mois, avec son nom. */
function ticksAround(today: Date): { ticks: Tick[]; summer: [number, number]; summerYear: number } {
  const start = new Date(today.getTime() - BEFORE * DAY);
  const ticks: Tick[] = [];
  for (let i = 0; i <= BEFORE + AFTER; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const x = i * PX;
    if (d.getDate() === 1) {
      ticks.push({
        x,
        kind: "month",
        label: MONTH.format(d).replace(".", ""),
        year: d.getMonth() === 0 ? String(d.getFullYear()) : undefined,
      });
    } else if (d.getDay() === 1) ticks.push({ x, kind: "week" });
  }
  // L'été qui vient (juin → août), simple repère de saison : aucune date d'offre n'est affirmée.
  const summerYear = today.getMonth() >= 8 ? today.getFullYear() + 1 : today.getFullYear();
  const dayIndex = (d: Date) => Math.round((midnight(d).getTime() - midnight(start).getTime()) / DAY);
  const summer: [number, number] = [
    dayIndex(new Date(summerYear, 5, 1)) * PX,
    dayIndex(new Date(summerYear, 8, 1)) * PX,
  ];
  return { ticks, summer, summerYear };
}

/**
 * D · La règle — Kairos contre Chronos. Une règle graduée au jour défile et s'arrête sur
 * aujourd'hui ; la bille dorée de la landing s'y pose. Le temps qui passe, et le moment qui compte.
 * SVG + CSS ; le JS ne fait que la date (au navigateur, jamais celle du serveur).
 */
export function HeroRegle({ stage }: { stage: EntryStage }) {
  const [today, setToday] = useState<Date | null>(null);
  useEffect(() => setToday(midnight(new Date())), []);
  const ruler = useMemo(() => (today ? ticksAround(today) : null), [today]);
  const width = (BEFORE + AFTER) * PX;
  const todayX = BEFORE * PX;

  return (
    <aside className="eh eh-regle" data-hero="d" aria-label="Kairo">
      <GoldDefs />
      <KairoLockup height={24} />
      <p className="eh-title">{ENTRY_TITLE}</p>
      <p className="eh-promise">{ENTRY_PROMISE}</p>

      <figure className="eh-regle-fig" aria-hidden={ruler ? undefined : true}>
        <div className="eh-regle-window">
          {ruler && today ? (
            <svg
              className="eh-regle-svg"
              viewBox={`0 0 ${width} ${H}`}
              width={width}
              height={H}
              style={{ "--eh-today": `${todayX}px` } as React.CSSProperties}
              role="img"
              aria-label={`Règle du temps : aujourd'hui, ${TODAY.format(today)}.`}
            >
              <rect className="eh-regle-summer" x={ruler.summer[0]} y={BASE - 26} width={ruler.summer[1] - ruler.summer[0]} height={26} />
              <text className="eh-regle-summer-label" x={ruler.summer[0] + 8} y={BASE - 34}>
                été {ruler.summerYear}
              </text>
              <line className="eh-regle-base" x1="0" x2={width} y1={BASE} y2={BASE} />
              {ruler.ticks.map((t) => (
                <g key={t.x} className={`eh-tick eh-tick-${t.kind}`}>
                  <line x1={t.x} x2={t.x} y1={BASE} y2={BASE + (t.kind === "month" ? 22 : 9)} />
                  {t.label ? (
                    <text x={t.x + 5} y={BASE + 36}>
                      {t.label}
                    </text>
                  ) : null}
                  {t.year ? (
                    <text className="eh-tick-year" x={t.x + 5} y={BASE + 52}>
                      {t.year}
                    </text>
                  ) : null}
                </g>
              ))}
              <g className="eh-regle-now">
                <line x1={todayX} x2={todayX} y1={BASE} y2={BASE + 30} />
                <circle className="eh-regle-ball" cx={todayX} cy={BASE - 14.5} r="14" />
              </g>
            </svg>
          ) : null}
        </div>
        <figcaption className="eh-regle-cap">
          <b>{today ? `Aujourd'hui, ${TODAY.format(today)}` : " "}</b>
          <span>Kairos : en grec, le moment opportun.</span>
        </figcaption>
      </figure>
      <HeroSteps stage={stage} className="eh-steps-row" />
    </aside>
  );
}
