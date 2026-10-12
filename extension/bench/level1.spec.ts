/**
 * Banc de niveau 1 (spec § 14.1) : le RELEVÉ de chaque formulaire témoin, sur son DOM hydraté
 * figé (`dom.html` : ni script ni réseau), comparé à une source indépendante — la description
 * publique du formulaire par l'API de Greenhouse (`api.json`, enregistrée avec le témoin).
 * Rapide, sans extension : à lancer à chaque changement de `survey.ts` ou d'une recette.
 *
 * Ce qu'on exige : chaque question de l'API se retrouve dans le relevé, sous le même libellé,
 * visible, et requise si l'API la dit requise (la page peut en exiger plus, jamais moins) ;
 * le relevé ne porte aucune valeur ; ni mot de passe, ni captcha, ni champ technique.
 */
import { expect, test } from "@playwright/test";
import type { Survey } from "@kairo/lib/copilot";
import fs from "node:fs";
import path from "node:path";
import { witnesses } from "./replay";

const KIT = path.join(process.cwd(), "dist-test/kit.js");
const norm = (s: string): string => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

interface ApiQuestion { label: string; required: boolean; fields: { name: string; type: string }[] }

for (const witness of witnesses().filter((w) => w.ats === "greenhouse" && w.meta.variant === "react")) {
  test(`relevé de ${witness.name}`, async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await page.route("**/*", (route) => (route.request().url() === witness.meta.url ? route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: fs.readFileSync(path.join(witness.dir, "dom.html")) }) : route.abort()));
    await page.goto(witness.meta.url);
    const cdp = await context.newCDPSession(page);
    const { frameTree } = await cdp.send("Page.getFrameTree");
    const { executionContextId } = await cdp.send("Page.createIsolatedWorld", { frameId: frameTree.frame.id, worldName: "kairo" });
    await cdp.send("Runtime.evaluate", { expression: fs.readFileSync(KIT, "utf8"), contextId: executionContextId });
    const r = await cdp.send("Runtime.evaluate", { expression: `__kairo.survey("#application-form")`, contextId: executionContextId, returnByValue: true });
    const survey = r.result.value as Survey;
    await context.close();

    expect(survey.questions.length).toBeGreaterThan(5);
    const api = JSON.parse(fs.readFileSync(path.join(witness.dir, "api.json"), "utf8")) as { questions?: ApiQuestion[] };
    const byLabel = new Map(survey.questions.map((q) => [norm(q.label), q]));
    const byKey = new Map(survey.questions.map((q) => [q.key, q]));
    const missing: string[] = [], weaker: string[] = [];
    for (const q of api.questions ?? []) {
      // Champs que la page ne montre pas comme une question : coordonnées cachées, saisie de secours d'un fichier.
      if (q.fields.every((f) => f.type === "input_hidden")) continue;
      // Par le nom du champ d'abord (deux questions peuvent porter le même libellé — vu chez Monzo), sinon par le libellé.
      const found = q.fields.map((f) => byKey.get(f.name)).find(Boolean) ?? byLabel.get(norm(q.label));
      if (!found || !found.visible) missing.push(q.label.slice(0, 60));
      else if (q.required && !found.required) weaker.push(q.label.slice(0, 60));
    }
    expect(missing, "questions de l'API absentes du relevé").toEqual([]);
    expect(weaker, "questions requises selon l'API, facultatives dans le relevé").toEqual([]);
    // Structure seulement ; rien de ce que le copilote ne doit jamais toucher.
    for (const q of survey.questions) {
      expect(Object.keys(q)).not.toContain("value");
      expect(q.key).not.toMatch(/captcha|password|iti-\d|requiredInput/i);
      expect(q.label.length, `libellé de ${q.key}`).toBeGreaterThan(0);
    }
    // Les clés sont uniques : chacune retrouve UN contrôle.
    expect(new Set(survey.questions.map((q) => q.key)).size).toBe(survey.questions.length);
  });
}
