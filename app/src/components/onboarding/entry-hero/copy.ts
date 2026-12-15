export type EntryStage = "login" | "paywall";

export const ENTRY_TITLE = ["Le bon stage,", "au bon moment."] as const;
export const ENTRY_STEPS = ["Connexion", "Abonnement", "Ton profil, en sept questions passables", "Tes premières offres notées"];

export function stepOf(stage: EntryStage): number {
  return stage === "login" ? 0 : 1;
}
