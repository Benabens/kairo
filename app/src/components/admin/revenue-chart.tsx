"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { eur } from "@/lib/admin/admin-core";
import { chartTicks, curveNote, seriesRuns, type SeriesPoint } from "@/lib/admin/money";

/**
 * Le revenu mensuel jour par jour sur 90 jours : une ligne en escalier (le revenu change par sauts),
 * un axe, aucun remplissage. Dessinée à sa vraie largeur (ResizeObserver) : pas d'étirement du texte.
 * Valeur du jour au survol et au clavier (flèches, Début, Fin) ; un jour sans relevé coupe la ligne.
 * Version texte : résumé lu par les lecteurs d'écran et tableau des valeurs dans un pli.
 * Rien à tracer (aucun relevé, ou un seul jour) : une phrase le dit dans le cadre, qui garde sa place.
 */
const HEIGHT = 200;
const PAD = { top: 12, right: 12, bottom: 26, left: 52 };

const DAY = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });
const DAY_LONG = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const dayOf = (iso: string): Date => new Date(`${iso}T00:00:00Z`);
const axisEur = (cents: number): string => `${new Intl.NumberFormat("fr-FR").format(cents / 100)} €`;

export function RevenueChart({ points }: { points: SeriesPoint[] }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const n = points.length;
  const known = useMemo(() => points.flatMap((p, i) => (p.cents === null ? [] : [{ i, cents: p.cents }])), [points]);
  const ticks = useMemo(() => chartTicks(Math.max(0, ...known.map((k) => k.cents))), [known]);
  const top = ticks[ticks.length - 1];
  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const x = useCallback((i: number) => PAD.left + (n <= 1 ? 0 : (i / (n - 1)) * plotW), [n, plotW]);
  const y = (cents: number) => PAD.top + plotH - (cents / top) * plotH;

  // Escalier : la valeur tient jusqu'au jour suivant, puis saute. Un jour isolé (entre deux trous,
  // ou aujourd'hui seul) n'a pas de segment : il est dessiné en point, sinon la courbe serait vide.
  const runs = seriesRuns(points);
  const paths = runs
    .filter(([a, b]) => b > a)
    .map(([a, b]) => {
      let d = `M${x(a)},${y(points[a].cents ?? 0)}`;
      for (let i = a + 1; i <= b; i++) d += `H${x(i)}V${y(points[i].cents ?? 0)}`;
      return d;
    });
  const lone = runs.filter(([a, b]) => a === b).map(([a]) => a);
  const none = curveNote(points);

  /** Le jour relevé le plus proche (un trou n'a pas de valeur à montrer). */
  const nearestKnown = useCallback(
    (i: number): number | null => {
      let best: number | null = null;
      for (const k of known) if (best === null || Math.abs(k.i - i) < Math.abs(best - i)) best = k.i;
      return best;
    },
    [known],
  );

  const onPointer = (e: React.PointerEvent<SVGSVGElement>) => {
    if (plotW <= 0 || n === 0) return;
    const left = e.currentTarget.getBoundingClientRect().left;
    const i = Math.round(((e.clientX - left - PAD.left) / plotW) * (n - 1));
    setActive(nearestKnown(Math.min(n - 1, Math.max(0, i))));
  };

  const onKey = (e: React.KeyboardEvent<SVGSVGElement>) => {
    if (known.length === 0) return;
    const pos = active === null ? known.length - 1 : known.findIndex((k) => k.i === active);
    let next: number | null = null;
    if (e.key === "ArrowLeft") next = known[Math.max(0, pos - 1)].i;
    else if (e.key === "ArrowRight") next = known[Math.min(known.length - 1, pos + 1)].i;
    else if (e.key === "Home") next = known[0].i;
    else if (e.key === "End") next = known[known.length - 1].i;
    else if (e.key === "Escape") {
      setActive(null);
      return;
    } else return;
    e.preventDefault();
    setActive(next);
  };

  const first = known[0];
  const last = known[known.length - 1];
  const max = known.reduce<{ i: number; cents: number } | null>((m, k) => (!m || k.cents > m.cents ? k : m), null);
  const summary =
    first && last && max
      ? `Revenu mensuel sur ${n} jours : ${eur(first.cents)} le ${DAY.format(dayOf(points[first.i].day))}, ${eur(last.cents)} ${last.i === n - 1 ? "aujourd’hui" : `le ${DAY.format(dayOf(points[last.i].day))}`}, au plus haut ${eur(max.cents)} le ${DAY.format(dayOf(points[max.i].day))}. ${known.length} jour${known.length > 1 ? "s" : ""} relevé${known.length > 1 ? "s" : ""} sur ${n}.`
      : `Aucun relevé du revenu mensuel sur ${n} jours.`;

  const a = active !== null ? points[active] : null;
  const tipLeft = active !== null ? Math.min(Math.max(x(active), 70), Math.max(70, width - 70)) : 0;
  // Étiquettes de l'axe des jours : début, milieu, aujourd'hui (pas de collision à 390 px).
  const xLabels = n > 1 ? [0, Math.floor((n - 1) / 2), n - 1] : [0];

  return (
    <figure className="adm-chart">
      <figcaption className="sr-only" id={titleId}>
        Revenu mensuel, jour par jour, sur {n} jours
      </figcaption>
      <p className="sr-only" id={descId}>
        {summary} Flèches gauche et droite pour lire un jour, Début et Fin pour aller au premier ou au dernier.
      </p>
      <div ref={wrap} className="adm-chart-plot">
        {width > 0 ? (
          <svg
            width={width}
            height={HEIGHT}
            viewBox={`0 0 ${width} ${HEIGHT}`}
            role="img"
            aria-labelledby={titleId}
            aria-describedby={descId}
            tabIndex={known.length ? 0 : -1}
            onPointerMove={onPointer}
            onPointerLeave={() => setActive(null)}
            onKeyDown={onKey}
            onFocus={() => setActive((cur) => cur ?? last?.i ?? null)}
            onBlur={() => setActive(null)}
          >
            <g className="adm-chart-grid" aria-hidden="true">
              {ticks.map((t) => (
                <g key={t}>
                  <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} className={t === 0 ? "is-base" : undefined} />
                  <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end">
                    {axisEur(t)}
                  </text>
                </g>
              ))}
              {xLabels.map((i, k) => (
                <text
                  key={i}
                  x={x(i)}
                  y={HEIGHT - 8}
                  textAnchor={k === 0 ? "start" : k === xLabels.length - 1 ? "end" : "middle"}
                >
                  {i === n - 1 ? "aujourd’hui" : DAY.format(dayOf(points[i].day))}
                </text>
              ))}
            </g>
            {paths.map((d) => (
              <path key={d} d={d} className="adm-chart-line" aria-hidden="true" />
            ))}
            {lone.map((i) => (
              <circle key={i} cx={x(i)} cy={y(points[i].cents ?? 0)} r={2.5} className="adm-chart-lone" aria-hidden="true" />
            ))}
            {active !== null && a?.cents != null ? (
              <g aria-hidden="true">
                <line x1={x(active)} x2={x(active)} y1={PAD.top} y2={PAD.top + plotH} className="adm-chart-cross" />
                <circle cx={x(active)} cy={y(a.cents)} r={4} className="adm-chart-dot" />
              </g>
            ) : null}
          </svg>
        ) : (
          <div style={{ height: HEIGHT }} aria-hidden="true" />
        )}
        {active !== null && a?.cents != null ? (
          <div className="adm-chart-tip" style={{ left: tipLeft }} aria-hidden="true">
            <span>{DAY_LONG.format(dayOf(a.day))}</span>
            <strong>{eur(a.cents)}</strong>
          </div>
        ) : null}
        {none && width > 0 ? (
          <p className="adm-state adm-chart-none" data-state="empty">
            {none}
          </p>
        ) : null}
        <p className="sr-only" aria-live="polite">
          {active !== null && a?.cents != null ? `${DAY_LONG.format(dayOf(a.day))} : ${eur(a.cents)}` : ""}
        </p>
      </div>
      <details className="adm-chart-table">
        <summary>Voir les valeurs jour par jour</summary>
        <div className="stats-scroll" tabIndex={0} role="region" aria-label="Revenu mensuel jour par jour">
          <table className="stats adm-table adm-mini">
            <thead>
              <tr>
                <th scope="col">Jour</th>
                <th scope="col" className="num">
                  Revenu mensuel
                </th>
              </tr>
            </thead>
            <tbody>
              {points
                .map((p, i) => ({ p, i }))
                .reverse()
                .map(({ p, i }) => (
                  <tr key={p.day}>
                    <th scope="row">{i === n - 1 ? "Aujourd’hui" : DAY_LONG.format(dayOf(p.day))}</th>
                    <td className="num">{p.cents === null ? <span className="adm-quiet">pas de relevé</span> : eur(p.cents)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
