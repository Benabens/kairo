export type EntryStage = "login" | "paywall";

export const ENTRY_TITLE = "Le bon stage, au bon moment.";
export const ENTRY_PROMISE =
  "Kairo relit chaque nuit les sites d'offres, garde les stages qui te correspondent et prépare tes candidatures. Rien ne part sans toi.";
export const ENTRY_STEPS = ["Connexion", "Abonnement", "Ton profil, en sept questions passables", "Tes premières offres notées"];

export const HEROES = ["a", "b", "c", "d"] as const;
export type Hero = (typeof HEROES)[number];

export function heroOf(value: string | null): Hero | null {
  return HEROES.includes(value as Hero) ? (value as Hero) : null;
}

export function stepOf(stage: EntryStage): number {
  return stage === "login" ? 0 : 1;
}
