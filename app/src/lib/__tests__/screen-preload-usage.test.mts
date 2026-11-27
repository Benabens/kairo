/** Les écrans qui lisaient au montage (Réglages, Mon CV, Chemins, la pastille du Courrier) reçoivent leurs
 * lectures de la page serveur, lancées dès la requête : sinon elles partent après l'affichage (une à trois
 * vagues de plus) et un écran repris du cache des écrans remontre ses squelettes (chantier perf-donnees,
 * 27/11, docs/perf-donnees/RAPPORT.md). `npm test`. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { takeOnce } from "../read.ts";

const SRC = fileURLToPath(new URL("..", new URL("..", import.meta.url)));
const text = (path: string) => readFileSync(join(SRC, path), "utf8");

/** Sections de Réglages qui relisent au montage sans préchargement, et pourquoi. */
const SETTINGS_WITHOUT_PRELOAD: Record<string, string> = {
  // Les réponses sensibles déchiffrées ne vont pas dans le HTML de la page (app/(shell)/reglages/page.tsx).
  "apply-profile-section.tsx": "réponses sensibles",
};

describe("lectures préchargées par la page serveur", () => {
  it("chaque section de Réglages qui lit au montage prend sa lecture préchargée", () => {
    const dir = join(SRC, "components/settings");
    const offenders: string[] = [];
    for (const name of readdirSync(dir).filter((n) => n.endsWith(".tsx"))) {
      const src = readFileSync(join(dir, name), "utf8");
      if (!/\bread\("/.test(src) || name in SETTINGS_WITHOUT_PRELOAD) continue;
      if (!/useTakePreload\("/.test(src)) offenders.push(name);
    }
    assert.deepEqual(offenders, []);
  });

  it("la page de Réglages lance toutes les lectures que les sections attendent", () => {
    const preload = text("components/settings/preload.tsx");
    const type = preload.slice(preload.indexOf("export type SettingsPreload"), preload.indexOf("};", preload.indexOf("export type SettingsPreload")));
    const keys = [...type.matchAll(/^\s+(\w+): Promise</gm)].map((m) => m[1]).sort();
    assert.ok(keys.length >= 9, `clés lues : ${keys.join(", ")}`);
    const page = text("app/(shell)/reglages/page.tsx");
    const passed = [...page.slice(page.indexOf("preload={{")).matchAll(/^\s+(\w+): /gm)].map((m) => m[1]).sort();
    assert.deepEqual(passed, keys);
    // Chaque clé est prise par quelqu'un (une section, ou le store des documents).
    const settings = readdirSync(join(SRC, "components/settings")).map((n) => readFileSync(join(SRC, "components/settings", n), "utf8")).join("\n");
    for (const key of keys.filter((k) => k !== "documents")) assert.match(settings, new RegExp(`useTakePreload\\("${key}"\\)`), key);
  });

  it("Mon CV : la page lance les lignes et le jury, l'écran les prend", () => {
    const page = text("app/(shell)/cv/page.tsx");
    for (const fn of ["loadCv()", "loadReview()", "adaptationsListAction()"]) assert.ok(page.includes(fn), fn);
    assert.match(page, /<CvPage preload=\{preload\} \/>/);
    assert.match(text("components/cv/use-cv.ts"), /export function useCv\(preloaded\?/);
    assert.match(text("components/cv/cv-page.tsx"), /useCv\(preload\?\.cv\)/);
    assert.match(text("components/cv/cv-page.tsx"), /<JuryBlock [^\n]*preload=\{preload\} \/>/);
  });

  it("Chemins et la pastille du Courrier partent avec la requête", () => {
    assert.match(text("app/(shell)/reseau/chemins/page.tsx"), /<CheminsPage preload=\{side\} \/>/);
    const layout = text("app/(shell)/layout.tsx");
    assert.match(layout, /fetchMailAttention\(\)/);
    assert.match(layout, /<MailAttentionProvider preload=\{mailAttention\}>/);
    // Les leviers du shell partent avec la lecture groupée, pas après elle.
    const server = text("lib/data-server.ts");
    assert.ok(server.indexOf("readLeviers(sb)") < server.indexOf("shellBundleOrThrow()]);"), "readLeviers avant l'attente de shell_bundle");
  });

  it("Aujourd'hui et Échéances : les rappels de préparation partent avec la page", () => {
    assert.match(text("app/(shell)/page.tsx"), /<Today [^\n]*prep=\{prep\}/);
    assert.match(text("app/(shell)/echeances/page.tsx"), /<EcheancesPage prep=\{fetchPrepReminders\(\)/);
    assert.match(text("components/today/today.tsx"), /useAgendaEntries\(\{ prepPreload: prep \}\)/);
    assert.match(text("components/agenda/echeances-page.tsx"), /useAgendaEntries\(\{ prepPreload: prep \}\)/);
  });

  it("Chemins : les liens à soi partent avec le Réseau, nommés après coup", () => {
    const server = text("lib/reseau/paths-server.ts");
    assert.doesNotMatch(server, /export async function readSelfTies\(/);
    for (const fn of ["loadChemins", "selfTiesOf"]) {
      const src = text("lib/reseau/paths-actions.ts");
      const start = src.indexOf(`function ${fn}(`);
      assert.match(src.slice(start, src.indexOf("\n}\n", start)), /Promise\.all\(\[[^\]]*readSelfTieRows\(m\.sb\)/s, fn);
    }
  });
});

/** Le corps d'une fonction exportée (jusqu'à la suivante), pour vérifier qu'une garde ne précède plus sa lecture. */
function body(path: string, name: string): string {
  const src = text(path);
  const start = src.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} introuvable dans ${path}`);
  const next = src.indexOf("\nexport ", start + 1);
  return src.slice(start, next < 0 ? undefined : next);
}

describe("gardes en parallèle de la lecture qu'elles protègent", () => {
  // La base refuse déjà un autre compte (RPC 093/210 en 42501, RLS de sentinel_run) : la garde de l'app
  // ne fait que choisir la réponse, elle n'a pas à retarder la lecture d'un aller-retour.
  for (const name of ["fetchApplyStats", "fetchLaunchStats", "fetchSentinelRuns"]) {
    it(`${name} : isOwner part avec la lecture`, () => {
      assert.match(body("lib/data-actions.ts", name), /Promise\.all\(\[\s*isOwner\(sb\),/);
    });
  }

  it("les appels du copilote : révocation et abonnement demandés ensemble", () => {
    assert.match(body("lib/copilot-server.ts", "accountOf"), /Promise\.all\(\[\s*sb\.rpc\("copilot_session_revoked"\),\s*withoutSubscription \? null : sb\.rpc\("kairo_has_access"\)/);
  });
});

describe("takeOnce : une lecture de page prise une seule fois", () => {
  it("rend une vraie promesse d'un thenable de React (dont `.then` ne rend rien), puis plus rien", async () => {
    // Le thenable du client RSC : `.then` appelle le rappel et rend `undefined` (React 19.1).
    const thenable = { then(ok: (v: number) => void) { ok(42); return undefined; } } as unknown as Promise<number>;
    const first = takeOnce(thenable);
    assert.ok(first instanceof Promise);
    assert.equal(await first!.catch(() => -1), 42);
    // Composant remonté, écran repris du cache : la même promesse ne ressert pas.
    assert.equal(takeOnce(thenable), undefined);
    assert.equal(takeOnce(undefined), undefined);
  });

  it("chaque écran qui reçoit une lecture de page la prend par takeOnce", () => {
    for (const file of ["components/cv/use-cv.ts", "components/cv/jury-block.tsx", "components/reseau/chemins-page.tsx", "components/mail/mail-attention.tsx", "components/agenda/use-agenda.ts"]) {
      assert.match(text(file), /takeOnce\(/, file);
    }
  });
});
