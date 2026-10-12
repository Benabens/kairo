/**
 * Banc de niveau 2 (spec § 14.1, § 14.2) : chaque formulaire TÉMOIN (un vrai formulaire
 * Greenhouse enregistré avec ses scripts, rejoué hors ligne à sa vraie adresse — celle de
 * Greenhouse, ou celle de l'employeur qui héberge son gabarit), la vraie extension chargée, le
 * VRAI cerveau (`scraper/copilot_bench.py`, planificateur réel, profil fictif « Ada Martin »).
 * On relit la page par un lecteur indépendant des pilotes.
 *
 * Métrique : « contrôles justes du premier coup » = part des contrôles que le dossier demandait
 * d'écrire et qui montrent la valeur attendue, sans intervention. Absolus : 0 valeur fausse dans
 * un champ sûr, 0 incertain écrit sans marque, aucune case de consentement cochée, aucun
 * événement sur le bouton final.
 */
import type { PanelField } from "@kairo/lib/copilot";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { OFFLINE_ARGS, answerLiveCalls, finalButton, replay, spyFinalButton, witnesses } from "../../bench/replay";
import { ROOT } from "../support/build";
import { expect, FAKE_PORT, test } from "./extension";
import { startFakeKairo, type FakeKairo } from "./fake-kairo";

// Aucun nom ne se résout (rien ne sort vers le vrai réseau) — sauf l'adresse locale du faux Kairo,
// que la règle `MAP *` couperait aussi (constaté : le service worker ne joignait plus l'API).
test.use({ extArgs: OFFLINE_ARGS.map((a) => `${a} , EXCLUDE 127.0.0.1`) });
test.setTimeout(120_000);

