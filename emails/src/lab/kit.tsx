/**
 * Coquille commune : <head> (schéma de couleurs, Outfit avec repli système, styles du mode sombre
 * et du mobile), texte d'aperçu, conteneur 560 px. Chaque direction y passe ses styles.
 * Les couleurs sont les tokens de l'app (app/src/styles/tokens.css) convertis en hex : un client
 * de messagerie ne lit pas oklch.
 */
import { Body, Head, Html, Preview } from "@react-email/components";
import type { CSSProperties, ReactNode } from "react";

export const T = {
  dark: {
    canvas: "#050507", app: "#0c0d10", panel: "#111316", card: "#17181d", line: "#23252a", lineStrong: "#33353c",
    ink: "#eff0f3", ink2: "#b8bac0", ink3: "#8b8d95",
    accent: "#7688f0", accentBright: "#90a3ff", accentSolid: "#4a55cb", accentInk: "#f9fbff",
    hi: "#54c57a", mid: "#6aaaea", low: "#eaae57", min: "#ef6567", warn: "#ecad59",
  },
  light: {
    canvas: "#f2f2f4", app: "#ffffff", inset: "#f6f6f8", line: "#e6e6e9", lineStrong: "#d0d0d5",
    ink: "#15151d", ink2: "#3f3f47", ink3: "#5f5f68",
    accent: "#444ebb", accentBright: "#3a42ae", accentSolid: "#4852c7", accentInk: "#ffffff",
    hi: "#007834", mid: "#1666aa", low: "#a16200", min: "#c51d28", warn: "#b14d00",
  },
} as const;

/** Pile de polices : Outfit (chargée là où le client l'accepte), puis le système. */
export const FONT = "Outfit, -apple-system, BlinkMacSystemFont, 'Helvetica Neue', Helvetica, Arial, sans-serif";

const OUTFIT = `@font-face{font-family:'Outfit';font-style:normal;font-weight:400 600;font-display:swap;src:url(https://fonts.gstatic.com/s/outfit/v15/QGYvz_MVcBeNP4NJtEtqUYLknw.woff2) format('woff2');}`;

/** Règles de base : remise à zéro des clients, liens, mobile (≤ 600 px). */
const BASE = `
body,table,td,a{-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%}
table,td{mso-table-lspace:0;mso-table-rspace:0;border-collapse:collapse}
img{border:0;outline:none;text-decoration:none;-ms-interpolation-mode:bicubic}
a{text-decoration:none}
a.u{text-decoration:underline;text-underline-offset:2px}
.dk{display:none;max-height:0;overflow:hidden}
@media (max-width:600px){
  .px{padding-left:20px!important;padding-right:20px!important}
  .h1{font-size:24px!important;line-height:30px!important}
  .stack{display:block!important;width:100%!important}
  .btn a{display:block!important;text-align:center!important}
}`;

export type Asset = (name: string) => string;

export function Shell(props: {
  preheader: string;
  scheme: "light dark" | "dark";
  bodyStyle: CSSProperties;
  css: string; // styles propres à la direction (mode sombre compris)
  children: ReactNode;
}) {
  return (
    <Html lang="fr" dir="ltr">
      <Head>
        <meta name="color-scheme" content={props.scheme} />
        <meta name="supported-color-schemes" content={props.scheme} />
        <meta name="x-apple-disable-message-reformatting" />
        <meta name="format-detection" content="telephone=no,address=no,email=no,date=no" />
        <style>{OUTFIT + BASE + props.css}</style>
      </Head>
      <Preview>{props.preheader}</Preview>
      <Body style={{ margin: 0, padding: 0, fontFamily: FONT, WebkitFontSmoothing: "antialiased", ...props.bodyStyle }}>
        {props.children}
      </Body>
    </Html>
  );
}

/** Bouton « bulletproof » : un lien dans une cellule, cible ≥ 44 px, lisible sans images ni styles. */
export function Btn(props: { href: string; label: string; bg: string; fg: string; radius: number; full?: boolean; cls?: string }) {
  return (
    <table role="presentation" cellPadding={0} cellSpacing={0} border={0} className="btn" style={{ width: props.full ? "100%" : undefined }}>
      <tbody>
        <tr>
          <td className={props.cls} style={{ borderRadius: props.radius, background: props.bg }}>
            <a
              href={props.href}
              className={props.cls}
              style={{
                display: "inline-block", padding: "13px 22px", minWidth: props.full ? undefined : 0, width: props.full ? "100%" : undefined,
                boxSizing: "border-box", textAlign: "center", fontFamily: FONT, fontSize: 15, lineHeight: "20px", fontWeight: 600,
                color: props.fg, background: props.bg, borderRadius: props.radius, textDecoration: "none",
              }}
            >
              {props.label}
            </a>
          </td>
        </tr>
      </tbody>
    </table>
  );
}

/** Tableau de mise en page sans rôle sémantique. */
export function T1(props: { children: ReactNode; style?: CSSProperties; className?: string; width?: string | number; align?: "center" | "left" }) {
  return (
    <table role="presentation" cellPadding={0} cellSpacing={0} border={0} width={props.width ?? "100%"} align={props.align} className={props.className} style={props.style}>
      <tbody>{props.children}</tbody>
    </table>
  );
}

/** Image visible dans un seul mode (clair / sombre) : le sombre ne s'affiche que là où le client l'accepte. */
export function DualImg(props: { light: string; dark: string; alt: string; width: number; height: number }) {
  const s: CSSProperties = { display: "block", border: 0, width: props.width, height: props.height };
  return (
    <>
      <img src={props.light} alt={props.alt} width={props.width} height={props.height} className="lt" style={s} />
      {/* Masquée par défaut (Gmail, Outlook) : seul le mode sombre l'affiche. */}
      <div className="dk" style={{ display: "none", maxHeight: 0, overflow: "hidden" }}>
        <img src={props.dark} alt={props.alt} width={props.width} height={props.height} style={s} />
      </div>
    </>
  );
}

/**
 * Mode sombre d'une direction claire : `prefers-color-scheme` (Apple Mail, Outlook macOS/iOS, Hey…)
 * et attributs d'Outlook.com / Outlook app (`data-ogsc` texte, `data-ogsb` fond). Gmail n'en lit aucun :
 * son app inverse elle-même (simulée dans le labo).
 * `rules` : [classe, déclarations, "fg" | "bg"].
 */
export function darkCss(rules: [string, string, "fg" | "bg"][]): string {
  const imp = (d: string) => d.split(";").map((x) => x.trim()).filter(Boolean).map((x) => `${x}!important`).join(";");
  const media = rules.map(([c, d]) => `.${c}{${imp(d)}}`).join("");
  const ogs = rules.map(([c, d, k]) => `[data-og${k === "fg" ? "sc" : "sb"}] .${c}{${imp(d)}}`).join("");
  const swap = ".lt{display:none!important}.dk{display:block!important;max-height:none!important;overflow:visible!important}";
  return `@media (prefers-color-scheme:dark){${media}${swap}}${ogs}[data-ogsc] .lt{display:none!important}[data-ogsc] .dk{display:block!important;max-height:none!important;overflow:visible!important}`;
}
