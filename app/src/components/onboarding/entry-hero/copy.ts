export type EntryStage = "login" | "paywall";

export const ENTRY_TITLE = "Le bon stage, au bon moment.";
export const ENTRY_PROMISE =
  "Kairo relit chaque nuit les sites d'offres, garde les stages qui te correspondent et prépare tes candidatures. Rien ne part sans toi.";
export const ENTRY_STEPS = ["Connexion", "Abonnement", "Ton profil, en sept questions passables", "Tes premières offres notées"];

export const HEROES = ["e", "f", "g", "h"] as const;
export type Hero = (typeof HEROES)[number];

export function heroOf(value: string | null): Hero | null {
  return HEROES.includes(value as Hero) ? (value as Hero) : null;
}

export function stepOf(stage: EntryStage): number {
  return stage === "login" ? 0 : 1;
}

/** Les deux rendez-vous réels de la prod, en UTC (docs/CRONS.md : kairo-scan, kairo-digest). */
export const PASSES = {
  lecture: [6, 0],
  resume: [8, 15],
} as const satisfies Record<string, readonly [number, number]>;

/** Une heure UTC de la prod, en minutes de la journée de la personne (son fuseau, heure d'été comprise). */
export function localMinutes([h, m]: readonly [number, number], on = new Date()): number {
  const d = new Date(on);
  d.setUTCHours(h, m, 0, 0);
  return d.getHours() * 60 + d.getMinutes();
}

export function hhmm(minutes: number): string {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** La promesse, à l'heure exacte : la lecture tourne le matin (kairo-scan), pas « la nuit ». */
export const ENTRY_PROMISE_MATIN =
  "Chaque matin, Kairo lit les pages carrières à ta place, garde les stages qui te correspondent et prépare tes candidatures. Rien ne part sans toi.";
