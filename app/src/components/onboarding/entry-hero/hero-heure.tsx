"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { KairoLockup } from "@/components/shell/brand";
import { Backdrop, useBackdrop } from "./backdrop";
import { ENTRY_TITLE, PASSES, hhmm, localMinutes, type EntryStage } from "./copy";
import { HeroSteps } from "./steps";

/** « Europe/Zurich » → « Zurich » : la ville du fuseau, rien de plus (jamais de géolocalisation). */
function cityOf(): string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
  const city = zone.split("/").pop() ?? "";
  return city.replace(/_/g, " ");
}

const near = (a: number, b: number, within: number) => Math.abs(((a - b + 2160) % 1440) - 720) >= 720 - within;

/**
 * E · L'heure — Kairos, c'est le moment : la page prend la lumière de ton heure (une fenêtre sur le
 * mur, le soleil ou la lune), et l'horloge porte les deux rendez-vous où Kairo travaille vraiment pour
 * toi. On fait glisser l'heure pour voir la lumière tourner ; les rendez-vous s'allument au passage.
 */
export function HeroHeure({ stage }: { stage: EntryStage }) {
  const copy = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState<Date | null>(null);
  const [offset, setOffset] = useState(0);
  const [city, setCity] = useState("");
  useEffect(() => {
    setNow(new Date());
    setCity(cityOf());
    const id = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  const base = now ? now.getHours() * 60 + now.getMinutes() : 720;
  const minutes = (((base + offset) % 1440) + 1440) % 1440;
  const minutesRef = useRef(minutes);
  useEffect(() => {
    minutesRef.current = minutes;
  }, [minutes]);

  const { canvas, live } = useBackdrop(
    () => import("./scene-heure").then((m) => (args) => m.startHeure({ ...args, minutes: () => minutesRef.current })),
    copy,
  );

  // Faire glisser l'horloge : 1 px = 2 minutes ; les flèches avancent d'un quart d'heure.
  const drag = useRef<{ x: number; from: number } | null>(null);
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, from: offset };
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current) setOffset(drag.current.from + Math.round((e.clientX - drag.current.x) * 2));
  };
  const onUp = () => {
    drag.current = null;
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 15, ArrowUp: 15, ArrowLeft: -15, ArrowDown: -15, PageUp: 60, PageDown: -60 }[e.key];
    if (step) {
      e.preventDefault();
      setOffset((o) => o + step);
    } else if (e.key === "Home" || e.key === "Escape") {
      e.preventDefault();
      setOffset(0);
    }
  };

  const lecture = now ? localMinutes(PASSES.lecture, now) : null;
  const resume = now ? localMinutes(PASSES.resume, now) : null;
  const at = lecture !== null && near(minutes, lecture, 40) ? "lecture" : resume !== null && near(minutes, resume, 40) ? "resume" : undefined;
  const label = now ? hhmm(minutes) : "";

  return (
    <aside className="eh eh-heure" data-hero="e" data-live={live ? "" : undefined} aria-label="Kairo">
      <Backdrop canvas={canvas} />
      <KairoLockup height={24} />
      <div
        className="eh-heure-clock"
        role="slider"
        tabIndex={0}
        aria-label="Heure de la lumière"
        aria-valuemin={0}
        aria-valuemax={1439}
        aria-valuenow={minutes}
        aria-valuetext={label}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onKeyDown={onKey}
      >
        {/* Avant l'heure du navigateur, la place est gardée : jamais celle du serveur. */}
        <span className="eh-heure-digits" data-ready={now ? "" : undefined}>
          {label ? label.slice(0, 2) : "00"}
          <i>:</i>
          {label ? label.slice(3) : "00"}
        </span>
      </div>
      <p className="eh-heure-where">
        <span>{city || " "}</span>
        {offset % 1440 !== 0 ? (
          <button type="button" onClick={() => setOffset(0)}>
            revenir à maintenant
          </button>
        ) : (
          <span className="eh-heure-hint">glisse l&apos;heure</span>
        )}
      </p>
      <div className="eh-heure-copy" ref={copy}>
        <p className="eh-title">{ENTRY_TITLE}</p>
        <p className="eh-heure-passes" data-at={at}>
          <span data-pass="lecture">
            À <b>{lecture !== null ? hhmm(lecture) : "  :  "}</b>, Kairo lit les pages carrières à ta place.
          </span>{" "}
          <span data-pass="resume">
            À <b>{resume !== null ? hhmm(resume) : "  :  "}</b>, ton résumé du jour, si tu le veux.
          </span>
        </p>
        <HeroSteps stage={stage} className="eh-steps-row" />
      </div>
    </aside>
  );
}
