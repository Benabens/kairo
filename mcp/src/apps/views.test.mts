/**
 * Les bundles versionnés (`src/apps/generated/`) sont à jour du client, autonomes (aucune
 * ressource ni connexion externe), sûrs à mettre en ligne, et tiennent leur budget de poids.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { gzipSync } from "node:zlib";
import { bundleView, generatedModule, VIEW_NAMES, type ViewName } from "./build.js";
import echeances from "./generated/echeances.js";
import entretiens from "./generated/entretiens.js";
import offre from "./generated/offre.js";
import offres from "./generated/offres.js";
import pipeline from "./generated/pipeline.js";
import { inlineSafe, VIEW_CSP } from "./page.js";

const GENERATED: Record<ViewName, string> = { echeances, entretiens, offre, offres, pipeline };
/** Budget par vue (non compressé) : une vue s'affiche dans une conversation, elle doit rester légère. */
const BUDGET_BYTES = 40 * 1024;

describe("bundles des vues", () => {
  for (const view of VIEW_NAMES) {
    it(`${view} : à jour du client (sinon : npm run build:apps)`, async () => {
      assert.equal(GENERATED[view], await bundleView(view), `src/apps/generated/${view}.ts est périmé : lance npm run build:apps`);
    });

    it(`${view} : autonome, sans réseau, CSP posée, sous ${BUDGET_BYTES / 1024} Ko`, () => {
      const html = GENERATED[view];
      assert.match(html, /^<!doctype html>/);
      assert.ok(html.includes(`<meta http-equiv="Content-Security-Policy" content="${VIEW_CSP}">`));
      assert.doesNotMatch(html, /<script[^>]+src=|<link\b|@import|url\(\s*["']?https?:/i, "aucune ressource externe");
      assert.doesNotMatch(
        html,
        /\bfetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|innerHTML|outerHTML|insertAdjacentHTML|document\.write/,
      );
      assert.equal(html.match(/<\/script>/g)?.length, 1, "un seul script, jamais fermé trop tôt");
      const bytes = Buffer.byteLength(html);
      assert.ok(bytes < BUDGET_BYTES, `${view} pèse ${bytes} octets`);
      assert.ok(gzipSync(html).length < 12 * 1024);
    });
  }

  it("inlineSafe neutralise une balise fermante dans le code", () => {
    assert.equal(inlineSafe('a="</script><b>"', "script"), 'a="<\\/script><b>"');
    assert.equal(inlineSafe("x</STYLE>", "style"), "x<\\/STYLE>");
  });

  it("le module généré relit exactement la chaîne (échappements du gabarit)", async () => {
    const tricky = ["a`b$", "{c}\\d</x>"].join("");
    const src = generatedModule("offre", tricky);
    const mod = (await import(`data:text/javascript,${encodeURIComponent(src)}`)) as { default: string };
    assert.equal(mod.default, tricky);
  });
});
