/**
 * Le gabarit commun « Nuit » et ses blocs. Une carte sombre de 560 px au plus sur la nuit de l'app :
 * le logo, un titre, UNE phrase « pourquoi », une action, le détail, un pied court.
 *
 * Tenue dans les clients (vérifiée à l'envoi, `docs/plans/emails-v2.md`) :
 * - Apple Mail, Outlook, iOS : `color-scheme: dark` seul, rien n'est inversé.
 * - App Gmail (iPhone, Android) : elle inverse les couleurs d'un e-mail, même sombre, mais jamais une
 *   image de fond. Chaque fond est donc doublé d'un dégradé d'une seule couleur (`bg`), et chaque
 *   texte passe par `Ink` : deux calques en mélange (écran, différence) qui, sous `u + .body`
 *   (Gmail seulement), remettent le texte inversé à sa couleur. Partout ailleurs ils ne font rien.
 * - Outlook de bureau : `bgcolor` en attribut, tableaux de mise en page, aucune media query requise
 *   (la colonne est fluide ; la requête ≤ 600 px ne fait que resserrer les marges).
 */
import { Body, Head, Html, Preview } from "@react-email/components";
import type { CSSProperties, ReactNode } from "react";
import { C, EDITOR_LINE, FONT, LOGO } from "./tokens";

/** Un fond qui tient dans l'app Gmail : la couleur, et la même en image. */
export function bg(color: string): CSSProperties {
  return { backgroundColor: color, backgroundImage: `linear-gradient(${color},${color})` };
}

/** L'attribut `bgcolor` (Outlook de bureau), absent des types de React. */
export function bgAttr(color: string): object {
  return { bgcolor: color };
}

const OUTFIT =
  "@font-face{font-family:'Outfit';font-style:normal;font-weight:400 600;font-display:swap;src:url(https://fonts.gstatic.com/s/outfit/v15/QGYvz_MVcBeNP4NJtEtqUYLknw.woff2) format('woff2');}";

export const CSS = `${OUTFIT}
:root{color-scheme:dark;supported-color-schemes:dark}
body,table,td,a{-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%}
table,td{mso-table-lspace:0;mso-table-rspace:0;border-collapse:collapse}
img{border:0;outline:none;text-decoration:none;-ms-interpolation-mode:bicubic}
a{text-decoration:none}
a.u{text-decoration:underline;text-underline-offset:2px}
u + .body .gs{background:#000;mix-blend-mode:screen}
u + .body .gd{background:#000;mix-blend-mode:difference}
@media (max-width:600px){
.wrap{padding:12px 8px 28px!important}
.px{padding-left:20px!important;padding-right:20px!important}
.h1{font-size:24px!important;line-height:30px!important}
.btn,.btn tbody,.btn tr,.btn td,.btn a{display:block!important;width:100%!important;box-sizing:border-box!important;text-align:center!important}
}`;

/** Le texte, tenu contre l'inversion de l'app Gmail (voir l'en-tête). */
export function Ink({ children }: { children: ReactNode }) {
  return (
    <span className="gs">
      <span className="gd">{children}</span>
    </span>
  );
}

/** Tableau de mise en page, sans rôle pour un lecteur d'écran. */
export function Table(props: { children: ReactNode; style?: CSSProperties; className?: string; width?: string | number; bgcolor?: string }) {
  const extra = props.bgcolor ? { bgcolor: props.bgcolor } : {};
  return (
    <table role="presentation" cellPadding={0} cellSpacing={0} border={0} width={props.width ?? "100%"} className={props.className} style={props.style} {...extra}>
      <tbody>{props.children}</tbody>
    </table>
  );
}

