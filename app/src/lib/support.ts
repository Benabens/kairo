/**
 * « Un souci, une idée ? » (chantier compte-legal, 05/12/2026) : le message d'une personne connectée,
 * envoyé à CONTACT_EMAIL avec ce qu'il faut pour comprendre vite — la page (chemin de l'app, sans
 * paramètres : un lien de connexion ou un code n'y passe jamais), le compte et le navigateur.
 * Répondre à l'e-mail répond à la personne (`replyTo`). Pur : la route l'envoie (`/api/support`).
 */
import type { Mail } from "./billing-mail";

export const SUPPORT_MAX = 5000;
/** Le début du sujet de chaque message (suivi de « — <adresse> ») : l'administration filtre Gmail dessus. */
export const SUPPORT_SUBJECT = "Un souci, une idée ?";

export interface SupportInput {
  message: unknown;
  page: unknown;
  email: string;
  userId: string;
  userAgent: string | null;
  now?: Date;
}

export type SupportOutcome = { ok: true; mail: Mail; replyTo: string | null } | { ok: false; error: string };

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const oneLine = (s: string) => s.replace(/[\r\n\t]+/g, " ").trim();
const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

/** Un chemin de l'app (`/…`), sans requête ; l'ancre reste (elle dit la section). */
function appPath(raw: unknown): string {
  if (typeof raw !== "string" || !raw.startsWith("/") || raw.startsWith("//")) return "(inconnue)";
  const url = new URL(raw, "https://app.invalid");
  return oneLine(`${url.pathname}${url.hash}`).slice(0, 300);
}

export function supportMail(input: SupportInput): SupportOutcome {
  const message = typeof input.message === "string" ? input.message.trim() : "";
  if (!message) return { ok: false, error: "Écris ton message avant de l'envoyer." };
  if (message.length > SUPPORT_MAX) return { ok: false, error: "Ton message dépasse 5 000 caractères : raccourcis-le un peu." };

  const email = oneLine(input.email);
  const replyTo = EMAIL.test(input.email.trim()) ? input.email.trim() : null;
  const page = appPath(input.page);
  const browser = oneLine(input.userAgent ?? "(inconnu)").slice(0, 400);
  const when = (input.now ?? new Date()).toISOString().replace("T", " ").slice(0, 16) + " UTC";
  const rows: Array<[string, string]> = [
    ["Compte", `${email} (${input.userId})`],
    ["Page", page],
    ["Navigateur", browser],
    ["Envoyé", when],
  ];

  const subject = `${SUPPORT_SUBJECT} — ${email}`.slice(0, 160);
  const text = `${message}\n\n—\n${rows.map(([k, v]) => `${k} : ${v}`).join("\n")}\n`;
  const html =
    `<div style="font:14px/1.55 -apple-system,Segoe UI,sans-serif;color:#111">` +
    `<p style="white-space:pre-wrap;margin:0 0 18px">${escape(message)}</p>` +
    `<table style="border-collapse:collapse;font-size:12px;color:#555">` +
    rows.map(([k, v]) => `<tr><td style="padding:2px 12px 2px 0;vertical-align:top">${k}</td><td>${escape(v)}</td></tr>`).join("") +
    `</table></div>`;
  return { ok: true, mail: { subject, text, html }, replyTo };
}
