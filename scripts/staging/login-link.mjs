#!/usr/bin/env node
// Lien de connexion à la preview de STAGING pour une adresse, SANS envoyer d'e-mail : l'API Admin de
// Supabase (clé service de staging) génère le jeton, l'app le consomme par /auth/confirm (bouton) puis
// /auth/verify. Une adresse inconnue crée le compte (inscriptions ouvertes sur staging).
//   set -a; source ~/.config/kairo/staging-app.env; set +a
//   node scripts/staging/login-link.mjs moi+essai@example.com [https://autre-adresse]
// Garde-fou : refuse toute base autre que staging (jamais la prod).
const STAGING = process.env.KAIRO_STAGING_REF ?? "zuhndkoyaukaycmezzir";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const [email, site = "https://kairocareer-staging.vercel.app"] = process.argv.slice(2);
if (!url.includes(STAGING)) {
  console.error("REFUS : NEXT_PUBLIC_SUPABASE_URL n'est pas la base de staging.");
  process.exit(2);
}
if (!key || !email) {
  console.error("usage : node scripts/staging/login-link.mjs <adresse> [site]  (env de ~/.config/kairo/staging-app.env)");
  process.exit(2);
}
const r = await fetch(`${url}/auth/v1/admin/generate_link`, {
  method: "POST",
  headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
  body: JSON.stringify({ type: "magiclink", email }),
});
const body = await r.json().catch(() => ({}));
const hash = body.hashed_token ?? body.properties?.hashed_token;
if (!r.ok || !hash) {
  console.error(`échec (HTTP ${r.status}) : ${body.msg ?? body.message ?? "réponse sans jeton"}`);
  process.exit(1);
}
console.log(`${site}/auth/confirm?token_hash=${encodeURIComponent(hash)}&type=magiclink`);
