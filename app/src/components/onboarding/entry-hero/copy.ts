export type EntryStage = "login" | "paywall";

export const ENTRY_TITLE = "Le bon stage, au bon moment.";
export const ENTRY_PROMISE =
  "Kairo relit chaque nuit les sites d'offres, garde les stages qui te correspondent et prépare tes candidatures. Rien ne part sans toi.";
export const ENTRY_STEPS = ["Connexion", "Abonnement", "Ton profil, en sept questions passables", "Tes premières offres notées"];

/**
 * Labo, round 4 : deux décisions séparées. `?bg=` sur /login (le fond derrière la carte en verre),
 * `?panel=` sur /abonnement (le contenu du panneau de droite).
 */
export const BGS = ["1", "2", "3", "4", "5"] as const;
export type Bg = (typeof BGS)[number];
export const PANELS = ["1", "2", "3", "4", "5"] as const;
export type Panel = (typeof PANELS)[number];

export function bgOf(value: string | null | undefined): Bg | null {
  return BGS.includes(value as Bg) ? (value as Bg) : null;
}

export function panelOf(value: string | null | undefined): Panel | null {
  return PANELS.includes(value as Panel) ? (value as Panel) : null;
}

export function stepOf(stage: EntryStage): number {
  return stage === "login" ? 0 : 1;
}

/** La promesse, à l'heure exacte : la lecture tourne le matin (kairo-scan, docs/CRONS.md), pas « la nuit ». */
export const ENTRY_PROMISE_MATIN =
  "Chaque matin, Kairo lit les pages carrières à ta place, garde les stages qui te correspondent et prépare tes candidatures. Rien ne part sans toi.";
