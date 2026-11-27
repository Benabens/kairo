"use client";

/**
 * La source de l'agenda, la même pour la page Échéances et pour Aujourd'hui (docs/adr/0001) :
 * les échéances du compte (table `echeance`, 160) — ou, tant qu'elle n'existe pas, les
 * rendez-vous à venir de la timeline lus comme des échéances —, les rappels du Réseau, la
 * prochaine échéance des leviers ouverts (185) et les rappels de préparation (143), rangés par
 * `agendaEntries`. Pas les dates limites des offres (décision de Ben du 28/10) : elles restent
 * dans l'Inbox. Une échéance de candidature close ou plus loin est passée (`settledReason`).
 */
import { useEffect, useMemo, useState } from "react";
import { agendaEntries, type AgendaEntry, type AgendaPrep } from "@/lib/agenda/agenda";
import { agendaOfferTitle } from "@/lib/agenda/offer-title";
import type { Echeance } from "@/lib/agenda/echeance";
import { settledReason } from "@/lib/agenda/settled";
import { echeancesFromTimeline } from "@/lib/agenda/timeline";
import { DEFAULT_TIME_ZONE, todayIn } from "@/lib/agenda/when";
import type { AgendaReminder } from "@/lib/dashboard";
import { referenceNowMs } from "@/lib/format";
import { read, takeOnce } from "@/lib/read";
import { selectReminders, useNetworkState } from "@/lib/reseau/store";
import { useAppState } from "@/lib/store";

/** Le fuseau du compte. Un réglage par compte viendra ; d'ici là, Europe/Zurich pour tous. */
export const ACCOUNT_TIME_ZONE = DEFAULT_TIME_ZONE;

/** Aujourd'hui (AAAA-MM-JJ) dans le fuseau du compte, à l'horloge de référence du rendu. */
export function agendaToday(): string {
  return todayIn(ACCOUNT_TIME_ZONE, new Date(referenceNowMs()));
}

/** Les échéances du compte ; `available` faux = la table n'existe pas encore (lecture de la timeline). */
export function useEcheances(): { available: boolean; echeances: Echeance[] } {
  const state = useAppState();
  const today = agendaToday();
  return useMemo(() => {
    if (state.echeances) return { available: true, echeances: state.echeances };
    const echeances = echeancesFromTimeline({
      events: state.events,
      applications: Object.values(state.applications),
      companyOf: (id) => state.opportunities[id]?.company ?? null,
      today,
    });
    return { available: false, echeances };
  }, [state.echeances, state.events, state.applications, state.opportunities, today]);
}

/** Les rappels du Réseau, tels que l'agenda les lit. */
export function useAgendaReminders(): AgendaReminder[] {
  const net = useNetworkState();
  return useMemo(
    () => (net.available ? selectReminders(net).map((r) => ({ id: r.id, personId: r.personId, title: r.title, detail: r.detail, dueDate: r.dueDate })) : []),
    [net],
  );
}

/* Les rappels de préparation : lus une fois pour la page et la sidebar, relus après une minute
   ou quand un plan change son rappel (`forgetPrepReminders`). */
const PREP_TTL_MS = 60_000;
const NO_PREP: AgendaPrep[] = [];
let prepRead: { at: number; rows: Promise<AgendaPrep[]> } | null = null;

function readPrep(): Promise<AgendaPrep[]> {
  if (!prepRead || Date.now() - prepRead.at > PREP_TTL_MS) {
    prepRead = { at: Date.now(), rows: read("prep-reminders").catch(() => NO_PREP) };
  }
  return prepRead.rows;
}

/** Une lecture lancée par la page serveur (Aujourd'hui, Échéances) tient lieu de lecture fraîche, une seule fois. */
function adoptPrep(preload: Promise<AgendaPrep[]> | undefined): void {
  const rows = takeOnce(preload);
  if (rows && (!prepRead || Date.now() - prepRead.at > PREP_TTL_MS)) prepRead = { at: Date.now(), rows: rows.catch(() => NO_PREP) };
}

/** Un plan a changé son rappel : la prochaine lecture va le chercher. */
export function forgetPrepReminders(): void {
  prepRead = null;
}

function usePrepReminders(enabled: boolean, preload?: Promise<AgendaPrep[]>): AgendaPrep[] {
  const [rows, setRows] = useState<AgendaPrep[]>(NO_PREP);
  useEffect(() => {
    if (!enabled) return;
    adoptPrep(preload);
    let live = true;
    void readPrep().then((r) => live && setRows(r));
    return () => {
      live = false;
    };
  }, [enabled, preload]);
  return enabled ? rows : NO_PREP;
}

/**
 * L'agenda complet : échéances, rappels du Réseau, leviers ouverts, rappels de préparation (sauf `prep: false`).
 * `prepPreload` : les rappels de préparation lus par la page serveur dès la requête (chantier perf-donnees,
 * 27/11) ; lus au montage, ils arrivaient une vague après l'écran.
 */
export function useAgendaEntries({ prep: withPrep = true, prepPreload }: { prep?: boolean; prepPreload?: Promise<AgendaPrep[]> } = {}): {
  available: boolean;
  entries: AgendaEntry[];
  today: string;
} {
  const state = useAppState();
  const { available, echeances } = useEcheances();
  const reminders = useAgendaReminders();
  const prep = usePrepReminders(withPrep, prepPreload);
  const today = agendaToday();
  const entries = useMemo(() => {
    const apps = new Map(Object.values(state.applications).map((a) => [a.id, a]));
    return agendaEntries({
      echeances,
      reminders,
      leviers: state.leviers ?? [],
      prep,
      today,
      timeZone: ACCOUNT_TIME_ZONE,
      offerOf: (id) => apps.get(id)?.opportunityId ?? null,
      settledOf: (e) => (e.applicationId ? settledReason(e, apps.get(e.applicationId) ?? null, state.events[e.applicationId] ?? []) : null),
    }).map((entry) => {
      const offerId = entry.open?.type === "offer" ? entry.open.id : null;
      const offer = offerId ? state.opportunities[offerId] : null;
      return offer ? { ...entry, title: agendaOfferTitle(entry.title, offer.company, offer.source) } : entry;
    });
  }, [echeances, reminders, prep, today, state.applications, state.events, state.leviers, state.opportunities]);
  return { available, entries, today };
}
