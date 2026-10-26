"use client";

/**
 * La source de l'agenda, la même pour la page Échéances et pour Aujourd'hui (docs/adr/0001) :
 * les échéances du compte (table `echeance`, 160) — ou, tant qu'elle n'existe pas, les
 * rendez-vous à venir de la timeline lus comme des échéances —, les dates limites du
 * catalogue, les rappels du Réseau et la prochaine échéance des leviers ouverts (185), rangés
 * par `agendaEntries`.
 */
import { useMemo } from "react";
import { agendaEntries, type AgendaEntry } from "@/lib/agenda/agenda";
import type { Echeance } from "@/lib/agenda/echeance";
import { echeancesFromTimeline } from "@/lib/agenda/timeline";
import { DEFAULT_TIME_ZONE, todayIn } from "@/lib/agenda/when";
import { shortDeadlines, type AgendaReminder, type DeadlineItem } from "@/lib/dashboard";
import { referenceNowMs } from "@/lib/format";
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

/** Une date limite du catalogue compte un an à l'avance ; au-delà, elle n'est pas une échéance. */
const CATALOGUE_HORIZON = 366;

/**
 * Les dates limites des candidatures suivies (encore au Wishlist) et les dates des événements
 * suivis, lues dans le catalogue — les mêmes pour la page et pour Aujourd'hui. Une offre non
 * suivie est un signal (Inbox, Meilleures offres), pas une échéance.
 */
export function useTrackedDeadlines(): DeadlineItem[] {
  const state = useAppState();
  const today = agendaToday();
  return useMemo(() => {
    const tracked = Object.values(state.applications).flatMap((a) => (state.opportunities[a.opportunityId] ? [state.opportunities[a.opportunityId]] : []));
    return shortDeadlines(tracked, state.applications, today, CATALOGUE_HORIZON);
  }, [state.applications, state.opportunities, today]);
}

/** L'agenda complet : échéances, dates limites données, rappels du Réseau, leviers ouverts. */
export function useAgendaEntries(deadlines: DeadlineItem[]): { available: boolean; entries: AgendaEntry[]; today: string } {
  const state = useAppState();
  const { available, echeances } = useEcheances();
  const reminders = useAgendaReminders();
  const today = agendaToday();
  const entries = useMemo(() => {
    const offers = new Map(Object.values(state.applications).map((a) => [a.id, a.opportunityId]));
    return agendaEntries({ echeances, deadlines, reminders, leviers: state.leviers ?? [], today, timeZone: ACCOUNT_TIME_ZONE, offerOf: (id) => offers.get(id) ?? null });
  }, [echeances, deadlines, reminders, today, state.applications, state.leviers]);
  return { available, entries, today };
}
