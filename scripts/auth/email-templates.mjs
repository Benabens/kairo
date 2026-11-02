#!/usr/bin/env node
// Gabarits d'e-mail de Supabase Auth (lien de connexion, inscription, invitation) : lien vers la page
// à bouton `/auth/confirm` ET code de repli à 6 chiffres (docs/lien-scanner/RAPPORT.md).
// Source : supabase/templates/*.html. Posés par la Management API, jamais à la main dans la console.
//
//   SUPABASE_ACCESS_TOKEN=… node scripts/auth/email-templates.mjs               lecture seule : état, écart
//   SUPABASE_ACCESS_TOKEN=… node scripts/auth/email-templates.mjs --apply       copie de l'existant, puis pose
//   SUPABASE_ACCESS_TOKEN=… node scripts/auth/email-templates.mjs --restore <copie.json>
//
// Jeton personnel Supabase (https://supabase.com/dashboard/account/tokens), jamais écrit nulle part.
// Projet : SUPABASE_PROJECT_REF, sinon celui de Kairo. La lecture affiche aussi ce qui règle le
// retour des liens et de Google (Site URL, Redirect URLs, Google activé) : rien de secret.
import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REF = process.env.SUPABASE_PROJECT_REF?.trim() || "ealoldcwufvzytyhonpi";
const TOKEN = process.env.SUPABASE_ACCESS_TOKEN?.trim();
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const API = `https://api.supabase.com/v1/projects/${REF}/config/auth`;

/** Gabarit → champs de la Management API, objet, type porté par le lien. */
export const TEMPLATES = [
  { file: "magic_link.html", key: "magic_link", subject: "Ton lien et ton code pour entrer dans Kairo", type: "email", code: true },
  { file: "confirmation.html", key: "confirmation", subject: "Ton lien et ton code pour créer ton compte Kairo", type: "email", code: true },
  { file: "invite.html", key: "invite", subject: "Ton invitation à entrer dans Kairo", type: "invite", code: false },
];
const OTP_LENGTH = 6; // l'e-mail annonce « 6 chiffres » ; l'app accepte 6 à 10 (lib/auth-link.ts)

/** Ce qu'un gabarit doit tenir : la page à bouton, jamais le `/verify` de Supabase (consommé au GET). */
export function templateProblems(html, { type, code }) {
  const problems = [];
  if (!html) return ["vide"];
  if (!html.includes(`{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=${type}`)) problems.push("lien hors de /auth/confirm?token_hash=…");
  if (html.includes("ConfirmationURL")) problems.push("{{ .ConfirmationURL }} (lien consommé par un antivirus)");
  if (code && !html.includes("{{ .Token }}")) problems.push("pas de code {{ .Token }}");
  return problems;
}

function desired() {
  const body = { mailer_otp_length: OTP_LENGTH };
  for (const t of TEMPLATES) {
    body[`mailer_subjects_${t.key}`] = t.subject;
    body[`mailer_templates_${t.key}_content`] = readFileSync(join(ROOT, "supabase", "templates", t.file), "utf8");
  }
  return body;
}

async function call(method, body) {
  const res = await fetch(API, {
    method,
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} config/auth : ${res.status} ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

function report(config) {
  const site = String(config.site_url ?? "");
  const allow = String(config.uri_allow_list ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  console.log(`Projet ${REF}`);
  console.log(`  Site URL : ${site || "(vide)"}`);
  console.log(`  Redirect URLs (${allow.length}) :`);
  for (const u of allow) console.log(`    - ${u}`);
  for (const path of ["/auth/confirm", "/auth/callback"]) {
    const ok = allow.some((u) => u === `${site}${path}` || u === `${site}${path}/**` || u === `${site}/**`);
    console.log(`  ${ok ? "ok " : "MANQUE"} ${site}${path} dans les Redirect URLs`);
  }
  console.log(`  Google activé : ${config.external_google_enabled === true ? "oui" : "non"}`);
  console.log(`  Code : ${config.mailer_otp_length ?? "?"} chiffres, valable ${config.mailer_otp_exp ?? "?"} s (voulu : ${OTP_LENGTH})`);
  let clean = config.mailer_otp_length === OTP_LENGTH;
  for (const t of TEMPLATES) {
    const html = config[`mailer_templates_${t.key}_content`] ?? "";
    const problems = templateProblems(html, t);
    const same = html === readFileSync(join(ROOT, "supabase", "templates", t.file), "utf8") && config[`mailer_subjects_${t.key}`] === t.subject;
    clean &&= same;
    console.log(`  Gabarit ${t.key} : ${problems.length ? `À CORRIGER (${problems.join(" ; ")})` : "forme sûre"}${same ? ", identique au dépôt" : ", différent du dépôt"}`);
  }
  return clean;
}

async function main() {
  const args = process.argv.slice(2);
  for (const t of TEMPLATES) {
    const problems = templateProblems(readFileSync(join(ROOT, "supabase", "templates", t.file), "utf8"), t);
    if (problems.length) throw new Error(`supabase/templates/${t.file} : ${problems.join(" ; ")}`);
  }
  if (!TOKEN) throw new Error("SUPABASE_ACCESS_TOKEN manquant (jeton personnel Supabase, jamais écrit dans le dépôt)");

  const current = await call("GET");
  if (args[0] === "--restore") {
    if (!args[1]) throw new Error("--restore <copie.json>");
    const saved = JSON.parse(readFileSync(args[1], "utf8"));
    await call("PATCH", saved);
    console.log(`Rétabli depuis ${args[1]}.`);
    report(await call("GET"));
    return;
  }
  if (args[0] !== "--apply") {
    const clean = report(current);
    console.log(clean ? "\nRien à faire." : "\nÀ poser : relancer avec --apply.");
    return;
  }

  const body = desired();
  const backup = Object.fromEntries(Object.keys(body).map((k) => [k, current[k] ?? null]));
  const file = join(homedir(), `kairo-auth-templates-${REF}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  writeFileSync(file, JSON.stringify(backup, null, 2));
  console.log(`Copie de l'existant : ${file} (rétablir : --restore ${file})`);
  await call("PATCH", body);
  const after = await call("GET");
  const clean = report(after);
  if (!clean) throw new Error("après la pose, la configuration ne correspond pas au dépôt");
  console.log("\nPosé et relu.");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((err) => {
    console.error(`Échec : ${err.message}`);
    process.exit(1);
  });
}
