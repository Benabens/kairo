// Rendu des 9 e-mails : gabarits à jour, tenue « Nuit », contrastes, aucune fuite (emoji, id, emplacement mal formé).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { accountConst, outputs } from "./build";
import { ACCOUNT } from "./copy";
import { C } from "./tokens";

const ROOT = new URL("../../", import.meta.url);
const out = await outputs();
const pages = Object.entries(out).filter(([rel, v]) => rel.endsWith(".html") && v.includes("<!DOCTYPE"));
// Le reçu (app) et l'e-mail technique (sentinelle) vivent dans un module TS généré : on relit leur chaîne.
const GEN = [
  ["app/src/lib/mail/templates.gen.ts", "RECEIPT_HTML"],
  ...Object.keys(ACCOUNT).map((k) => ["app/src/lib/mail/templates.gen.ts", accountConst(k)]),
  ["sentinelle/src/templates.gen.ts", "OPS_HTML"],
] as const;
for (const [rel, name] of GEN) {
  const m = (out[rel] as string).match(new RegExp(`export const ${name} = ("(?:[^"\\\\]|\\\\.)*")`));
  pages.push([`${rel} ${name}`, JSON.parse(m?.[1] ?? '""')]);
}
const html = (rel: string) => out[rel] as string;

test("les fichiers générés sont à jour (sinon : cd emails && npm run build)", () => {
  for (const [rel, content] of Object.entries(out)) {
    assert.equal(readFileSync(new URL(rel, ROOT), "utf8"), content, rel);
  }
});

test("chaque e-mail : français, sombre déclaré, aperçu, 560 px, logo servi par l'app", () => {
  assert.equal(pages.length, 8 + Object.keys(ACCOUNT).length);
  for (const [rel, v] of pages) {
    assert.match(v, /<html[^>]*lang="fr"/, rel);
    assert.match(v, /<meta name="color-scheme" content="dark"/, rel);
    assert.match(v, /data-skip-in-text="true"/, rel); // le texte d'aperçu
    assert.match(v, /max-width:560px/, rel);
    assert.match(v, /src="https:\/\/app\.kairocareer\.app\/logo\/email\/kairo-lockup-v1\.png"[^>]*alt="Kairo"/, rel);
    assert.doesNotMatch(v, /cid:/, rel);
    assert.ok(Buffer.byteLength(v) < 60_000, `${rel} trop lourd`);
  }
});

test("UNE action principale par e-mail (les e-mails techniques : au plus une, insérée à l'envoi)", () => {
  for (const rel of ["supabase/templates/magic_link.html", "supabase/templates/confirmation.html", "supabase/templates/invite.html", "scraper/notify/templates/digest.html", "scraper/notify/templates/gmail.html"]) {
    assert.equal(html(rel).match(/class="btn"/g)?.length, 1, rel);
  }
  for (const [rel, v] of pages.filter(([r]) => /_HTML$/.test(r) && !/OPS_HTML/.test(r))) {
    assert.ok((v.match(/class="btn"/g)?.length ?? 0) <= 1, rel);
  }
  assert.equal(html("scraper/notify/templates/ops.html").match(/class="btn"/g), null);
  assert.match(html("scraper/notify/templates/ops.html"), /\{\{button_html\}\}/);
});

test("connexion : le code en tête, le lien de la page à bouton en premier lien, aucun autre nombre", () => {
  for (const rel of ["supabase/templates/magic_link.html", "supabase/templates/confirmation.html"]) {
    const v = html(rel);
    assert.ok(v.indexOf("{{ .Token }}") < v.indexOf("/auth/confirm"), rel);
    assert.match(v, /href="\{\{ \.SiteURL \}\}\/auth\/confirm\?token_hash=\{\{ \.TokenHash \}\}&type=email"/);
    assert.equal(v.match(/href="([^"]*)"/)?.[1]?.includes("/auth/confirm"), true);
    const visible = v.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ");
    assert.doesNotMatch(visible, /\d{6,}/, rel);
  }
  assert.doesNotMatch(html("supabase/templates/invite.html"), /Token \}\}/);
});

test("emplacements bien formés, aucun emoji, aucun identifiant", () => {
  for (const [rel, v] of Object.entries(out)) {
    for (const m of v.matchAll(/\{\{([^}]*)\}\}/g)) {
      assert.match(m[1] as string, /^(\w+|\s\.\w+\s)$/, `${rel} : {{${m[1]}}}`);
    }
    assert.doesNotMatch(v, /\p{Extended_Pictographic}/u, rel);
    assert.doesNotMatch(v.replace(/https?:\/\/[^\s"]+/g, ""), /[0-9a-f]{8}-[0-9a-f]{4}-/, rel); // hors liens
  }
});

test("la sauvegarde : un corps JSON valide pour Resend, à remplir par sed", () => {
  const body = JSON.parse(html("scripts/backup/alert.json"));
  assert.deepEqual(Object.keys(body), ["from", "to", "subject", "html", "text"]);
  assert.match(body.html, /__STAGE__/);
  assert.doesNotMatch(body.html, /\{\{/);
});

// WCAG 2.1 : luminance relative, rapport ≥ 4,5:1 pour tout texte courant.
function lum(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const ratio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
};

test("contrastes ≥ 4,5:1 (texte courant) sur les fonds où il est posé", () => {
  const copy = JSON.parse(html("scraper/notify/templates/copy.json"));
  const pairs: Array<[string, string, string]> = [
    ["texte", C.ink, C.app],
    ["texte secondaire", C.ink2, C.app],
    ["texte discret (pied, lieu)", C.ink3, C.app],
    ["échéance", C.warn, C.app],
    ["lien technique", C.accentBright, C.app],
    ["bouton", C.accentInk, C.accentSolid],
    ["intitulé du reçu", C.ink3, C.panel],
    ["code", C.ink, C.panel],
  ];
  for (const t of ["hi", "mid", "low", "min"]) pairs.push([`note ${t}`, copy.tiers[t].fg, copy.tiers[t].bg]);
  for (const [name, fg, bg] of pairs) {
    const r = ratio(fg, bg);
    assert.ok(r >= 4.5, `${name} : ${r.toFixed(2)}:1`);
  }
});

test("objets Supabase : ceux de copy.ts, posés par scripts/auth/email-templates.mjs", async () => {
  const { AUTH } = await import("./copy");
  const script = readFileSync(new URL("scripts/auth/email-templates.mjs", ROOT), "utf8");
  for (const m of Object.values(AUTH)) {
    assert.ok(script.includes(`file: "${m.file}", key: "${m.file.replace(".html", "")}", subject: "${m.subject}"`), m.file);
  }
});
