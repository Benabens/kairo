/**
 * Les cases de consentement de VRAIS formulaires (banc du 07/10), avec les dix règles de la
 * personne sur « cocher pour moi » — ce que sera le compte de Ben (spec § 7.5, migration 083).
 * Vraie extension, vrai cerveau (`copilot_bench.py`, profil fictif), page relue sans les
 * pilotes. Sans règle, le banc principal (witnesses.spec.ts) tient l'inverse : aucune case cochée.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { OFFLINE_ARGS, answerLiveCalls, finalButton, replay, spyFinalButton, witnesses } from "../../bench/replay";
import { ROOT } from "../support/build";
import { expect, FAKE_PORT, test } from "./extension";
import { startFakeKairo, type FakeKairo } from "./fake-kairo";

test.use({ extArgs: OFFLINE_ARGS.map((a) => `${a} , EXCLUDE 127.0.0.1`) });
test.setTimeout(180_000);

const SCRAPER = path.join(ROOT, "../scraper");
const ADA = path.join(ROOT, "tests/e2e/ada");
const TYPES = ["truthfulness", "privacy_notice", "data_processing", "data_retention", "talent_pool", "marketing", "background_check", "criminal_record", "sanctions", "non_compete"];
const ALL_CHECK = { choices: Object.fromEntries(TYPES.map((t) => [t, "check"])), wordings: {} };

/** Témoin → les cases (identifiant dans la page) que les règles doivent cocher, et leur règle. */
const EXPECTED: Record<string, Record<string, string>> = {
  "doctolib-data-quality-intern-paris": {
    gdpr_retention_consent_given_1: "rule:data_retention",
    gdpr_demographic_data_consent_given_1: "rule:data_processing",
    "question_32983054003[]_171783670003": "rule:marketing",
  },
  "cloudflare-engineering-manager": { "question_68706391[]_748856038": "rule:privacy_notice" },
  "jetbrains-accounts-payable-eu": { gdpr_retention_consent_given_1: "rule:data_retention" },
};

for (const witness of witnesses().filter((w) => w.name in EXPECTED)) {
  test(`cases de consentement cochées par règle — ${witness.name}`, async ({ ext }) => {
    const schemaFile = path.join(witness.dir, "api.json");
    let kairo: FakeKairo | null = null;
    try {
      kairo = await startFakeKairo({
        port: FAKE_PORT,
        openUrl: witness.meta.url,
        jobRef: `${witness.meta.board}/${witness.meta.jobId}`,
        job: { title: witness.meta.title, company: witness.meta.company, location: null },
        brain: (survey) =>
          JSON.parse(
            execFileSync("uv", ["run", "python", "copilot_bench.py"], {
              cwd: SCRAPER,
              input: JSON.stringify({
                survey, schema: fs.existsSync(schemaFile) ? JSON.parse(fs.readFileSync(schemaFile, "utf8")) : null,
                token: witness.meta.board, job_id: witness.meta.jobId, url: witness.meta.url, profile: path.join(ADA, "profile.yaml"),
                attestation: ALL_CHECK,
              }),
              encoding: "utf8",
              maxBuffer: 32 * 1024 * 1024,
            }),
          ),
      });
      await ext.sw.evaluate(async (data) => {
        await chrome.storage.local.set({ "file:cv": { name: "ada-martin-cv.pdf", type: "application/pdf", data } });
      }, fs.readFileSync(path.join(ADA, "ada-martin-cv.pdf")).toString("base64"));
      await spyFinalButton(ext.context);
      const live = await replay(ext.context, witness.name);
      await answerLiveCalls(ext.context);
      await ext.context.route(`http://127.0.0.1:${FAKE_PORT}/**`, (route) => route.continue());
      const page = await ext.context.newPage();
      await page.goto(live.url);
      // (Un remplissage qui s'arrête dit pourquoi : la raison et la suite des appels, comme dans witnesses.spec.)
      const trace = (): string => kairo!.calls.map((c) => `${c.method} ${c.path.replace(/^\/runs\/[0-9a-f-]+/, "")} ${JSON.stringify(c.body?.state ?? "")}${c.body?.blockedReason ? ` (${c.body.blockedReason})` : ""}`).join(" · ");
      await expect.poll(() => kairo!.state(), { timeout: 60_000, intervals: [500] }).toBe("review").catch((e: Error) => {
        throw new Error(`${e.message.split("\n")[0]} — état ${kairo!.state()} ; appels : ${trace()}`);
      });
      let seen = -1;
      await expect.poll(() => {
        const quiet = kairo!.calls.length === seen && kairo!.state() === "review";
        seen = kairo!.calls.length;
        return quiet;
      }, { timeout: 60_000, intervals: [1000] }).toBe(true);

      // La page, relue sans les pilotes : quelles cases sont cochées ?
      const ticked = await page.evaluate(() => [...document.querySelectorAll<HTMLInputElement>("form input[type=checkbox]")].filter((b) => b.checked && b.offsetParent !== null).map((b) => b.id));
      const expected = EXPECTED[witness.name];
      for (const id of Object.keys(expected)) expect(ticked, `${id} cochée`).toContain(id);

      // Chaque case cochée l'a été par une règle nommée dans le dossier — ou répond à un choix multiple demandé.
      const fields = kairo.view().fields;
      const ruled = fields.filter((f) => f.kind === "attestation" && f.uncheck);
      expect(ruled.map((f) => f.source).sort()).toEqual(Object.values(expected).sort());
      for (const f of ruled) expect([f.key, f.state, f.write]).toEqual([f.key, "sure", "ok"]);
      const answered = new Set(fields.filter((f) => f.widget === "checkbox_group" && f.kind !== "attestation" && Array.isArray(f.value) && f.value.length).map((f) => f.surveyKey));
      const stray = ticked.filter((id) => !(id in expected) && ![...answered].some((key) => key && id.startsWith(String(key).replace(/\[\]$/, ""))));
      expect(stray, "aucune autre case cochée").toEqual([]);
      // Ce qu'une règle ne couvre pas reste à la personne : Oui / Non, déclarations à plusieurs options.
      for (const f of fields.filter((x) => x.kind === "attestation" && !x.uncheck)) expect([f.key, f.state]).toEqual([f.key, "you"]);
      expect((await finalButton(page)).events, "aucun événement sur le bouton final").toEqual([]);
      expect(kairo.calls.filter((c) => c.method === "PUT"), "aucune écriture prise pour une correction").toEqual([]);
    } finally {
      await kairo?.close();
    }
  });
}
