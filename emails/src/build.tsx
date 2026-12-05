/**
 * Génère, versionnés, les gabarits des 9 e-mails pour chaque code qui envoie (`npm run build`) ;
 * `--check` échoue si un fichier généré n'est plus à jour : à lancer avant chaque commit qui touche
 * `emails/` (aucune CI GitHub ne le rejoue au 24/11/2026 : CI · App est désactivée à la main).
 *
 * Contrat des emplacements, le même partout : `{{nom}}` est remplacé par la valeur échappée pour le
 * HTML, `{{nom_html}}` par du HTML déjà rendu (un fragment). Un emplacement inconnu est une erreur.
 * Les variables Go de Supabase (`{{ .Token }}`) ne sont pas des emplacements : Supabase les remplit.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { render } from "@react-email/render";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ACCOUNT, type AccountKey, AUTH, type AuthKey, DIGEST, GMAIL, OPS, RECEIPT } from "./copy";
import { CSS } from "./kit";
import {
  AccountMail,
  AuthMail,
  ButtonRow,
  DigestClosing,
  DigestLabel,
  DigestMail,
  DigestMore,
  DigestOffer,
  GmailMail,
  OpsItem,
  OpsLine,
  OpsLink,
  OpsMail,
  OpsPara,
  ReceiptMail,
} from "./mails";
import { C, tint } from "./tokens";

const ROOT = new URL("../../", import.meta.url);
const HEADER = "Généré par emails/src/build.tsx (npm run build dans emails/) : ne pas modifier à la main.";

/** Les marqueurs `Slot` deviennent leur emplacement `{{<nom>_html}}`. */
function slots(html: string): string {
  return html.replace(/<(tr|span) data-slot="(\w+)"><\/\1>/g, (_, _tag, name) => `{{${name}_html}}`);
}

async function page(el: ReactElement): Promise<string> {
  return `${slots(await render(el, { pretty: true })).trimEnd()}\n`;
}

function fragment(el: ReactElement): string {
  return slots(renderToStaticMarkup(el));
}

/** Gabarit Supabase : `&` nu dans le lien (le test `auth-link.test.mts` le relit tel quel), un commentaire en tête. */
async function supabase(k: AuthKey): Promise<string> {
  const html = await page(<AuthMail k={k} />);
  const fixed = html.replace("{{ .TokenHash }}&amp;type=", "{{ .TokenHash }}&type=");
  return fixed.replace(/^(<!DOCTYPE[^>]*>)/, `$1\n<!-- ${HEADER} -->`);
}

const TIERS = Object.fromEntries(
  (["hi", "mid", "low", "min"] as const).map((t) => [t, { fg: C[t], bg: tint(C[t]) }]),
);

function ts(entries: Record<string, unknown>): string {
  const body = Object.entries(entries)
    .map(([k, v]) => `export const ${k} = ${JSON.stringify(v, null, 2)} as const;`)
    .join("\n\n");
  return `// ${HEADER}\n\n${body}\n`;
}

/** Gabarit de l'alerte de la sauvegarde : un corps JSON prêt pour Resend, rempli par `sed` (l'image n'a ni Python ni jq). */
function backupJson(html: string): string {
  const fill = (s: string) =>
    s
      .replaceAll("{{preheader}}", "La sauvegarde de la nuit n'a pas abouti : étape « __STAGE__ ».")
      .replaceAll("{{aside}}", "")
      .replaceAll("{{title}}", "La sauvegarde de la nuit a échoué")
      .replaceAll("{{why}}", "La base n'a pas été sauvegardée cette nuit : la passe s'est arrêtée à l'étape « __STAGE__ ».")
      .replaceAll(
        "{{note}}",
        "La sauvegarde de la veille reste la dernière bonne. La passe suivante repart toute seule cette nuit (docs/BACKUP.md).",
      );
  const body = fill(html)
    .replace("{{body_html}}", "")
    .replace("{{button_html}}", fragmentButton("Ouvrir les journaux Railway", RAILWAY));
  if (/\{\{\w+\}\}/.test(body)) throw new Error("backup : emplacement non rempli");
  return `${JSON.stringify(
    {
      from: "__FROM__",
      to: ["__TO__"],
      subject: "Échec : sauvegarde de la nuit",
      html: body,
      text:
        "La sauvegarde de la nuit a échoué\n\nLa base n'a pas été sauvegardée cette nuit : la passe s'est arrêtée à l'étape « __STAGE__ ».\n" +
        "La sauvegarde de la veille reste la dernière bonne. La passe suivante repart toute seule cette nuit (docs/BACKUP.md).\n\n" +
        `Ouvrir les journaux Railway : ${RAILWAY}\n\n${OPS.footer}\n`,
    },
    null,
    1,
  )}\n`;
}

