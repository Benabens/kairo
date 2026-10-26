/** Libellés FR du Réseau (sélecteurs, puces), partagés par la fiche et la Capture. */
import { referenceNowMs } from "../format";
import type { FactKind, InteractionKind, LinkKind, OrgKind, TieKind } from "./types";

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

/** Ce qu'un contact est pour toi (« Pour toi », phrase d'un chemin). */
export const TIE_LABELS: Record<TieKind, string> = {
  famille: "famille",
  ami: "ami·e proche",
  camarade: "camarade de promo",
  collegue: "collègue",
  connaissance: "connaissance",
  de_nom: "connu·e de nom",
};

/** Type d'un lien entre deux contacts (Personnes liées). */
export const LINK_LABELS: Record<LinkKind, string> = {
  famille: "famille",
  ami: "ami·e",
  camarade: "camarade",
  collegue: "collègue",
  connaissance: "connaissance",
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
