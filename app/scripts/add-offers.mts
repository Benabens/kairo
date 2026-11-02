/**
 * Ajouter des offres au Pipeline d'UN compte, par le chemin de l'ajout à la main de l'app.
 *
 *   cd app
 *   npx tsx scripts/add-offers.mts --fichier <offres.json> --compte <e-mail> [--colonne saved] [--essai] [--env-file .env.local]
 *
 * `offres.json` : [{ "title", "company", "location", "url", "space"? }] (espace `stages` par
 * défaut, sinon `jobs` ou `programmes`) — le titre, le lieu et
 * l'adresse que la personne taperait dans « Ajouter une offre ». Chaque offre passe par
 * `persistManualOpportunity` (lib/data.ts) : une annonce que le compte voit déjà (même adresse,
 * sinon mêmes titre, société et lieu) est réutilisée, sinon une offre PRIVÉE est créée ; une
 * offre déjà dans le Pipeline est refusée. `--colonne` : statut de la carte (défaut `saved`,
 * « Repéré »). `--essai` dit ce qui serait fait, n'écrit rien.
 *
 * Confidentialité : la clé service-role ne sert qu'à OUVRIR UNE SESSION du compte nommé (lien de
 * connexion généré puis échangé, aucun e-mail envoyé, comme `import-interviews.mts`) ; toutes les
 * écritures passent par CETTE session, sous la RLS. Rien n'est écrit pour un autre compte.
 *
 * Variables : NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY.
 */
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { APPLICATION_STATUS_LABELS, SPACE_IDS } from "../src/lib/constants.ts";
import { findOpportunityByUrl, persistManualOpportunity, type ManualOpportunityInput } from "../src/lib/data.ts";
import type { ApplicationStatus, Space } from "../src/lib/types.ts";

function arg(name: string): string | null {
  const at = process.argv.indexOf(name);
  return at >= 0 && process.argv[at + 1] && !process.argv[at + 1].startsWith("--") ? process.argv[at + 1] : null;
}
const flag = (name: string) => process.argv.includes(name);

function stop(message: string): never {
  console.error(`✗ ${message}`);
  process.exit(1);
}

const envFile = arg("--env-file");
if (envFile) process.loadEnvFile(envFile);
const file = arg("--fichier");
const email = arg("--compte")?.trim().toLowerCase() ?? null;
const status = (arg("--colonne") ?? "saved") as ApplicationStatus;
if (!file || !email) stop("Usage : --fichier <offres.json> --compte <e-mail> [--colonne saved] [--essai] [--env-file .env.local]");
if (!(status in APPLICATION_STATUS_LABELS)) stop(`Colonne inconnue : ${status}`);

type Row = { title?: unknown; company?: unknown; location?: unknown; url?: unknown; space?: unknown };
const rows = JSON.parse(await readFile(resolve(file), "utf8")) as Row[];
if (!Array.isArray(rows) || rows.length === 0) stop("Le fichier doit contenir une liste d'offres.");
const offers: ManualOpportunityInput[] = rows.map((row, i) => {
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const space = (SPACE_IDS as readonly string[]).includes(text(row.space)) ? (text(row.space) as Space) : "stages";
  const offer = { title: text(row.title), company: text(row.company), location: text(row.location), url: text(row.url), space, status };
  if (!offer.title || !offer.company || !offer.url.startsWith("https://")) stop(`Offre ${i + 1} incomplète (titre, société, adresse https).`);
  return offer;
});

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !anonKey || !serviceKey) stop("Variables manquantes : NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY (--env-file .env.local).");

// Le compte existe-t-il ? (jamais en créer un : un lien de connexion sur une adresse inconnue
// serait une inscription.) Puis une session à lui, sans e-mail.
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, serviceKey, options);
let found = false;
for (let page = 1; page <= 50 && !found; page++) {
  const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
  if (error) stop(`Comptes illisibles : ${error.message}`);
  found = data.users.some((u) => u.email?.toLowerCase() === email);
  if (data.users.length < 200) break;
}
if (!found) stop(`Aucun compte Kairo pour ${email}.`);
const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email });
const tokenHash = link?.properties?.hashed_token;
if (linkError || !tokenHash) stop(`Session refusée pour ${email} : ${linkError?.message ?? "réponse vide"}`);
const sb = createClient(url, anonKey, options);
const { data: verified, error: verifyError } = await sb.auth.verifyOtp({ type: "magiclink", token_hash: tokenHash });
if (verifyError || !verified?.session) stop(`Session refusée pour ${email} : ${verifyError?.message ?? "session absente"}`);

let failed = 0;
try {
  for (const offer of offers) {
    const label = `${offer.company} — ${offer.title}`;
    try {
      if (flag("--essai")) {
        const known = await findOpportunityByUrl(sb, offer.url);
        console.log(`· ${label} : ${known ? `annonce déjà vue (« ${known.title} », ${known.location})` : "nouvelle offre privée"}`);
        continue;
      }
      const result = await persistManualOpportunity(sb, offer);
      const where = result.existed ? `annonce réutilisée (« ${result.opportunity.title} »)` : "offre privée créée";
      console.log(`✓ ${label} : ${where} → ${status}`);
    } catch (err) {
      failed += 1;
      console.log(`✗ ${label} : ${err instanceof Error ? err.message : String(err)}`);
    }
  }
} finally {
  await sb.auth.signOut({ scope: "local" }); // local : ne révoque que la session du script (global déconnecterait le MCP, le navigateur, l'extension)
}
if (failed) process.exitCode = 1;