const RAILWAY = "https://railway.com/project/048a0378-e586-4674-bb07-f25b156f9c88";
const BUTTON = fragment(<ButtonRow />);
function fragmentButton(label: string, href: string): string {
  return BUTTON.replace("{{label}}", label).replace("{{href}}", href);
}

/** `paymentFailed` → `PAYMENT_FAILED_HTML` : une constante par e-mail du compte dans templates.gen.ts. */
export const accountConst = (k: string) => `${k.replace(/[A-Z]/g, (c) => `_${c}`).toUpperCase()}_HTML`;

export async function outputs(): Promise<Record<string, string>> {
  const ops = await page(<OpsMail />);
  const opsFragments = {
    item: fragment(<OpsItem />),
    line: fragment(<OpsLine />),
    link: fragment(<OpsLink />),
    para: fragment(<OpsPara />),
    button: BUTTON,
  };
  const out: Record<string, string> = {};
  for (const k of Object.keys(AUTH) as AuthKey[]) out[`supabase/templates/${AUTH[k].file}`] = await supabase(k);

  out["app/src/lib/mail/templates.gen.ts"] = ts({
    RECEIPT_HTML: await page(<ReceiptMail />),
    RECEIPT_COPY: RECEIPT,
    ...Object.fromEntries(
      await Promise.all((Object.keys(ACCOUNT) as AccountKey[]).map(async (k) => [accountConst(k), await page(<AccountMail k={k} />)])),
    ),
    ACCOUNT_COPY: ACCOUNT,
  });

  out["sentinelle/src/templates.gen.ts"] = ts({ OPS_HTML: ops, OPS_FRAGMENTS: opsFragments, OPS_COPY: { ...OPS, railway: RAILWAY } });

  const dir = "scraper/notify/templates";
  out[`${dir}/digest.html`] = await page(<DigestMail />);
  out[`${dir}/digest_label.html`] = `${fragment(<DigestLabel />)}\n`;
  out[`${dir}/digest_offer.html`] = `${fragment(<DigestOffer />)}\n`;
  out[`${dir}/digest_closing.html`] = `${fragment(<DigestClosing />)}\n`;
  out[`${dir}/digest_more.html`] = `${fragment(<DigestMore />)}\n`;
  out[`${dir}/gmail.html`] = await page(<GmailMail />);
  out[`${dir}/ops.html`] = ops;
  for (const [name, html] of Object.entries(opsFragments)) out[`${dir}/ops_${name}.html`] = `${html}\n`;
  out[`${dir}/copy.json`] = `${JSON.stringify({ _: HEADER, digest: DIGEST, gmail: GMAIL, ops: { ...OPS, railway: RAILWAY }, tiers: TIERS }, null, 2)}\n`;

  out["scripts/backup/alert.json"] = backupJson(ops);
  return out;
}

/** Le gabarit de mise en page commun, pour qui veut le relire (tests de rendu). */
export { CSS };

async function main() {
  const check = process.argv.includes("--check");
  const stale: string[] = [];
  for (const [rel, content] of Object.entries(await outputs())) {
    const path = new URL(rel, ROOT).pathname;
    let current: string | null = null;
    try {
      current = readFileSync(path, "utf8");
    } catch {}
    if (current === content) continue;
    if (check) stale.push(rel);
    else {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, content);
      console.log(`écrit ${rel}`);
    }
  }
  if (stale.length) {
    console.error(`Gabarits d'e-mail à régénérer (cd emails && npm run build) :\n  ${stale.join("\n  ")}`);
    process.exit(1);
  }
  if (check) console.log("Gabarits d'e-mail à jour.");
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
