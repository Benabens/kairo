/**
 * Les couleurs des e-mails : tokens sombres de l'app (`app/src/styles/tokens.css`) convertis en hex,
 * un client de messagerie ne lisant pas oklch. Direction « Nuit » (choix de Ben, 24/11/2026) :
 * l'e-mail est un morceau de l'app, toujours sombre. Contrastes mesurés (`render.test.ts`) :
 * tout texte ≥ 4,5:1 sur le fond où il est posé.
 */
export const C = {
  canvas: "#050507",
  app: "#0c0d10",
  panel: "#111316",
  line: "#23252a",
  ink: "#eff0f3",
  ink2: "#b8bac0",
  ink3: "#8b8d95",
  accentBright: "#90a3ff",
  accentSolid: "#4a55cb",
  accentInk: "#f9fbff",
  warn: "#ecad59",
  hi: "#54c57a",
  mid: "#6aaaea",
  low: "#eaae57",
  min: "#ef6567",
} as const;

export type Tier = "hi" | "mid" | "low" | "min";

/** Même seuils que l'app (`scoreColorVar`). */
export function tierOf(score: number): Tier {
  return score >= 90 ? "hi" : score >= 75 ? "mid" : score >= 55 ? "low" : "min";
}

/** Fond teinté d'une pastille de note : la couleur du palier à 14 % sur le fond de la carte. */
export function tint(hex: string, alpha = 0.14, under: string = C.app): string {
  const rgb = (h: string) => [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16));
  const [a, b] = [rgb(hex), rgb(under)];
  return `#${a.map((v, i) => Math.round(v * alpha + (b[i] as number) * (1 - alpha)).toString(16).padStart(2, "0")).join("")}`;
}

/** Outfit là où le client l'accepte (Apple Mail, iOS), sinon la police du système. */
export const FONT = "Outfit, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Helvetica Neue', Helvetica, Arial, sans-serif";

/** Le logo : verrouillage v9 en PNG 3x, servi par l'app (le middleware laisse passer `/logo/`). */
export const LOGO = { src: "https://app.kairocareer.app/logo/email/kairo-lockup-v1.png", width: 96, height: 27 } as const;

export const APP = "https://app.kairocareer.app";
export const EDITOR_LINE = "Kairo, édité par Benabens";
