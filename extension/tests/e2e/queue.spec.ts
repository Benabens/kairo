/**
 * La file « À envoyer », de bout en bout (chantier 3) : un lot dont les candidatures passent
 * UNE PAR UNE devant la personne. Ce que ces essais tiennent : la file n'ouvre qu'un onglet à
 * la fois ; la suivante ne s'ouvre que sur son geste ; une candidature passée ne revient pas
 * dans cette file ; un lot ordinaire, lui, s'ouvre toujours en entier.
 */
import type { Page } from "@playwright/test";
import { OFFLINE_ARGS } from "../../bench/replay";
import { unnamedControls, weakText } from "./a11y";
import { expect, FAKE_PORT, test, type Ext } from "./extension";
import { BATCH, startFakeKairo, type FakeKairo } from "./fake-kairo";

test.use({ extArgs: OFFLINE_ARGS.map((a) => `${a} , EXCLUDE 127.0.0.1`) });
test.setTimeout(60_000);

const form = (board: string, id: string): string => `https://boards.greenhouse.io/embed/job_app?for=${board}&token=${id}`;
const SECOND = "55555555-5555-4555-8555-555555555555";
const THIRD = "66666666-6666-4666-8666-666666666666";

let kairo: FakeKairo;
test.beforeEach(async () => {
  kairo = await startFakeKairo({
    port: FAKE_PORT,
    openUrl: form("acme", "4012345"),
    jobRef: "acme/4012345",
    job: { title: "Software Engineering Intern", company: "Acme", location: "Zurich, CH" },
    queue: [
      { id: SECOND, openUrl: form("acme", "4012346"), jobRef: "acme/4012346", job: { title: "Data Intern", company: "Acme", location: "Zurich, CH" } },
      { id: THIRD, openUrl: form("globex", "77"), jobRef: "globex/77", job: { title: "Quant Research Intern", company: "Globex", location: "London, UK" } },
    ],
    brain: () => ({}),
  });
});
test.afterEach(async () => {
  await kairo.close();
});

/** La fiche de Kairo (seule origine que l'extension écoute) dit quelque chose à l'extension. */
async function fromKairo(ext: Ext): Promise<(message: unknown) => Promise<unknown>> {
  // Les formulaires eux-mêmes ne sont pas l'objet de l'essai : une page vide à leur adresse.
  await ext.context.route("https://boards.greenhouse.io/**", (route) => route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: "<!doctype html><title>Annonce</title>" }));
  const site = `http://127.0.0.1:${FAKE_PORT}/fiche`;
  await ext.context.route(site, (route) => route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: "<!doctype html><title>Kairo</title>" }));
  const fiche = await ext.context.newPage();
  await fiche.goto(site);
  return (message) => fiche.evaluate(([id, m]) => new Promise((done) => chrome.runtime.sendMessage(id as string, m, done)), [ext.id, message] as const);
}

/** Les remplissages rattachés à un onglet, dans l'ordre d'ouverture. */
const boundRuns = (ext: Ext): Promise<string[]> =>
  ext.sw.evaluate(async () => {
    const all = await chrome.storage.session.get(null);
    return Object.entries(all).filter(([key]) => key.startsWith("tab:")).sort(([a], [b]) => Number(a.slice(4)) - Number(b.slice(4))).map(([, value]) => (value as { runId: string }).runId);
  });

/** L'onglet qu'une action ouvre, chargé pour de bon (Playwright ne sert pas la première navigation d'un onglet ouvert par l'extension). */
async function opened(ext: Ext, action: () => Promise<unknown>, url: string): Promise<Page> {
  const opening = ext.context.waitForEvent("page");
  await action();
  const page = await opening;
  await page.goto(url);
  return page;
}

test("la file n'ouvre qu'une candidature à la fois ; la suivante vient sur le geste de la personne", async ({ ext }) => {
  const say = await fromKairo(ext);
  let reply: unknown;
  const first = await opened(ext, async () => void (reply = await say({ type: "kairo:queue", batchId: BATCH })), form("acme", "4012345"));
  expect(reply).toEqual({ ok: true, opened: 1, queued: 3 });
  // Un seul onglet, rattaché au premier remplissage du lot.
  expect(await boundRuns(ext)).toEqual([kairo.runId]);

  const panel = await ext.panel(first);
  await expect(panel.getByText("File · 1 sur 3")).toBeVisible();
  await expect(panel.getByText("Ensuite : Acme · Data Intern")).toBeVisible();
  // La barre de file se lit comme le reste du panneau : ≥ 4,5:1, ≥ 11 px, chaque bouton nommé.
  expect(await weakText(panel)).toEqual([]);
  expect(await unnamedControls(panel)).toBe(0);
  // Rien n'est envoyé : la suivante se demande en « passant » celle-ci, qui reste à faire.
  await expect(panel.getByRole("button", { name: "Ouvrir la suivante" })).toHaveCount(0);
  const second = await opened(ext, () => panel.getByRole("button", { name: "Passer celle-ci" }).click(), form("acme", "4012346"));
  expect(await boundRuns(ext)).toEqual([kairo.runId, SECOND]);
  // Passée, pas abandonnée : elle vit toujours côté Kairo.
  expect(kairo.state()).not.toBe("abandoned");

  const panel2 = await ext.panel(second);
  await expect(panel2.getByText("File · 2 sur 3")).toBeVisible();
  await expect(panel2.getByText("Ensuite : Globex · Quant Research Intern")).toBeVisible();
  // La personne envoie celle-ci (constaté côté Kairo) : le panneau propose la suivante, en clair.
  kairo.send(SECOND);
  const third = await opened(ext, () => panel2.getByRole("button", { name: "Ouvrir la suivante" }).click(), form("globex", "77"));
  expect(await boundRuns(ext)).toEqual([kairo.runId, SECOND, THIRD]);

  const panel3 = await ext.panel(third);
  await expect(panel3.getByText("File · 3 sur 3")).toBeVisible();
  // La première, passée tout à l'heure, ne revient pas : c'était la dernière de cette file.
  await expect(panel3.getByText("C'est la dernière de la file.")).toBeVisible();
  await expect(panel3.getByRole("button", { name: /suivante|Passer/ })).toHaveCount(0);
});

test("un lot ordinaire s'ouvre toujours en entier : la file est une demande à part", async ({ ext }) => {
  const say = await fromKairo(ext);
  expect(await say({ type: "kairo:batch", batchId: BATCH })).toEqual({ ok: true, opened: 3 });
  expect((await boundRuns(ext)).sort()).toEqual([kairo.runId, SECOND, THIRD].sort());
});

test("une file que Kairo ne connaît pas, ou vide, n'ouvre rien", async ({ ext }) => {
  const say = await fromKairo(ext);
  expect(await say({ type: "kairo:queue", batchId: "99999999-9999-4999-8999-999999999999" })).toEqual({ ok: true, opened: 0, queued: 0 });
  expect(await boundRuns(ext)).toEqual([]);
});
