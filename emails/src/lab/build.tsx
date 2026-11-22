/**
 * Rend les e-mails du labo dans mockups/emails/out/ :
 *   <direction>-<email>.html       tel quel (Gmail clair, iPhone en clair)
 *   <direction>-<email>.dark.html  le mode sombre forcé (ce que voit un client qui suit le système)
 *   <direction>-<email>.txt        la version texte
 *   meta.json                      objets, textes d'aperçu, tailles
 * « Actuel » : l'alerte rendue par le VRAI `build_email` de scraper/alerts.py, et le gabarit Supabase
 * `magic_link.html` d'aujourd'hui, sur les mêmes données.
 *
 *   npm run lab:build
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { render } from "@react-email/render";
import type { ReactElement } from "react";
import { OFFERS, SAMPLE_CODE, THRESHOLD, APP } from "./data";
import { FicheDigest, FicheLogin } from "./directions/fiche";
import { LettreDigest, LettreLogin } from "./directions/lettre";
import { NuitDigest, NuitLogin } from "./directions/nuit";
import type { Asset } from "./kit";
import { digest, digestText, login, loginText, type SubjectStyle } from "./model";

const ROOT = new URL("../../../", import.meta.url);
const OUT = new URL("mockups/emails/out/", ROOT);
mkdirSync(OUT, { recursive: true });

const labAsset: Asset = (n) => `../assets/${n}.png`;

export const DIRECTIONS = {
  nuit: { name: "Nuit", Digest: NuitDigest, Login: NuitLogin },
  lettre: { name: "Lettre", Digest: LettreDigest, Login: LettreLogin },
  fiche: { name: "Fiche", Digest: FicheDigest, Login: FicheLogin },
} as const;
export type DirKey = keyof typeof DIRECTIONS;

/** Le mode sombre « forcé » : la requête média devient vraie partout. */
export const forceDark = (html: string) =>
  html.replaceAll("@media (prefers-color-scheme:dark){", "@media all{");

export async function renderDirection(key: DirKey, mail: "alerte" | "connexion", asset: Asset, lab = true, style: SubjectStyle = "best") {
  const D = DIRECTIONS[key];
  if (mail === "alerte") {
    const d = digest(style);
    const el = (<D.Digest d={d} asset={asset} lab={lab} />) as ReactElement;
    return { subject: d.subject, preheader: d.preheader, html: await render(el), text: digestText(d, lab) };
  }
  const l = login();
  const el = (<D.Login l={l} asset={asset} lab={lab} />) as ReactElement;
  return { subject: l.subject, preheader: l.preheader, html: await render(el), text: loginText(l, lab) };
}

/** L'alerte d'aujourd'hui, par le code Python en place (aucun envoi, aucune base). */
function currentAlert(): { subject: string; text: string; html: string } {
  const py = `${process.env.HOME}/Projects/kairo/scraper/.venv/bin/python`;
  const rows = OFFERS.map((o) => ({ id: o.id, title: o.title, company: o.company, location: o.location, score: o.score, score_reason: o.reason, url: o.url, deadline: o.deadline }));
  const out = execFileSync(py, ["-c", `
import json,sys
sys.path.insert(0, sys.argv[1])
from alerts import build_email
s,t,h = build_email(json.loads(sys.argv[2]), int(sys.argv[3]), sys.argv[4])
print(json.dumps({"subject":s,"text":t,"html":h}))
`, new URL("scraper", ROOT).pathname, JSON.stringify(rows), String(THRESHOLD), APP], { encoding: "utf8" });
  return JSON.parse(out);
}

function currentLogin(): { subject: string; html: string } {
  const tpl = readFileSync(new URL("supabase/templates/magic_link.html", ROOT), "utf8");
  return {
    subject: "Ton lien et ton code pour entrer dans Kairo",
    html: tpl.replaceAll("{{ .SiteURL }}", APP).replaceAll("{{ .TokenHash }}", "exemple").replaceAll("{{ .Token }}", SAMPLE_CODE),
  };
}

async function main() {
  const meta: Record<string, unknown> = {};
  for (const key of Object.keys(DIRECTIONS) as DirKey[]) {
    for (const mail of ["alerte", "connexion"] as const) {
      const r = await renderDirection(key, mail, labAsset);
      writeFileSync(new URL(`${key}-${mail}.html`, OUT), r.html);
      writeFileSync(new URL(`${key}-${mail}.dark.html`, OUT), forceDark(r.html));
      writeFileSync(new URL(`${key}-${mail}.txt`, OUT), r.text);
      meta[`${key}-${mail}`] = { subject: r.subject, preheader: r.preheader, bytes: Buffer.byteLength(r.html) };
    }
  }
  const a = currentAlert();
  writeFileSync(new URL("actuel-alerte.html", OUT), `<!doctype html><html lang="fr"><head><meta charset="utf-8"></head><body style="margin:0">${a.html}</body></html>`);
  writeFileSync(new URL("actuel-alerte.dark.html", OUT), `<!doctype html><html lang="fr"><head><meta charset="utf-8"></head><body style="margin:0">${a.html}</body></html>`);
  writeFileSync(new URL("actuel-alerte.txt", OUT), a.text);
  meta["actuel-alerte"] = { subject: a.subject, preheader: a.text.split("\n")[0], bytes: Buffer.byteLength(a.html) };
  const l = currentLogin();
  writeFileSync(new URL("actuel-connexion.html", OUT), l.html);
  writeFileSync(new URL("actuel-connexion.dark.html", OUT), l.html);
  meta["actuel-connexion"] = { subject: l.subject, preheader: "Bonjour, Voici de quoi entrer dans Kairo. Le lien et le code sont valables une heure…", bytes: Buffer.byteLength(l.html) };
  meta.subjects = Object.fromEntries((["best", "closing", "names"] as const).map((s) => [s, digest(s).subject]));
  writeFileSync(new URL("meta.json", OUT), JSON.stringify(meta, null, 2));
  console.log(JSON.stringify(meta, null, 2));
}

if (process.argv[1]?.endsWith("build.tsx")) await main();
