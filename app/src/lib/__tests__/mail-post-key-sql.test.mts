/**
 * Témoin : l'intitulé comparable d'un poste est le même en base (`mail_post_key`, migration 176 :
 * « même employeur + même intitulé sans l'année » → jamais deux cartes) et dans l'app (`postKey`,
 * page Entreprises : « même poste »). Une règle changée d'un côté sans l'autre casse ce test.
 *
 *   cd scraper && ./tests/pg/embedded.sh up
 *   cd app && KAIRO_TEST_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres npx tsx --test src/lib/__tests__/mail-post-key-sql.test.mts
 *
 * Sans KAIRO_TEST_DB_URL le test est sauté. Écart connu, hors de ce témoin : les lettres que la
 * décomposition Unicode ne sépare pas de leur accent (ø, æ, ß, ł) — `unaccent` les ramène à o,
 * ae, ss, l en base, `orgNameKey` (Réseau) les garde (docs/MAILSYNC.md § 6).
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { postKey } from "../company-history.ts";

const URL = process.env.KAIRO_TEST_DB_URL;

const TITLES = [
  "Software Engineer Intern – Summer 2027",
  "Stagiaire Data (H/F) 2026",
  "Werkstudent Quant (m/w/d)",
  "Quant Researcher, all genders",
  "Ingénieur·e Logiciel",
  "SWE Intern 2026/2027",
  "2027",
  "",
];

test("mail_post_key (SQL) et postKey (app) rendent le même intitulé comparable", { skip: !URL }, () => {
  const sql = TITLES.map((t) => `select public.mail_post_key(${t === "" ? "''" : `$q$${t}$q$`});`).join("\n");
  const out = execFileSync("psql", [URL!, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-f", "-"], {
    input: sql,
    encoding: "utf8",
  }).split("\n");
  TITLES.forEach((title, i) => assert.equal(out[i] ?? "", postKey(title), `« ${title} »`));
});