export function Shell(props: { preheader: string; aside?: string; children: ReactNode; footer: ReactNode }) {
  return (
    <Html lang="fr" dir="ltr">
      <Head>
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <meta name="color-scheme" content="dark" />
        <meta name="supported-color-schemes" content="dark" />
        <meta name="format-detection" content="telephone=no,address=no,email=no,date=no" />
        <style>{CSS}</style>
      </Head>
      <Preview>{props.preheader}</Preview>
      <Body className="body" style={{ margin: 0, padding: 0, ...bg(C.canvas), color: C.ink, fontFamily: FONT, WebkitFontSmoothing: "antialiased" }}>
        <Table bgcolor={C.canvas} style={bg(C.canvas)}>
          <tr>
            <td align="center" className="wrap" style={{ padding: "28px 12px 40px" }}>
              <Table width={560} style={{ maxWidth: 560, width: "100%" }}>
                <tr>
                  <td {...bgAttr(C.app)} style={{ ...bg(C.app), border: `1px solid ${C.line}`, borderRadius: 16 }}>
                    <Table>
                      <tr>
                        <td className="px" style={{ padding: "22px 28px 0" }}>
                          <Table>
                            <tr>
                              <td valign="middle">
                                <img
                                  src={LOGO.src}
                                  alt="Kairo"
                                  width={LOGO.width}
                                  height={LOGO.height}
                                  style={{ display: "block", border: 0, color: C.ink, fontFamily: FONT, fontSize: 18, fontWeight: 600 }}
                                />
                              </td>
                              {props.aside ? (
                                <td align="right" valign="middle" style={{ fontSize: 14, lineHeight: "20px", color: C.ink3 }}>
                                  <Ink>{props.aside}</Ink>
                                </td>
                              ) : null}
                            </tr>
                          </Table>
                        </td>
                      </tr>
                      {props.children}
                      <tr>
                        <td className="px" style={{ padding: "20px 28px 24px", borderTop: `1px solid ${C.line}`, fontSize: 13, lineHeight: "20px", color: C.ink3 }}>
                          {props.footer}
                          <br />
                          <Ink>{EDITOR_LINE}</Ink>
                        </td>
                      </tr>
                    </Table>
                  </td>
                </tr>
              </Table>
            </td>
          </tr>
        </Table>
      </Body>
    </Html>
  );
}

/** Titre de l'e-mail et sa phrase « pourquoi ». */
export function Heading({ title, why }: { title: string; why: string }) {
  return (
    <tr>
      <td className="px" style={{ padding: "26px 28px 0" }}>
        <h1 className="h1" style={{ margin: 0, fontFamily: FONT, fontSize: 26, lineHeight: "32px", fontWeight: 600, letterSpacing: "-0.01em", color: C.ink }}>
          <Ink>{title}</Ink>
        </h1>
        <p style={{ margin: "8px 0 0", fontSize: 16, lineHeight: "24px", color: C.ink2 }}>
          <Ink>{why}</Ink>
        </p>
      </td>
    </tr>
  );
}

export function Para({ children, top = 16, bottom = 0, small }: { children: ReactNode; top?: number; bottom?: number; small?: boolean }) {
  return (
    <tr>
      <td
        className="px"
        style={{ padding: `${top}px 28px ${bottom}px`, fontSize: small ? 14 : 15, lineHeight: small ? "21px" : "23px", color: small ? C.ink3 : C.ink2 }}
      >
        {children}
      </td>
    </tr>
  );
}

/** UNE action : un lien dans une cellule (lisible sans styles ni images), 44 px de haut, pleine largeur sur mobile. */
export function Button({ href, label, top = 22, bottom = 0 }: { href: string; label: string; top?: number; bottom?: number }) {
  return (
    <tr>
      <td className="px" style={{ padding: `${top}px 28px ${bottom}px` }}>
        <table role="presentation" cellPadding={0} cellSpacing={0} border={0} className="btn">
          <tbody>
            <tr>
              <td {...bgAttr(C.accentSolid)} style={{ ...bg(C.accentSolid), borderRadius: 999 }}>
                <a
                  href={href}
                  style={{
                    display: "inline-block",
                    padding: "12px 24px",
                    fontFamily: FONT,
                    fontSize: 16,
                    lineHeight: "20px",
                    fontWeight: 600,
                    color: C.accentInk,
                    ...bg(C.accentSolid),
                    borderRadius: 999,
                    textDecoration: "none",
                  }}
                >
                  <Ink>{label}</Ink>
                </a>
              </td>
            </tr>
          </tbody>
        </table>
      </td>
    </tr>
  );
}

/** Le code de connexion, en tête, chiffres collés (la sentinelle le relit : `sentinelle/src/mail.ts`). */
export function CodeBox({ code }: { code: string }) {
  return (
    <tr>
      <td className="px" style={{ padding: "20px 28px 0" }}>
        <Table>
          <tr>
            <td
              align="center"
              {...bgAttr(C.panel)}
              style={{
                ...bg(C.panel),
                border: `1px solid ${C.line}`,
                borderRadius: 12,
                padding: "18px 0",
                fontSize: 34,
                lineHeight: "40px",
                fontWeight: 600,
                letterSpacing: "0.18em",
                color: C.ink,
                fontVariantNumeric: "tabular-nums",
              }}
            >
              <Ink>{code}</Ink>
            </td>
          </tr>
        </Table>
      </td>
    </tr>
  );
}

