/**
 * Envoie les 6 e-mails du labo (3 directions × alerte + connexion) par Resend, à KAIRO_ALERT_TO,
 * objets préfixés « [labo] ». Logos en images en ligne (cid:) : le PNG n'est pas encore en ligne sur
 * app.kairocareer.app (étape 2). Clé d'idempotence par e-mail : relancer ne renvoie rien pendant 24 h.
 * Les secrets viennent de l'environnement (Bitwarden) et ne sont jamais affichés :
 *
 *   bwsr kairo -- npx tsx src/lab/send.ts            # envoi réel
 *   npx tsx src/lab/send.ts --dry                     # ce qui partirait, sans rien envoyer
 */
import { readFileSync } from "node:fs";
import { DIRECTIONS, renderDirection, type DirKey } from "./build";

const ASSETS = new URL("../../../mockups/emails/assets/", import.meta.url);
const FROM = { alerte: "Kairo <kairo@kairocareer.app>", connexion: "Kairo <connexion@kairocareer.app>" } as const;
const dry = process.argv.includes("--dry");
const key = process.env.RESEND_API_KEY;
const to = process.env.KAIRO_ALERT_TO;
if (!dry && !(key && to)) {
  console.error("RESEND_API_KEY / KAIRO_ALERT_TO absents : lancer par `bwsr kairo -- …` (rien n'a été envoyé).");
  process.exit(1);
}

let sent = 0;
for (const dir of Object.keys(DIRECTIONS) as DirKey[]) {
  for (const mail of ["alerte", "connexion"] as const) {
    const used = new Set<string>();
    const r = await renderDirection(dir, mail, (n) => (used.add(n), `cid:${n}`));
    const subject = `[labo] ${DIRECTIONS[dir].name} · ${r.subject}`;
    const attachments = [...used].map((n) => ({
      filename: `${n}.png`,
      content: readFileSync(new URL(`${n}.png`, ASSETS)).toString("base64"),
      content_id: n,
      content_type: "image/png",
    }));
    if (dry) {
      console.log(`${FROM[mail]} · ${subject} · ${Buffer.byteLength(r.html)} o · images ${[...used].join(", ")}`);
      continue;
    }
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
        "idempotency-key": `labo-emails-v1-${dir}-${mail}`,
      },
      body: JSON.stringify({ from: FROM[mail], to: [to], subject, html: r.html, text: r.text, attachments }),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
    console.log(`${res.ok ? "envoyé" : `refusé (${res.status} ${body.name ?? ""} ${body.message ?? ""})`} · ${subject}`);
    if (res.ok) sent += 1;
  }
}
if (!dry) console.log(`${sent} e-mail(s) envoyé(s).`);