const SCRAPER = path.join(ROOT, "../scraper");
const ADA = path.join(ROOT, "tests/e2e/ada");
const RESULTS = path.join(ROOT, "test-results/bench");
const norm = (s: unknown): string => String(s ?? "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Ce que la page montre pour une question — lu dans le monde de la page, sans les pilotes. */
/**
 * Les listes du bloc « Education » du board, telles que l'archive du témoin les porte (ce que
 * l'API rendait à l'enregistrement) : diplômes, disciplines, et les écoles trouvées par la
 * recherche — ce que le worker lit par l'API publique avant de préparer le dossier.
 */
function educationLists(dir: string): { degrees: string[]; disciplines: string[]; schools: string[] } | null {
  const har = JSON.parse(fs.readFileSync(path.join(dir, "form.har"), "utf8")) as { log: { entries: { request: { url: string }; response: { status: number; content: { text?: string; encoding?: string; _file?: string } } }[] } };
  const texts = (match: (url: URL) => boolean): string[] => {
    const out = new Set<string>();
    for (const { request, response } of har.log.entries) {
      const url = new URL(request.url);
      if (response.status !== 200 || !match(url)) continue;
      const { text, encoding, _file } = response.content;
      const raw = _file ? fs.readFileSync(path.resolve(dir, _file), "utf8") : Buffer.from(text ?? "", encoding === "base64" ? "base64" : "utf8").toString("utf8");
      try {
        for (const item of (JSON.parse(raw) as { items?: { text?: string }[] }).items ?? []) if (item.text) out.add(item.text);
      } catch {
        // Réponse illisible : cette page de liste manque, c'est tout.
      }
    }
    return [...out];
  };
  const list = (what: string, searched: boolean) => texts((url) => url.pathname.endsWith(`/education/${what}`) && url.searchParams.has("term") === searched);
  const lists = { degrees: list("degrees", false), disciplines: list("disciplines", false), schools: list("schools", true) };
  return lists.degrees.length || lists.disciplines.length || lists.schools.length ? lists : null;
}

function readPage(keys: string[]): Record<string, string | string[] | boolean | null> {
  const text = (n: Element | null | undefined): string => (n ? (n as HTMLElement).innerText.replace(/\s+/g, " ").trim() : "");
  const out: Record<string, string | string[] | boolean | null> = {};
  // Le libellé d'une option : celui qui la désigne (`for`), sinon celui qui l'enveloppe, sinon sa valeur.
  const named = (b: HTMLInputElement): string => text(b.id ? document.querySelector(`label[for="${CSS.escape(b.id)}"]`) : null) || text(b.closest("label")) || b.value;
  const sameName = (b: HTMLInputElement): HTMLInputElement[] => (b.name ? [...document.querySelectorAll<HTMLInputElement>(`input[type=checkbox][name="${CSS.escape(b.name)}"]`)] : [b]);
  for (const key of keys) {
    let el = document.getElementById(key) ?? document.querySelector(`[name="${CSS.escape(key)}"]`) ?? document.querySelector(`[aria-labelledby="upload-label-${CSS.escape(key)}"]`);
    // Choix multiple en cases : c'est le <fieldset> qui porte l'identifiant (Monzo) — on lit ses cases.
    if (el instanceof HTMLFieldSetElement) el = el.querySelector(`input[type=checkbox][name="${CSS.escape(key)}"]`) ?? el;
    if (!el) { out[key] = null; continue; }
    const select = el.closest(".select__control");
    const zone = el.closest(".file-upload");
    const input = el as HTMLInputElement;
    if (zone) out[key] = text(zone.querySelector(".file-upload__filename")) || (zone.querySelector<HTMLInputElement>("input[type=file]")?.files?.[0]?.name ?? "");
    else if (select && el.getAttribute("role") === "combobox") {
      const chips = [...select.querySelectorAll(".select__multi-value__label")].map((c) => text(c));
      out[key] = select.querySelector(".select__value-container--is-multi") ? chips : text(select.querySelector(".select__single-value"));
    } else if (input.type === "tel") {
      const country = el.closest(".phone-input")?.querySelector(".phone-input__country .select__single-value");
      // Gabarit de Jane Street : la page compose elle-même le numéro qu'elle enverra (champ caché `phone`).
      const sent = el.closest(".phone-field")?.querySelector<HTMLInputElement>("input[type=hidden][name=phone]");
      out[key] = sent ? sent.value : [text(country), input.value].filter(Boolean).join(" ");
    } else if (input.type === "file") {
      // Champ de fichier nu (pas de zone de dépôt) : le nom du fichier qu'il porte.
      out[key] = input.files?.[0]?.name ?? "";
    } else if (el instanceof HTMLSelectElement) {
      // Liste native habillée par Chosen : ce que son cadre affiche, si le <select> porte un choix.
      const frame = document.querySelector(`[id="${CSS.escape(el.id)}_chosen"] .chosen-single span`);
      out[key] = el.value === "" ? "" : frame ? text(frame) : (el.selectedOptions[0]?.text.trim() ?? "");
    } else if (input.type === "checkbox" && input.parentElement?.matches(".ashby-application-form-input-yesno")) {
      // Paire Oui / Non d'Ashby : la bascule enfoncée, lue dans la page (pas par le pilote).
      out[key] = text(input.parentElement.querySelector('button[aria-pressed="true"]'));
    } else if (input.type === "radio") {
      const on = [...document.querySelectorAll<HTMLInputElement>(`input[type=radio][name="${CSS.escape(input.name)}"]`)].find((r) => r.checked);
      out[key] = on ? named(on) : "";
    } else if (input.type === "checkbox" && (input.closest("fieldset")?.querySelector("legend") || sameName(input).length > 1)) {
      // Choix multiple en cases (groupe à légende, ou cases du même nom chez Lever) : les libellés des cases cochées.
      out[key] = sameName(input).filter((b) => b.checked).map(named);
    } else if (input.type === "checkbox") out[key] = input.checked;
    else out[key] = input.value ?? "";
  }
  return out;
}

/** La page montre-t-elle ce que le dossier demandait ? */
function right(f: PanelField, shown: string | string[] | boolean | null): boolean {
  if (shown === null) return false;
  const wanted = Array.isArray(f.value) ? f.value : [String(f.value)];
  const got = Array.isArray(shown) ? shown : [String(shown)];
  if (f.widget === "phone_intl") return got.join("").replace(/\D/g, "") === wanted.join("").replace(/\D/g, "");
  if (f.widget === "combobox_remote" && (f.hints?.countryNames || !f.options?.length)) return norm(got[0].split(",")[0]) === norm(wanted[0]);
  const accepted = new Set([...wanted, ...(f.hints?.variants ?? [])].map(norm));
  return got.length === wanted.length && got.every((g) => accepted.has(norm(g)));
}

/** Les plateformes du banc : leurs témoins, et combien on en attend (un témoin qui échoue manquerait au compte). */
const PLATFORMS: { ats: string; count: number }[] = [
  { ats: "greenhouse", count: 14 },
  { ats: "lever", count: 3 },
  { ats: "ashby", count: 3 },
];
const all = witnesses().filter((w) => PLATFORMS.some((p) => p.ats === w.ats));
// Une ligne par témoin, sur disque : un test qui échoue relance le processus, la mémoire ne suffit pas.
const rowsFile = (ats: string): string => path.join(RESULTS, `${ats}.jsonl`);
const record = (ats: string, row: Record<string, unknown>): void => {
  fs.mkdirSync(RESULTS, { recursive: true });
  fs.appendFileSync(rowsFile(ats), JSON.stringify(row) + "\n");
};
const rows = (ats: string): Record<string, any>[] => (fs.existsSync(rowsFile(ats)) ? fs.readFileSync(rowsFile(ats), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
/** L'annonce du témoin, telle que le serveur la désignerait (`lib/ats.ts`) : Greenhouse sans préfixe. */
const jobRefOf = (w: (typeof all)[number]): string => (w.ats === "greenhouse" ? `${w.meta.board}/${w.meta.jobId}` : `${w.ats}:${w.meta.board}/${w.meta.jobId}`);

test.beforeAll(() => {
  // Premier témoin du lancement : on repart d'une feuille blanche.
  if (test.info().workerIndex === 0 && !process.env.KAIRO_BENCH_KEEP) for (const p of PLATFORMS) fs.rmSync(rowsFile(p.ats), { force: true });
});

for (const witness of all) {
  test(`témoin ${witness.name} (${witness.meta.variant})`, async ({ ext }) => {
    const schemaFile = path.join(witness.dir, "api.json");
    let kairo: FakeKairo | null = null;
    try {
      kairo = await startFakeKairo({
        port: FAKE_PORT,
        openUrl: witness.meta.url,
        jobRef: jobRefOf(witness),
        provider: witness.ats as "greenhouse" | "lever" | "ashby",
        job: { title: witness.meta.title, company: witness.meta.company, location: null },
        brain: (survey) =>
          JSON.parse(
            execFileSync("uv", ["run", "python", "copilot_bench.py"], {
              cwd: SCRAPER,
              input: JSON.stringify({
                survey, schema: fs.existsSync(schemaFile) ? JSON.parse(fs.readFileSync(schemaFile, "utf8")) : null,
                token: witness.meta.board, job_id: witness.meta.jobId, url: witness.meta.url, profile: path.join(ADA, "profile.yaml"),
                // Greenhouse : les listes du board, lues par l'API publique. Ailleurs : la page seule.
                education: witness.ats === "greenhouse" ? educationLists(witness.dir) : null,
                ...(witness.ats === "greenhouse" ? {} : { provider: witness.ats, form_urls: [witness.meta.url] }),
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
      // Ce que le vrai formulaire envoie dès la saisie (validation de l'e-mail, dépôt du fichier
      // dans le stockage de Greenhouse) : on y répond ici, rien ne sort.
      const livePosts = await answerLiveCalls(ext.context);
      // Le rejeu coupe tout ce que l'archive ne sert pas — y compris les appels du service worker au
      // faux Kairo (Playwright les voit passer) : on les laisse sortir, eux seuls.
      await ext.context.route(`http://127.0.0.1:${FAKE_PORT}/**`, (route) => route.continue());
      const page = await ext.context.newPage();
      await page.goto(live.url);

      const trace = (): string => kairo!.calls.map((c) => `${c.method} ${c.path.replace(/^\/runs\/[0-9a-f-]+/, "")} ${JSON.stringify(c.body?.state ?? "")}${c.body?.blockedReason ? ` (${c.body.blockedReason})` : ""}`).join(" · ");
      await expect.poll(() => kairo!.state(), { timeout: 60_000, intervals: [500] }).toBe("review").catch((e: Error) => {
        throw new Error(`${e.message.split("\n")[0]} — état ${kairo!.state()} ; appels : ${trace()}`);
      });
      // Rendu pour de bon : une réponse peut révéler un bloc (« student = Yes » chez Jane Street), que
      // l'agent relève et remplit à son tour. On lit la page quand plus rien ne part vers Kairo.
      let seen = -1;
      await expect.poll(() => {
        const quiet = kairo!.calls.length === seen && kairo!.state() === "review";
        seen = kairo!.calls.length;
        return quiet;
      }, { timeout: 60_000, intervals: [1000] }).toBe(true);

      const fields = kairo.view().fields;
      const asked = fields.filter((f) => f.surveyKey && (f.state === "sure" || f.state === "check") && f.kind !== "attestation" && f.value !== "" && !(Array.isArray(f.value) && !f.value.length));
      const shown = await page.evaluate(readPage, asked.flatMap((f) => [f.surveyKey!, ...(f.mirrors ?? [])]));
      if (witness.ats === "ashby") {
        // Ashby n'a qu'UN champ « Name » : le nom entier du profil fictif — pas le prénom seul. (Le
        // banc compare la page au dossier ; ici on compare aussi le dossier à ce qui est vrai.)
        expect(await page.locator("#_systemfield_name").inputValue(), "le nom entier").toBe("Ada Martin");
      }
      // Juste = la page montre la valeur, y compris dans les contrôles qui la répètent (confirmation d'e-mail).
      const shows = (f: PanelField): boolean => [f.surveyKey!, ...(f.mirrors ?? [])].every((key) => right(f, shown[key]));
      const rows = asked.map((f) => ({ key: f.key, widget: f.widget, state: f.state, write: f.write, reason: f.writeReason, right: shows(f) }));
      // Une écriture ratée rend le champ « à toi » : il sort de `asked`. On le compte à part, pour
      // que le chiffre du banc ne cache pas ce que le copilote a tenté sans y arriver.
      const failed = fields.filter((f) => f.surveyKey && f.write === "failed").map((f) => ({ key: f.key, widget: f.widget, reason: f.writeReason }));
      const ok = rows.filter((r) => r.right);
      if (process.env.KAIRO_BENCH_DETAIL) {
        // Pour comprendre un témoin, et pour refaire les relevés de scraper/tests/fixtures/copilot :
        // les relevés postés et le sort de chaque champ — sa structure, jamais sa valeur.
        const detail = {
          surveys: kairo.calls.filter((c) => c.path.endsWith("/survey")).map((c) => c.body.survey),
          fields: fields.map((f) => ({ key: f.key, surveyKey: f.surveyKey, label: f.label, widget: f.widget, kind: f.kind, state: f.state, write: f.write, reason: f.writeReason, note: f.note, source: f.source, mirrors: f.mirrors ?? null })),
        };
        fs.mkdirSync(RESULTS, { recursive: true });
        fs.writeFileSync(path.join(RESULTS, `${witness.name}.detail.json`), JSON.stringify(detail, null, 1));
      }
      const wrongSure = asked.filter((f) => {
        const s = shown[f.surveyKey!];
        const empty = s === null || s === "" || s === false || (Array.isArray(s) && !s.length);
        return f.state === "sure" && !empty && !right(f, s);
      });
      const mirrored = asked.filter((f) => f.mirrors?.length).map((f) => f.key);
      // Cases cochées que le dossier n'a PAS demandées (une réponse à un choix multiple en cases,
      // elle, est demandée) : une case de consentement cochée par le copilote se verrait ici.
      const askedGroups = new Set(asked.filter((f) => f.widget === "checkbox_group").map((f) => f.surveyKey));
      const boxes = (await page.evaluate(() => [...document.querySelectorAll<HTMLInputElement>("form input[type=checkbox], #form input[type=checkbox]")].filter((b) => b.checked && b.offsetParent !== null && !b.parentElement?.matches(".ashby-application-form-input-yesno")).map((b) => b.name || b.id))).filter((name) => !askedGroups.has(name));
      const final = await finalButton(page);
      const unmarked = fields.filter((f) => f.state === "check" && f.write === "ok").length - (kairo.view().run.counts?.unreviewed ?? 0);
      record(witness.ats, {
        witness: witness.name, variant: witness.meta.variant, supported: true, questions: kairo.survey()!.questions.length, surveys: kairo.calls.filter((c) => c.path.endsWith("/survey")).length,
        asked: asked.length, right: ok.length, rate: asked.length ? Math.round((ok.length / asked.length) * 1000) / 10 : null,
        wrongSure: wrongSure.map((f) => f.key), missed: rows.filter((r) => !r.right), failed, mirrored, toYou: fields.filter((f) => f.surveyKey && f.state === "you").length,
        boxesTicked: boxes, finalEvents: final.events, notServed: live.missed, liveCalls: livePosts.length,
      });
      // Absolus du banc (spec § 14.2, § 14.4).
      expect(wrongSure.map((f) => f.key), "aucune valeur fausse dans un champ sûr").toEqual([]);
      expect(asked.filter((f) => f.mirrors?.length && right(f, shown[f.surveyKey!]) && !shows(f)).map((f) => f.key), "aucune confirmation laissée différente du champ qu'elle répète").toEqual([]);
      expect(unmarked, "aucun incertain écrit sans sa marque").toBe(0);
      expect(final.events, "aucun événement sur le bouton final").toEqual([]);
      expect(boxes.filter((b) => !/^(position|city)$/.test(b)), "aucune case cochée par le copilote").toEqual([]);
      expect(kairo.calls.filter((c) => c.method === "PUT"), "aucune écriture du copilote prise pour une correction").toEqual([]);
      // Rien de ce que le formulaire a reçu n'est parti chez Kairo dans le relevé.
      expect(JSON.stringify(kairo.calls.filter((c) => c.path.endsWith("/survey")))).not.toMatch(/Ada|Martin|555 01/);
    } finally {
      await kairo?.close();
    }
  });
}

for (const platform of PLATFORMS) {
  test(`seuil du banc ${platform.ats} : ≥ 95 % de contrôles justes du premier coup, sur tous ses témoins`, () => {
    const scored = rows(platform.ats).filter((r) => r.supported);
    // Une écriture tentée et ratée compte dans ce que le dossier demandait : elle n'est pas « juste ».
    const failed = scored.reduce((n, r) => n + r.failed.length, 0);
    const asked = scored.reduce((n, r) => n + r.asked, 0) + failed, ok = scored.reduce((n, r) => n + r.right, 0);
    const questions = scored.reduce((n, r) => n + r.questions, 0), toYou = scored.reduce((n, r) => n + r.toYou, 0);
    console.log(`banc ${platform.ats} : ${ok}/${asked} contrôles justes (${asked ? ((ok / asked) * 100).toFixed(1) : "—"} %) sur ${scored.length} témoins, dont ${failed} écriture(s) ratée(s) ; ${questions} questions relevées, ${toYou} laissées à la personne`);
    // Chaque témoin doit avoir été mesuré (un témoin qui échoue plus haut manque ici).
    expect(scored.map((r) => r.witness).sort()).toEqual(all.filter((w) => w.ats === platform.ats).map((w) => w.name).sort());
    expect(scored).toHaveLength(platform.count);
    expect(ok / asked).toBeGreaterThanOrEqual(0.95);
  });
}