/** Intitulé d'une section (« Clôture bientôt »), en casse normale : pas de petites capitales espacées. */
export function Label({ text, top = 24 }: { text: string; top?: number }) {
  return (
    <tr>
      <td className="px" style={{ padding: `${top}px 28px 0`, fontSize: 14, lineHeight: "20px", fontWeight: 600, color: C.ink2 }}>
        <Ink>{text}</Ink>
      </td>
    </tr>
  );
}

/** Une ligne d'offre : la note d'abord (pastille au palier), l'intitulé qui ouvre la fiche dans Kairo. */
export function OfferRow(p: {
  href: string;
  score: string;
  scoreFg: string;
  scoreBg: string;
  title: string;
  meta: string;
  closing: ReactNode;
  sentence: string;
  rule: string;
}) {
  return (
    <tr>
      <td className="px" style={{ padding: "0 28px" }}>
        <Table style={{ borderTop: p.rule }}>
          <tr>
            <td width={48} valign="top" style={{ padding: "16px 0", width: 48 }}>
              <span
                style={{
                  display: "inline-block",
                  minWidth: 36,
                  padding: "3px 0",
                  borderRadius: 999,
                  ...bg(p.scoreBg),
                  color: p.scoreFg,
                  fontSize: 15,
                  lineHeight: "20px",
                  fontWeight: 600,
                  textAlign: "center",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                <Ink>{p.score}</Ink>
              </span>
            </td>
            <td valign="top" style={{ padding: "15px 0 16px" }}>
              <a href={p.href} style={{ color: C.ink, fontSize: 16, lineHeight: "22px", fontWeight: 500, textDecoration: "none" }}>
                <Ink>{p.title}</Ink>
              </a>
              <div style={{ fontSize: 14, lineHeight: "20px", color: C.ink3, marginTop: 2 }}>
                <Ink>{p.meta}</Ink>
                {p.closing}
              </div>
              <div style={{ fontSize: 15, lineHeight: "22px", color: C.ink2, marginTop: 6 }}>
                <Ink>{p.sentence}</Ink>
              </div>
            </td>
          </tr>
        </Table>
      </td>
    </tr>
  );
}

/** L'échéance d'une offre, à la suite du lieu, dans la teinte d'urgence. */
export function Closing({ text }: { text: string }) {
  return (
    <span style={{ color: C.warn, fontWeight: 500 }}>
      <Ink>{` · ${text}`}</Ink>
    </span>
  );
}

/** Lignes « intitulé : valeur » d'un reçu. */
export function Facts({ rows }: { rows: Array<[string, string]> }) {
  return (
    <tr>
      <td className="px" style={{ padding: "20px 28px 0" }}>
        <Table bgcolor={C.panel} style={{ ...bg(C.panel), border: `1px solid ${C.line}`, borderRadius: 12 }}>
          {rows.map(([k, v], i) => (
            <tr key={k}>
              <td style={{ padding: "12px 16px", borderTop: i ? `1px solid ${C.line}` : "none", fontSize: 15, lineHeight: "22px", color: C.ink3 }}>
                <Ink>{k}</Ink>
              </td>
              <td align="right" style={{ padding: "12px 16px", borderTop: i ? `1px solid ${C.line}` : "none", fontSize: 15, lineHeight: "22px", color: C.ink, fontWeight: 500 }}>
                <Ink>{v}</Ink>
              </td>
            </tr>
          ))}
        </Table>
      </td>
    </tr>
  );
}

/** Un élément d'un e-mail technique : l'étape en gras, puis ses lignes. */
export function Item({ label, lines, rule }: { label: string; lines: ReactNode; rule: string }) {
  return (
    <tr>
      <td className="px" style={{ padding: "0 28px" }}>
        <Table style={{ borderTop: rule }}>
          <tr>
            <td style={{ padding: "14px 0" }}>
              <div style={{ fontSize: 15, lineHeight: "22px", fontWeight: 600, color: C.ink }}>
                <Ink>{label}</Ink>
              </div>
              <div style={{ fontSize: 14, lineHeight: "21px", color: C.ink2, marginTop: 2 }}>{lines}</div>
            </td>
          </tr>
        </Table>
      </td>
    </tr>
  );
}

/** Lien de texte (pied, mentions), souligné : reconnaissable sans la couleur. */
export function TextLink({ href, children, color = C.ink2 }: { href: string; children: string; color?: string }) {
  return (
    <a className="u" href={href} style={{ color, textDecoration: "underline" }}>
      <Ink>{children}</Ink>
    </a>
  );
}

export const RULE = `1px solid ${C.line}`;
