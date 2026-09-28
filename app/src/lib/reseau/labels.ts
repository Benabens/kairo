/** Libellés FR du Réseau (sélecteurs, puces), partagés par la fiche et la Capture. */
import { referenceNowMs } from "../format";
import type { FactKind, InteractionKind, OrgKind } from "./types";

export const FACT_LABELS: Record<FactKind, string> = {
  topic: "Sujet",
  info: "Contexte",
  preference: "Préférence",
  family: "Famille",
  joke: "Private joke",
  event_mentioned: "Événement",
};

export const INTERACTION_LABELS: Record<InteractionKind, string> = {
  rencontre: "Rencontre",
  message: "Message",
  call: "Appel",
  note: "Note",
};

export const ORG_KIND_LABELS: Record<OrgKind, string> = {
  entreprise: "Entreprise",
  école: "École",
  club: "Club",
  event: "Événement",
};

/** Aujourd'hui (date Paris, ou horloge fixe des fixtures) — même valeur serveur et client. */
export function todayIso(): string {
  return new Date(referenceNowMs()).toISOString().slice(0, 10);
}
