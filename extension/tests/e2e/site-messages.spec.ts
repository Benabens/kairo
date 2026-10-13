/**
 * Ce que le site de Kairo dit à l'extension reçoit TOUJOURS une réponse (test réel du 13/10).
 *
 * L'incident : l'extension « ne répondait plus » au site (« The message port closed before a
 * response was received »), et s'est remise à répondre après un rechargement. Cause établie par
 * un essai avec la vraie extension : chargée depuis un dossier, puis reconstruite, elle garde son
 * ANCIEN service worker tant qu'on ne la recharge pas, même après une relance de Chrome — et un
 * service worker laisse sans réponse un message qu'il ne connaît pas. Le site prenait ce silence
 * pour « extension absente ».
 *
 * Ce que ces essais tiennent, pour les versions à venir : un message inconnu, une panne de
 * Kairo, une erreur interne — chacun rend une réponse que le site sait lire. Et le ping dit si
 * l'extension est connectée à un compte, pour qu'aucun lot ne soit créé pour rien.
 */
import { OFFLINE_ARGS } from "../../bench/replay";
import { expect, FAKE_PORT, test, type Ext } from "./extension";
import { BATCH, startFakeKairo, type FakeKairo } from "./fake-kairo";

test.use({ extArgs: OFFLINE_ARGS.map((a) => `${a} , EXCLUDE 127.0.0.1`) });

let kairo: FakeKairo;
test.beforeEach(async () => {
  kairo = await startFakeKairo({
    port: FAKE_PORT,
    openUrl: "https://boards.greenhouse.io/embed/job_app?for=acme&token=4012345",
    jobRef: "acme/4012345",
    job: { title: "Software Engineering Intern", company: "Acme", location: "Zurich, CH" },
    brain: () => ({}),
  });
});
test.afterEach(async () => {
  await kairo.close().catch(() => undefined);
});

interface Heard {
  reply: unknown;
  /** Ce que Chrome dit quand personne n'a répondu. */
  silence: string | null;
}

/** La fiche de Kairo parle à l'extension ; rend sa réponse, ou le silence, en 5 s au plus. */
async function fromKairo(ext: Ext): Promise<(message: unknown) => Promise<Heard>> {
  const site = `http://127.0.0.1:${FAKE_PORT}/fiche`;
  await ext.context.route(site, (route) => route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: "<!doctype html><title>Kairo</title>" }));
  const fiche = await ext.context.newPage();
  await fiche.goto(site);
  return (message) =>
    fiche.evaluate(
      ([id, m]) =>
        new Promise<Heard>((done) => {
          const timer = setTimeout(() => done({ reply: null, silence: "aucune réponse en 5 s" }), 5000);
          chrome.runtime.sendMessage(id as string, m, (reply) => {
            clearTimeout(timer);
            done({ reply: reply ?? null, silence: chrome.runtime.lastError?.message ?? null });
          });
        }),
      [ext.id, message] as const,
    );
}

test("un message que cette version ne connaît pas : elle le dit, au lieu de se taire", async ({ ext }) => {
  const say = await fromKairo(ext);
  const heard = await say({ type: "kairo:une-demande-de-demain", batchId: BATCH });
  expect(heard.silence).toBeNull();
  expect(heard.reply).toMatchObject({ ok: false, code: "unsupported" });
  // Sa version voyage avec la réponse : le site peut dire laquelle mettre à jour.
  expect((heard.reply as { version?: string }).version).toMatch(/^\d+\.\d+\.\d+/);
});

test("une demande mal formée (identifiant qui n'en est pas un) : refusée en clair", async ({ ext }) => {
  const say = await fromKairo(ext);
  for (const message of [{ type: "kairo:batch", batchId: "pas-un-identifiant" }, { type: "kairo:run" }, { type: "kairo:queue", batchId: 42 }, {}, null]) {
    const heard = await say(message);
    expect(heard.silence, JSON.stringify(message)).toBeNull();
    expect(heard.reply, JSON.stringify(message)).toMatchObject({ ok: false });
  }
});

test("le ping dit si l'extension est connectée à un compte", async ({ ext }) => {
  const say = await fromKairo(ext);
  expect((await say({ type: "kairo:ping" })).reply).toMatchObject({ ok: true, paired: true });
  await ext.sw.evaluate(async () => {
    await chrome.storage.session.remove(["access_token", "expires_at"]);
    await chrome.storage.local.remove(["refresh_token", "email"]);
  });
  expect((await say({ type: "kairo:ping" })).reply).toMatchObject({ ok: true, paired: false });
});

test("Chrome vient d'être relancé (plus de jeton d'accès) et Kairo est injoignable : une réponse, pas le silence — et la connexion est gardée", async ({ ext }) => {
  const say = await fromKairo(ext);
  // Après une relance, il ne reste que le jeton de rafraîchissement (le jeton d'accès vit en mémoire de session).
  await ext.sw.evaluate(() => chrome.storage.session.remove(["access_token", "expires_at"]));
  await kairo.close();
  for (const message of [{ type: "kairo:batch", batchId: BATCH }, { type: "kairo:queue", batchId: BATCH }, { type: "kairo:run", runId: BATCH }]) {
    const heard = await say(message);
    expect(heard.silence, message.type).toBeNull();
    expect(heard.reply, message.type).toMatchObject({ ok: false, code: "offline" });
  }
  // Une panne de réseau n'est pas une déconnexion : rien n'est effacé, aucun code ne sera redemandé.
  expect(await ext.sw.evaluate(async () => (await chrome.storage.local.get("refresh_token")).refresh_token)).toBe("rafraichissement-banc");
});

test("ouvrir un lot : l'extension donne un signe de vie pour le remplissage dont elle ouvre l'onglet, sans en changer l'état", async ({ ext }) => {
  // Sans lui, un remplissage en mode générique (aucun script de page avant le oui de la personne)
  // passerait pour jamais ouvert, et serait abandonné pendant qu'elle se connecte sur le site.
  await ext.context.route("https://boards.greenhouse.io/**", (route) => route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: "<!doctype html><title>Annonce</title>" }));
  const say = await fromKairo(ext);
  expect((await say({ type: "kairo:batch", batchId: BATCH })).reply).toMatchObject({ ok: true, opened: 1 });
  // Un PATCH vide : le serveur y lit « vivant », l'état du remplissage ne bouge pas (c'est la page qui le fera avancer).
  await expect.poll(() => kairo.calls.filter((c) => c.method === "PATCH").map((c) => c.body), { timeout: 5000 }).toContainEqual({});
});
