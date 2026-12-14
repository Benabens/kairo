export type EntryStage = "login" | "paywall";

export const ENTRY_TITLE = ["Le bon stage,", "au bon moment."] as const;
/** La promesse, à l'heure exacte : la lecture tourne le matin (kairo-scan, docs/CRONS.md), pas « la nuit ». */
export const ENTRY_PROMISE_MATIN =
  "Chaque matin, Kairo lit les pages carrières à ta place, garde les stages qui te correspondent et prépare tes candidatures. Rien ne part sans toi.";
/** La page de connexion actuelle (sans `?bg=`), telle qu'en production. */
export const ENTRY_PROMISE =
  "Kairo relit chaque nuit les sites d'offres, garde les stages qui te correspondent et prépare tes candidatures. Rien ne part sans toi.";
export const ENTRY_STEPS = ["Connexion", "Abonnement", "Ton profil, en sept questions passables", "Tes premières offres notées"];

/** Labo, round 5 : `?bg=` sur /login. 1 la scène de la landing, 2 comme l'abonnement, 3 le produit, 4 le visuel de Ben. */
export const BGS = ["1", "2", "3", "4"] as const;
export type Bg = (typeof BGS)[number];

export function bgOf(value: string | null | undefined): Bg | null {
  return BGS.includes(value as Bg) ? (value as Bg) : null;
}

export function stepOf(stage: EntryStage): number {
  return stage === "login" ? 0 : 1;
}
