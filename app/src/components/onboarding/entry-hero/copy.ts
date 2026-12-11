export type EntryStage = "login" | "paywall";

export const ENTRY_TITLE = "Le bon stage, au bon moment.";
export const ENTRY_PROMISE =
  "Kairo relit chaque nuit les sites d'offres, garde les stages qui te correspondent et prépare tes candidatures. Rien ne part sans toi.";
export const ENTRY_STEPS = ["Connexion", "Abonnement", "Ton profil, en sept questions passables", "Tes premières offres notées"];

/** Labo, round 3 : 1 Handhold sombre, 2 Handhold clair, 3 Raycast, 4 Handhold + l'app. */
export const HEROES = ["1", "2", "3", "4"] as const;
export type Hero = (typeof HEROES)[number];

export function heroOf(value: string | null): Hero | null {
  return HEROES.includes(value as Hero) ? (value as Hero) : null;
}

export function stepOf(stage: EntryStage): number {
  return stage === "login" ? 0 : 1;
}

/** La promesse, à l'heure exacte : la lecture tourne le matin (kairo-scan, docs/CRONS.md), pas « la nuit ». */
export const ENTRY_PROMISE_MATIN =
  "Chaque matin, Kairo lit les pages carrières à ta place, garde les stages qui te correspondent et prépare tes candidatures. Rien ne part sans toi.";
