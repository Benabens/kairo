/** Copilote de candidature (jalon S1) — les routes `/api/copilot/*`, appelées comme Next les
 * appelle (un `Request`, des paramètres), devant une fausse base en mémoire qui tient la place
 * de Supabase : RLS par compte, gardes et index des migrations 080 / 081 / 084, droits, RPC.
 * Ce que chaque route répond vient de la spec (docs/COPILOT-SPEC.md § 6.3, § 9.5, § 10, § 12).
 * `npm test`. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, it } from "node:test";
import { FakeDb, rawDossier, type Row } from "./copilot-fixture.mts";

// `server-only` est un marqueur pour le bundler de Next : importé hors de lui, il lève. Le
// neutraliser ne remplace aucun module de l'app — la chaîne route → serveur → fonctions pures
// tourne en entier, seule la base est une doublure.
const require = createRequire(import.meta.url);
const marker = require.resolve("server-only");
require.cache[marker] = { id: marker, filename: marker, loaded: true, exports: {} } as unknown as NodeJS.Module;

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test-project.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
process.env.ALLOWED_EMAIL = "ben@example.com";
delete process.env.DEV_SKIP_AUTH;

const S = await import("../copilot-server");
const R = {
  config: await import("../../app/api/copilot/config/route"),
  batches: await import("../../app/api/copilot/batches/route"),
  runs: await import("../../app/api/copilot/runs/route"),
  run: await import("../../app/api/copilot/runs/[id]/route"),
  survey: await import("../../app/api/copilot/runs/[id]/survey/route"),
  fields: await import("../../app/api/copilot/runs/[id]/fields/route"),
  field: await import("../../app/api/copilot/runs/[id]/fields/[key]/route"),
  review: await import("../../app/api/copilot/runs/[id]/fields/[key]/review/route"),
  submitted: await import("../../app/api/copilot/runs/[id]/submitted/route"),
  abandon: await import("../../app/api/copilot/runs/[id]/abandon/route"),
  authStart: await import("../../app/api/copilot/auth/start/route"),
  authVerify: await import("../../app/api/copilot/auth/verify/route"),
  authRefresh: await import("../../app/api/copilot/auth/refresh/route"),
  pairing: await import("../../app/api/copilot/auth/pairing/route"),
  pair: await import("../../app/api/copilot/auth/pair/route"),
  pairings: await import("../../app/api/copilot/auth/pairings/route"),
  pairingOne: await import("../../app/api/copilot/auth/pairings/[id]/route"),
  logout: await import("../../app/api/copilot/auth/logout/route"),
  attestations: await import("../../app/api/copilot/attestations/route"),
  documents: await import("../../app/api/copilot/documents/route"),
  document: await import("../../app/api/copilot/documents/[kind]/route"),
  attestation: await import("../../app/api/copilot/attestations/[type]/route"),
  retain: await import("../../app/api/copilot/runs/[id]/fields/[key]/retain/route"),
  answers: await import("../../app/api/copilot/answers/route"),
};
const { updateSession } = await import("../supabase-middleware");
const { NextRequest } = await import("next/server");

const BEN = "18142fb3-2c50-439b-b672-07f75ea2f332";
const ALICE = "a11ce000-0000-4000-8000-0000000a11ce";
const APP = "aaaaaaaa-0000-4000-8000-000000000001";
const APP_NO_FORM = "aaaaaaaa-0000-4000-8000-000000000002";
const APP_ALICE = "aaaaaaaa-0000-4000-8000-0000000a11ce";
const OPP = "0bbbbbbb-0000-4000-8000-000000000001";
const OPP_NO_FORM = "0bbbbbbb-0000-4000-8000-000000000002";
const NOW = "2026-10-07T10:00:30.000Z";

type Handler = (request: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;
interface CallOptions { token?: string | null; body?: unknown; params?: Record<string, string> }

let db: FakeDb;
let restore: () => void;

/** Appelle une route comme le ferait l'extension ; rend le statut et le corps JSON. */
async function call(handler: unknown, method: string, path: string, opts: CallOptions = {}): Promise<[number, Row]> {
  const token = opts.token === undefined ? "tok-ben" : opts.token;
  const headers = new Headers();
  if (token) headers.set("authorization", `Bearer ${token}`);
  if (opts.body !== undefined) headers.set("content-type", "application/json");
  const request = new Request(`https://kairocareer.app/api/copilot${path}`, {
    method, headers, body: opts.body === undefined ? undefined : typeof opts.body === "string" ? opts.body : JSON.stringify(opts.body),
  });
  const res = await (handler as Handler)(request, { params: Promise.resolve(opts.params ?? {}) });
  return [res.status, (await res.json()) as Row];
}

const application = (id: string, userId: string, opportunityId: string, dossier: unknown): Row => ({
  id, user_id: userId, opportunity_id: opportunityId, status: "saved", apply_status: dossier ? "drafted" : null, approved_at: null,
  dossier, dossier_hash: null, submitted_at: null, current_step: null, updated_at: db.now(),
});

/** Lance un lot ; rend les identifiants de ses remplissages, dans l'ordre. */
async function start(ids: string[] = [APP], token = "tok-ben"): Promise<string[]> {
  const [status, body] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: ids }, token });
  assert.equal(status, 201);
  return (body.runs as Row[]).map((r) => String(r.id));
}
const runRow = (id: string): Row => db.tables.copilot_run.find((r) => r.id === id)!;
const appRow = (id = APP): Row => db.tables.application.find((r) => r.id === id)!;
const NOT_FOUND = [404, { error: { code: "not_found", message: "Remplissage introuvable." } }];

beforeEach(() => {
  process.env.KAIRO_SIGNUP_OPEN = "1";
  db = new FakeDb();
  db.tokens.set("tok-ben", { sub: BEN, email: "ben@example.com", session: "51700000-0000-4000-8000-00000000be17" });
  db.tokens.set("tok-alice", { sub: ALICE, email: "alice@example.com", session: "51700000-0000-4000-8000-0000000a11ce" });
  db.emails.set(BEN, "ben@example.com").set(ALICE, "alice@example.com");
  db.tables.application.push(
    application(APP, BEN, OPP, rawDossier()),
    // Suivie au kanban, dossier pas encore préparé : ni adresse de formulaire, ni intitulé.
    application(APP_NO_FORM, BEN, OPP_NO_FORM, null),
    application(APP_ALICE, ALICE, OPP, rawDossier()),
  );
  db.tables.my_opportunity.push(
    { id: OPP, url: "https://www.pinterestcareers.com/jobs/7001", title: "Software Engineering Intern", company: "Pinterest", location: "Zurich" },
    { id: OPP_NO_FORM, url: "https://www.linkedin.com/jobs/view/42", title: "Quant Intern", company: "Optiver", location: "Amsterdam" },
  );
  restore = S.setCopilotDeps({ client: (token) => db.client(token) as never, now: () => new Date(NOW), pair: (code) => db.pairFunction(code) });
});
afterEach(() => restore());

describe("GET /config", () => {
  it("rend la configuration du dépôt : version minimale, coupe-circuit vides, envoi auto éteint", async () => {
    assert.deepEqual(await call(R.config.GET, "GET", "/config"), [200, {
      minExtensionVersion: "0.1.0", disabledProviders: [], marksDisabled: [], autosend: { enabled: false, certified: [] },
    }]);
  });
});

describe("paywall : sans abonnement en cours, l'extension est fermée comme le reste", () => {
  it("402 « abonnement requis » sur une route du copilote ; la déconnexion de l'extension passe toujours", async () => {
    db.unpaid.add(ALICE);
    const [status, body] = await call(R.config.GET, "GET", "/config", { token: "tok-alice" });
    assert.equal(status, 402);
    assert.equal((body as { error: { code: string } }).error.code, "subscription_required");
    assert.match((body as { error: { message: string } }).error.message, /abonne-toi/);
    assert.deepEqual(await call(R.logout.POST, "POST", "/auth/logout", { token: "tok-alice" }), [200, { ok: true }]);
    // Ben (propriétaire) n'est pas concerné.
    assert.equal((await call(R.config.GET, "GET", "/config"))[0], 200);
  });
});

describe("identité : un jeton d'accès Supabase, ou rien", () => {
  it("sans jeton, jeton inconnu, ou en-tête qui n'est pas un Bearer : 401, et la base n'est pas interrogée", async () => {
    const refused = [401, { error: { code: "unauthenticated", message: "Connecte-toi à Kairo pour continuer." } }];
    assert.deepEqual(await call(R.config.GET, "GET", "/config", { token: null }), refused);
    assert.deepEqual(await call(R.config.GET, "GET", "/config", { token: "tok-inconnu" }), refused);
    const basic = new Request("https://kairocareer.app/api/copilot/config", { headers: { authorization: "Basic dG9rLWJlbg==" } });
    assert.equal((await R.config.GET(basic)).status, 401);
    assert.deepEqual(db.calls, []);
  });

  it("jeton refusé par la base après coup : expiré = 401 (l'extension se rafraîchit) ; horloge en avance = 503 (elle réessaie)", async () => {
    const [id] = await start();
    const get = () => call(R.run.GET, "GET", `/runs/${id}`, { params: { id } });
    db.failNext = { code: "PGRST301", message: "JWT expired" };
    assert.deepEqual(await get(), [401, { error: { code: "unauthenticated", message: "Connecte-toi à Kairo pour continuer." } }]);
    // Constaté en prod (25/09) : 2 s après un rafraîchissement, PostgREST refuse un jeton pourtant valide.
    db.failNext = { code: "PGRST303", message: "JWT issued at future" };
    assert.deepEqual(await get(), [503, { error: { code: "server", message: "Kairo est injoignable pour l'instant. Réessaie." } }]);
    assert.equal((await get())[0], 200);
  });

  it("une erreur imprévue de la base : 500 sans détail, et le journal n'en garde que le code", async () => {
    const [id] = await start();
    const logged: string[] = [];
    const error = console.error;
    console.error = (...args: unknown[]) => { logged.push(args.map(String).join(" ")); };
    try {
      db.failNext = { code: "23514", message: 'new row violates check — Failing row contains (Benjamin, +33 6 00 00 00 00)' };
      assert.deepEqual(await call(R.run.GET, "GET", `/runs/${id}`, { params: { id } }), [500, {
        error: { code: "server", message: "Kairo n'a pas pu répondre. Réessaie dans un instant." },
      }]);
    } finally {
      console.error = error;
    }
    assert.deepEqual(logged, ["[copilot] GET run : 23514"]);
  });

  it("inscriptions fermées : seul le propriétaire entre, même avec un jeton valide", async () => {
    delete process.env.KAIRO_SIGNUP_OPEN;
    assert.equal((await call(R.config.GET, "GET", "/config", { token: "tok-alice" }))[0], 401);
    assert.equal((await call(R.config.GET, "GET", "/config", { token: "tok-ben" }))[0], 200);
  });
});

describe("POST /batches : un lot et ses remplissages", () => {
  it("crée le lot et un remplissage par candidature, dans l'ordre demandé, chacun avec l'adresse à ouvrir", async () => {
    const [status, body] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP_NO_FORM, APP], label: "Stages été 2027" } });
    assert.equal(status, 201);
    const batch = db.tables.copilot_batch[0];
    assert.deepEqual([db.tables.copilot_batch.length, batch.label, batch.user_id, body.batchId], [1, "Stages été 2027", BEN, batch.id]);
    const runs = body.runs as Row[];
    assert.deepEqual(runs.map((r) => [r.applicationId, r.position, r.state, r.batchId]), [[APP_NO_FORM, 0, "queued", batch.id], [APP, 1, "queued", batch.id]]);
    // Formulaire connu du dossier : on l'ouvre. Sinon : l'annonce, lue par la vue du compte.
    assert.deepEqual(runs[1], {
      id: db.tables.copilot_run[1].id, applicationId: APP, batchId: batch.id, position: 1, state: "queued", blockedReason: null,
      provider: null, openUrl: "https://job-boards.greenhouse.io/pinterest/jobs/7001", formUrl: null, jobRef: "pinterest/7001", stepIndex: 0, stepCount: null, counts: null,
      job: { title: "Software Engineering Intern", company: "Pinterest", location: "Zurich" }, createdAt: db.tables.copilot_run[1].created_at,
    });
    // Aucune annonce Greenhouse identifiable : aucune page ne pourra s'y rattacher.
    assert.deepEqual([runs[0].openUrl, runs[0].jobRef, runs[0].job], ["https://www.linkedin.com/jobs/view/42", null, { title: "Quant Intern", company: "Optiver", location: "Amsterdam" }]);
    assert.deepEqual(db.tables.copilot_run.map((r) => r.user_id), [BEN, BEN]);
  });

  it("formulaire hébergé par l'employeur (Jane Street) : l'adresse à ouvrir est la sienne, pas celle de Greenhouse", async () => {
    const jane = rawDossier();
    jane.job = { provider: "greenhouse", board: "janestreet", gh_id: "8589868002", title: "Software Engineer", company: "Jane Street", location: "London", url: null, employment_type: null, duration: null, apply_urls: ["https://boards.greenhouse.io/embed/job_app?for=janestreet&token=8589868002", "https://job-boards.greenhouse.io/janestreet/jobs/8589868002"] };
    appRow().dossier = jane;
    const [, body] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP] } });
    assert.equal((body.runs as Row[])[0].openUrl, "https://www.janestreet.com/join-jane-street/apply/8589868002/?gh_jid=8589868002");
  });

  it("pas encore de dossier : l'identité de l'annonce vient de l'offre que CE compte lit", async () => {
    Object.assign(db.tables.my_opportunity.find((o) => o.id === OPP_NO_FORM)!, { source: "ats:greenhouse:optiver", url: "https://job-boards.greenhouse.io/optiver/jobs/42" });
    const [, body] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP_NO_FORM] } });
    assert.equal((body.runs as Row[])[0].jobRef, "optiver/42");
  });

  it("adresse à ouvrir : le formulaire du dossier, sinon l'offre si greenhouse.io la sert, sinon le formulaire de Greenhouse, sinon l'offre", async () => {
    const offer = db.tables.my_opportunity.find((o) => o.id === OPP_NO_FORM)!;
    const open = async (): Promise<unknown> => {
      db.tables.copilot_run.length = 0;
      db.tables.copilot_batch.length = 0;
      const [, body] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP_NO_FORM] } });
      return (body.runs as Row[])[0].openUrl;
    };
    // L'offre vit sur le site de l'employeur (constaté le 09/10 : HRT, Databricks) : l'extension
    // n'y tourne pas — c'est le formulaire que Greenhouse sert pour ce board et ce numéro.
    Object.assign(offer, { source: "ats:greenhouse:wehrtyou", url: "https://www.hudsonrivertrading.com/hrt-job/data-scientist-intern-2027/?gh_jid=8257369" });
    assert.equal(await open(), "https://job-boards.greenhouse.io/embed/job_app?for=wehrtyou&token=8257369");
    // L'offre est déjà servie par greenhouse.io (board US ou EU) : elle, telle quelle.
    for (const url of ["https://job-boards.greenhouse.io/optiver/jobs/42", "https://job-boards.eu.greenhouse.io/imc/jobs/4567", "https://boards.greenhouse.io/optiver/jobs/42"]) {
      Object.assign(offer, { source: "ats:greenhouse:optiver", url });
      assert.equal(await open(), url);
    }
    // Un domaine qui RESSEMBLE à Greenhouse n'est pas Greenhouse : on ouvre le vrai formulaire.
    for (const url of ["https://greenhouse.io.evil.test/optiver/jobs/42", "https://evilgreenhouse.io/optiver/jobs/42", "http://job-boards.greenhouse.io/optiver/jobs/42"]) {
      Object.assign(offer, { source: "ats:greenhouse:optiver", url });
      assert.equal(await open(), "https://job-boards.greenhouse.io/embed/job_app?for=optiver&token=42", url);
    }
    // Employeur qui héberge son formulaire, sans dossier : son adresse à lui.
    Object.assign(offer, { source: "ats:greenhouse:janestreet", url: "https://www.janestreet.com/join-jane-street/position/8589868002/?gh_jid=8589868002" });
    assert.equal(await open(), "https://www.janestreet.com/join-jane-street/apply/8589868002/?gh_jid=8589868002");
    // Aucune annonce Greenhouse identifiable : l'offre, si c'est une adresse web — sinon rien.
    Object.assign(offer, { source: "jobspy:linkedin", url: "https://www.linkedin.com/jobs/view/42" });
    assert.equal(await open(), "https://www.linkedin.com/jobs/view/42");
    Object.assign(offer, { source: "jobspy:linkedin", url: "javascript:alert(1)" });
    assert.equal(await open(), null);
  });

  it("le formulaire du dossier passe avant tout le reste", async () => {
    // Le dossier a retenu SON formulaire : l'offre, même servie par greenhouse.io, ne le remplace pas.
    const [, body] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP] } });
    assert.equal((body.runs as Row[])[0].openUrl, "https://job-boards.greenhouse.io/pinterest/jobs/7001");
    const hrt = rawDossier();
    hrt.job = { provider: "greenhouse", board: "wehrtyou", gh_id: "8257369", title: "Data Scientist Intern", company: "HRT", location: "London", url: null, employment_type: null, duration: null, form_url: "https://boards.greenhouse.io/embed/job_app?for=wehrtyou&token=8257369", apply_urls: [] };
    appRow().dossier = hrt;
    db.tables.copilot_run.length = 0;
    const [, again] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP] } });
    assert.equal((again.runs as Row[])[0].openUrl, "https://boards.greenhouse.io/embed/job_app?for=wehrtyou&token=8257369");
    // Même quand l'offre est relue (le dossier ne dit pas le lieu) et qu'elle est servie par greenhouse.io.
    (hrt.job as Row).location = null;
    Object.assign(db.tables.my_opportunity.find((o) => o.id === appRow().opportunity_id)!, { source: "ats:greenhouse:wehrtyou", url: "https://job-boards.greenhouse.io/wehrtyou/jobs/8257369", location: "London" });
    db.tables.copilot_run.length = 0;
    const [, third] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP] } });
    assert.deepEqual([(third.runs as Row[])[0].openUrl, ((third.runs as Row[])[0].job as Row).location], ["https://boards.greenhouse.io/embed/job_app?for=wehrtyou&token=8257369", "London"]);
  });

  it("le libellé est facultatif", async () => {
    const [status] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP] } });
    assert.deepEqual([status, db.tables.copilot_batch[0].label], [201, null]);
  });

  it("entre 1 et 15 candidatures, chacune une fois, par son identifiant ; sinon rien n'est créé", async () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `aaaaaaaa-0000-4000-8000-${String(100 + i).padStart(12, "0")}`);
    const bad: unknown[] = [
      { application_ids: [] }, { application_ids: ids(16) }, { application_ids: [APP, APP] }, { application_ids: ["pas-un-uuid"] },
      { application_ids: APP }, {}, { application_ids: [APP], label: "L".repeat(81) }, { application_ids: [APP], label: 12 },
    ];
    for (const body of bad) {
      const [status, json] = await call(R.batches.POST, "POST", "/batches", { body });
      assert.deepEqual([status, (json.error as Row).code], [400, "invalid"], JSON.stringify(body).slice(0, 60));
    }
    assert.deepEqual(await call(R.batches.POST, "POST", "/batches", { body: "{pas du json" }), [400, { error: { code: "invalid", message: "Requête illisible." } }]);
    assert.deepEqual([db.tables.copilot_batch.length, db.tables.copilot_run.length], [0, 0]);
  });

  it("la candidature d'un autre compte n'existe pas : 404, rien n'est créé", async () => {
    assert.deepEqual(await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP, APP_ALICE] } }), [404, { error: { code: "not_found", message: "Candidature introuvable." } }]);
    assert.deepEqual([db.tables.copilot_batch.length, db.tables.copilot_run.length], [0, 0]);
  });

  it("rouvrir une candidature dont le remplissage vit encore le REPREND : rien n'est créé (constat du 09/10 : onglet fermé, impasse)", async () => {
    const [, first] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP] } });
    const run = db.tables.copilot_run[0];
    for (const state of ["interrupted", "review", "blocked", "unconfirmed", "queued"]) {
      run.state = state;
      const [status, body] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP] } });
      assert.deepEqual([status, body.resumed, body.batchId, (body.runs as Row[]).map((r) => [r.id, r.state, r.openUrl])], [
        200, true, first.batchId, [[run.id, state, "https://job-boards.greenhouse.io/pinterest/jobs/7001"]],
      ], state);
    }
    assert.deepEqual([db.tables.copilot_batch.length, db.tables.copilot_run.length], [1, 1]);
    // Le remplissage d'un AUTRE compte sur sa propre candidature n'est jamais rendu.
    const [status] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP_ALICE] } });
    assert.equal(status, 404);
  });

  it("un remplissage interrompu ne bloque plus un nouveau lot : il le rejoint, les autres naissent (bug signalé : 409 pour tout le lot)", async () => {
    assert.equal((await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP] } }))[0], 201);
    const old = db.tables.copilot_run[0];
    old.state = "interrupted";
    const [status, body] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP_NO_FORM, APP] } });
    assert.equal(status, 201);
    const runs = body.runs as Row[];
    // Dans l'ordre demandé ; celui d'APP est le MÊME remplissage, avec son état — rien n'est recréé pour lui.
    assert.deepEqual(runs.map((r) => [r.applicationId, r.position, r.state, r.batchId]), [
      [APP_NO_FORM, 0, "queued", body.batchId],
      [APP, 1, "interrupted", body.batchId],
    ]);
    assert.equal(runs[1].id, old.id);
    assert.equal(body.resumed, undefined);
    assert.deepEqual([db.tables.copilot_batch.length, db.tables.copilot_run.length], [2, 2]);
    // Rejoué dans l'autre ordre : tout vit déjà, rien ne naît, personne n'est bloqué.
    const [again, second] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP, APP_NO_FORM] } });
    assert.equal(again, 201);
    assert.deepEqual((second.runs as Row[]).map((r) => [r.applicationId, r.position]), [[APP, 0], [APP_NO_FORM, 1]]);
    assert.equal(db.tables.copilot_run.length, 2);
    // Terminé (abandonné), le remplissage libère la candidature : un neuf naît.
    old.state = "abandoned";
    assert.equal((await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP] } }))[0], 201);
    assert.equal(db.tables.copilot_run.length, 3);
  });

  it("cadence par compte : au-delà de la règle de la base, 429 et rien n'est créé — le compte d'à côté n'est pas touché", async () => {
    db.rateRules.set("copilot_batch", 2);
    for (let i = 0; i < 2; i++) assert.equal((await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP] } }))[0] < 300, true);
    const before = [db.tables.copilot_batch.length, db.tables.copilot_run.length];
    assert.deepEqual(await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP_NO_FORM] } }), [429, {
      error: { code: "quota_exceeded", message: "Trop d'ouvertures en peu de temps. Réessaie dans quelques minutes." },
    }]);
    assert.deepEqual([db.tables.copilot_batch.length, db.tables.copilot_run.length], before);
    assert.equal((await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP_ALICE] }, token: "tok-alice" }))[0], 201);
  });

  it("base sans la règle de cadence (089 pas encore appliquée) : la route marche, la panne du compteur ne ferme rien", async () => {
    db.rateRules.clear();
    assert.equal((await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP] } }))[0], 201);
  });

  it("le remplissage vivant d'un AUTRE compte n'entre jamais dans mon lot", async () => {
    assert.equal((await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP_ALICE] }, token: "tok-alice" }))[0], 201);
    assert.equal((await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP, APP_ALICE] } }))[0], 404);
    assert.deepEqual(db.tables.copilot_run.map((r) => r.user_id), [ALICE]);
  });
});

describe("POST /batches : une offre vue sur un agrégateur s'ouvre sur son formulaire officiel (série du 13/10, point 14)", () => {
  const KEPT = "0bbbbbbb-0000-4000-8000-00000000cafe";
  const LEVER = "https://jobs.lever.co/optiver/0a1b2c3d-1111-4222-8333-444455556666";
  const open = async (token = "tok-ben"): Promise<Row> => {
    const [status, body] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [token === "tok-ben" ? APP_NO_FORM : APP_ALICE] }, token });
    assert.equal(status, 201);
    return (body.runs as Row[])[0];
  };
  const linkedin = (): Row => db.tables.my_opportunity.find((o) => o.id === OPP_NO_FORM)!;

  it("sans rien de plus : l'adresse de l'offre, comme avant — rien n'est deviné", async () => {
    const run = await open();
    assert.deepEqual([run.openUrl, run.jobRef], ["https://www.linkedin.com/jobs/view/42", null]);
  });

  it("le catalogue tient la même annonce sur une page carrière : c'est elle qui s'ouvre, et le remplissage lui est rattaché", async () => {
    db.tables.my_opportunity.push({ id: KEPT, source: "ats:greenhouse:optiver", url: "https://job-boards.greenhouse.io/optiver/jobs/42", title: "Quant Intern", company: "Optiver", location: "Amsterdam" });
    linkedin().duplicate_of = KEPT;
    const run = await open();
    assert.deepEqual([run.openUrl, run.jobRef], ["https://job-boards.greenhouse.io/optiver/jobs/42", "optiver/42"]);
    // Le poste montré reste celui que la personne suit.
    assert.deepEqual(run.job, { title: "Quant Intern", company: "Optiver", location: "Amsterdam" });
  });

  it("une ligne gardée que ce compte ne voit pas ne mène nulle part", async () => {
    db.tables.my_opportunity.push({ id: KEPT, source: "ats:greenhouse:optiver", url: "https://job-boards.greenhouse.io/optiver/jobs/42", only_for: ALICE });
    linkedin().duplicate_of = KEPT;
    assert.equal((await open()).openUrl, "https://www.linkedin.com/jobs/view/42");
  });

  it("l'adresse que la personne a donnée passe devant, même devant le catalogue", async () => {
    db.tables.my_opportunity.push({ id: KEPT, source: "ats:greenhouse:optiver", url: "https://job-boards.greenhouse.io/optiver/jobs/42" });
    linkedin().duplicate_of = KEPT;
    db.tables.application_official_form.push({ application_id: APP_NO_FORM, user_id: BEN, url: LEVER });
    const run = await open();
    assert.deepEqual([run.openUrl, run.jobRef], [`${LEVER}/apply`, "lever:optiver/0a1b2c3d-1111-4222-8333-444455556666"]);
  });

  it("un site que Kairo ne connaît pas : il s'ouvre, sans annonce reconnue (l'essentiel, après le oui de la personne)", async () => {
    db.tables.application_official_form.push({ application_id: APP_NO_FORM, user_id: BEN, url: "https://careers.sig.com/job/123/Quant-Intern" });
    const run = await open();
    assert.deepEqual([run.openUrl, run.jobRef], ["https://careers.sig.com/job/123/Quant-Intern", null]);
  });

  it("l'adresse donnée par un autre compte n'est jamais lue ; une adresse d'agrégateur glissée en base non plus", async () => {
    db.tables.application_official_form.push({ application_id: APP_NO_FORM, user_id: ALICE, url: LEVER });
    assert.equal((await open()).openUrl, "https://www.linkedin.com/jobs/view/42");
    db.tables.copilot_run.length = 0;
    db.tables.application_official_form.length = 0;
    db.tables.application_official_form.push({ application_id: APP_NO_FORM, user_id: BEN, url: "https://fr.indeed.com/viewjob?jk=abc" });
    assert.equal((await open()).openUrl, "https://www.linkedin.com/jobs/view/42");
  });

  it("base d'avant la migration 112 : rien ne casse, l'adresse de l'offre s'ouvre", async () => {
    db.without112 = true;
    assert.equal((await open()).openUrl, "https://www.linkedin.com/jobs/view/42");
  });

  it("l'adresse donnée passe aussi devant celle qu'un premier remplissage a laissée au dossier", async () => {
    // Elle a d'abord rempli un formulaire trouvé à la main ; elle indique ensuite la bonne page.
    const app = db.tables.application.find((a) => a.id === APP_NO_FORM)!;
    app.dossier = { version: 2, job: { provider: "generic", board: "careers.old.example", gh_id: "9", title: "Quant Intern", company: "Optiver", location: "Amsterdam", url: "https://careers.old.example/jobs/9", apply_urls: ["https://careers.old.example/jobs/9/apply"] }, fields: [] };
    assert.equal((await open()).openUrl, "https://careers.old.example/jobs/9/apply");
    db.tables.copilot_run.length = 0;
    db.tables.application_official_form.push({ application_id: APP_NO_FORM, user_id: BEN, url: LEVER });
    const run = await open();
    assert.deepEqual([run.openUrl, run.jobRef], [`${LEVER}/apply`, "lever:optiver/0a1b2c3d-1111-4222-8333-444455556666"]);
  });
});

describe("POST /batches : un remplissage que personne n'a ouvert n'est pas repris indéfiniment (test réel du 13/10 : lot orphelin)", () => {
  const later = (minutes: number) => S.setCopilotDeps({ now: () => new Date(Date.parse(NOW) + minutes * 60_000) });

  it("jamais ouvert par une extension depuis plus de 30 minutes : abandonné, et un remplissage neuf est créé", async () => {
    const [orphan] = await start();
    const undo = later(31);
    try {
      const [status, body] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP] } });
      assert.deepEqual([status, body.resumed], [201, undefined]);
      assert.equal(runRow(orphan).state, "abandoned");
      assert.notEqual((body.runs as Row[])[0].id, orphan);
    } finally {
      undo();
    }
  });

  it("avant 30 minutes, ou dès qu'une extension l'a touché : il est repris tel quel", async () => {
    const [young] = await start();
    let undo = later(29);
    try {
      const [, body] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP] } });
      assert.deepEqual([body.resumed, (body.runs as Row[])[0].id], [true, young]);
    } finally {
      undo();
    }
    // L'extension a ouvert l'onglet : ce remplissage vit, aussi vieux soit-il.
    await call(R.run.PATCH, "PATCH", `/runs/${young}`, { body: { state: "opening" }, params: { id: young } });
    await call(R.run.PATCH, "PATCH", `/runs/${young}`, { body: { state: "interrupted" }, params: { id: young } });
    undo = later(600);
    try {
      const [, body] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP] } });
      assert.deepEqual([body.resumed, runRow(young).state], [true, "interrupted"]);
    } finally {
      undo();
    }
  });

  it("l'extension a ouvert l'onglet (signe de vie, sans changer d'état) : ce n'est plus un orphelin, même si la personne met une heure à se connecter sur le site", async () => {
    const [run] = await start();
    // Mode générique : aucun script de page ne parle avant le oui de la personne — c'est le service worker qui signale l'ouverture.
    const [status] = await call(R.run.PATCH, "PATCH", `/runs/${run}`, { body: {}, params: { id: run } });
    assert.deepEqual([status, runRow(run).state], [200, "queued"]);
    const undo = later(75);
    try {
      const [, body] = await call(R.runs.GET, "GET", "/runs?live=1");
      assert.deepEqual((body.runs as Row[]).map((r) => r.id), [run]);
      assert.equal(runRow(run).state, "queued");
    } finally {
      undo();
    }
  });

  it("une file en cours n'est pas touchée : ses candidatures pas encore ouvertes attendent leur tour", async () => {
    const [first, second] = await start([APP_NO_FORM, APP]);
    await call(R.run.PATCH, "PATCH", `/runs/${first}`, { body: { state: "opening" }, params: { id: first } });
    const undo = later(90);
    try {
      const [, body] = await call(R.runs.GET, "GET", "/runs?live=1");
      assert.deepEqual((body.runs as Row[]).map((r) => r.id).sort(), [first, second].sort());
      assert.equal(runRow(second).state, "queued");
    } finally {
      undo();
    }
  });

  it("la liste des remplissages vivants ne rend plus un orphelin : une page ouverte plus tard ne s'y rattache pas", async () => {
    const [orphan] = await start();
    const undo = later(45);
    try {
      const [, body] = await call(R.runs.GET, "GET", "/runs?live=1");
      assert.deepEqual(body.runs, []);
      assert.equal(runRow(orphan).state, "abandoned");
    } finally {
      undo();
    }
  });

  it("jamais le remplissage d'un autre compte", async () => {
    const [mine] = await start();
    const undo = later(45);
    try {
      await call(R.runs.GET, "GET", "/runs?live=1", { token: "tok-alice" });
      assert.equal(runRow(mine).state, "queued");
    } finally {
      undo();
    }
  });
});

describe("POST /batches : le plafond de candidatures d'un employeur (« maximum of 2 applications », migration 111)", () => {
  const OPP_B = "0bbbbbbb-0000-4000-8000-00000000000b";
  const OPP_C = "0bbbbbbb-0000-4000-8000-00000000000c";
  const [APP_B, APP_C] = ["aaaaaaaa-0000-4000-8000-00000000000b", "aaaaaaaa-0000-4000-8000-00000000000c"];
  const QUOTE = "you may submit a maximum of 2 applications";
  beforeEach(() => {
    // Trois annonces du même employeur ; deux candidatures déjà envoyées (dont une notée à la main).
    for (const [opp, title] of [[OPP, "Intern Zurich"], [OPP_B, "Intern Paris"], [OPP_C, "Intern Dublin"]]) {
      db.tables.opportunity.push({ id: opp, company: "Pinterest", title, apply_limit: 2, apply_limit_quote: QUOTE });
    }
    db.tables.my_opportunity.push(
      { id: OPP_B, url: "https://job-boards.greenhouse.io/pinterest/jobs/7002", title: "Intern Paris", company: "Pinterest", location: "Paris" },
      { id: OPP_C, url: "https://job-boards.greenhouse.io/pinterest/jobs/7003", title: "Intern Dublin", company: " pinterest ", location: "Dublin" },
    );
    db.tables.application.push(
      { ...application(APP_B, BEN, OPP_B, null), status: "applied", apply_status: "submitted", current_step: "sent" },
      { ...application(APP_C, BEN, OPP_C, null), status: "applied", current_step: "rejected" },
    );
  });

  it("N candidatures déjà envoyées chez cet employeur : la suivante n'est pas ouverte, avec la phrase de l'annonce", async () => {
    const [status, body] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP] } });
    assert.deepEqual([status, body], [409, { error: { code: "employer_limit", message: "Pinterest accepte 2 candidatures au plus (son annonce : « you may submit a maximum of 2 applications »), et tu en as déjà envoyé 2. Cette candidature n'a pas été ouverte." } }]);
    assert.deepEqual([db.tables.copilot_batch.length, db.tables.copilot_run.length], [0, 0]);
  });

  it("le plafond lu dans une AUTRE annonce suivie du même employeur vaut aussi (même règle que la file)", async () => {
    Object.assign(db.tables.opportunity.find((o) => o.id === OPP)!, { apply_limit: null, apply_limit_quote: null });
    const [status, body] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP] } });
    assert.deepEqual([status, (body.error as Row).code], [409, "employer_limit"]);
  });

  it("un remplissage déjà ouvert chez cet employeur occupe une place : les fiches ne s'ouvrent pas une à une au-delà du plafond", async () => {
    // Une candidature partie, une autre en cours de remplissage (pas encore envoyée) : la troisième attend.
    Object.assign(db.tables.application.find((a) => a.id === APP_C)!, { status: "saved", current_step: "wishlist" });
    await start([APP_C]);
    const [status, body] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP] } });
    assert.equal(status, 409);
    assert.equal((body.error as Row).message, "Pinterest accepte 2 candidatures au plus (son annonce : « you may submit a maximum of 2 applications »), et tu en as déjà envoyé 1 et 1 est en cours dans le copilote. Cette candidature n'a pas été ouverte : ferme d'abord un remplissage en cours.");
    // Rouvrir CE remplissage en cours, lui, ne compte pas contre lui-même.
    const [again, resumed] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP_C] } });
    assert.deepEqual([again, resumed.resumed], [200, true]);
  });

  it("tant que le plafond n'est pas atteint : ouverte comme les autres", async () => {
    db.tables.application.find((a) => a.id === APP_C)!.current_step = "wishlist";
    const [status] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP] } });
    assert.equal(status, 201);
  });

  it("un lot ne dépasse pas non plus le plafond : ce qui reste de places, pas plus", async () => {
    for (const a of db.tables.application) if (a.id === APP_B || a.id === APP_C) Object.assign(a, { status: "saved", apply_status: null, current_step: "wishlist" });
    const [status, body] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP, APP_B, APP_C] } });
    assert.equal(status, 409);
    assert.match(String((body.error as Row).message), /^Pinterest accepte 2 candidatures au plus .* ce lot en compte 3\./);
  });

  it("le plafond d'un employeur ne touche pas les autres, ni les comptes des autres", async () => {
    const [status] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP_NO_FORM] } });
    assert.equal(status, 201);
    const [alice] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP_ALICE] }, token: "tok-alice" });
    assert.equal(alice, 201);
  });

  it("base d'avant la migration 111 (colonne absente) : rien n'est refusé, le copilote marche comme avant", async () => {
    db.without111 = true;
    const [status] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP] } });
    assert.equal(status, 201);
  });
});

describe("POST /batches : offre retirée et entreprise en process (test réel du 17/10, points 32 et 38)", () => {
  const RETIRED = { company: "Pinterest", expired_at: "2026-10-17T06:12:00.000Z", expired_reason: "http_gone", expired_evidence: "HTTP 404" };

  it("une offre dont l'annonce est retirée n'est pas préparée : rien n'est créé", async () => {
    Object.assign(db.tables.my_opportunity.find((o) => o.id === OPP)!, RETIRED);
    const [status, body] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP] } });
    assert.deepEqual([status, body], [409, { error: { code: "offer_expired", message: "Pinterest · offre retirée : l'annonce n'est plus en ligne (vu le 17 oct.). Rien n'a été préparé." } }]);
    assert.deepEqual([db.tables.copilot_batch.length, db.tables.copilot_run.length], [0, 0]);
  });

  it("base d'avant la migration 125 (colonnes absentes) : le copilote marche comme avant", async () => {
    db.without125 = true;
    const [status] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP] } });
    assert.equal(status, 201);
  });

  it("entreprise où la personne est en process : refusé sans sa confirmation, préparé avec", async () => {
    db.processes.set(BEN, [{ id: "11111111-0000-4000-8000-000000000001", company: "Pinterest", status: "in_process", since: "2026-10-12", note: "OA envoyé", keys: ["pinterest"] }]);
    const [status, body] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP] } });
    assert.deepEqual([status, body], [409, { error: { code: "company_in_process", message: "Tu es déjà en process chez Pinterest (depuis le 12 oct.). Confirme pour préparer une nouvelle candidature." } }]);
    assert.equal(db.tables.copilot_run.length, 0);
    const [confirmed] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP], confirm_in_process: true } });
    assert.equal(confirmed, 201);
    // Seul `true` confirme.
    const [other] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP_NO_FORM], confirm_in_process: "oui" } });
    assert.equal(other, 201); // Optiver n'est pas en process
  });

  it("les entreprises en process d'un compte ne touchent pas les autres ; sans la migration 126, rien n'est refusé", async () => {
    db.processes.set(BEN, [{ id: "11111111-0000-4000-8000-000000000001", company: "Pinterest", status: "in_process", since: "2026-10-12", note: null, keys: ["pinterest"] }]);
    const [alice] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP_ALICE] }, token: "tok-alice" });
    assert.equal(alice, 201);
    db.processes.delete(BEN);
    db.without126 = true;
    const [ben] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP] } });
    assert.equal(ben, 201);
  });
});

describe("POST /batches : trop tôt pour repostuler (historique par entreprise, 20/10)", () => {
  const OLD_APP = "aaaaaaaa-0000-4000-8000-0000000001d0";
  const OLD_OPP = "0bbbbbbb-0000-4000-8000-0000000001d0";
  const QUOTE = "Candidates may not reapply within 90 days of receiving a rejection.";
  /** Refusé chez Pinterest le 1er octobre, sur une autre annonce qui impose 90 jours (le jour de la base : le 7 octobre). */
  function refusedAtPinterest(rule: Row | null = { reapply_wait: "P90D", reapply_quote: QUOTE }): void {
    db.tables.application.push({ id: OLD_APP, user_id: BEN, opportunity_id: OLD_OPP, status: "rejected", apply_status: null, applied_at: "2026-09-10", submitted_at: null, last_contact_at: null, updated_at: "2026-10-01T09:00:00+00:00", notes: null });
    db.tables.application_event.push({ id: "e-old", application_id: OLD_APP, step: "rejected", occurred_at: "2026-10-01T09:00:00+00:00", note: null, created_at: "2026-10-01T09:00:00+00:00" });
    db.tables.my_opportunity.push({ id: OLD_OPP, url: "https://www.pinterestcareers.com/jobs/6001", title: "Data Intern", company: "Pinterest", location: "Zurich" });
    if (rule) db.tables.opportunity.push({ id: OLD_OPP, ...rule });
  }

  it("le délai d'une annonce n'est pas écoulé : la question, rien n'est créé ; préparé avec la confirmation", async () => {
    refusedAtPinterest();
    const [status, body] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP] } });
    assert.deepEqual([status, body], [409, { error: { code: "reapply_too_early", message: `Trop tôt pour repostuler chez Pinterest ? Son annonce dit : « ${QUOTE} » Ta dernière candidature : refus le 1 oct. Repostuler possible à partir du 30 déc. Confirme pour préparer quand même.` } }]);
    assert.equal(db.tables.copilot_run.length, 0);
    const [confirmed] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP], confirm_reapply: true } });
    assert.equal(confirmed, 201);
  });

  it("aucun délai connu, ou une autre entreprise : rien n'est demandé", async () => {
    refusedAtPinterest(null);
    const [pinterest] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP] } });
    assert.equal(pinterest, 201);
    const [optiver] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP_NO_FORM] } });
    assert.equal(optiver, 201);
  });

  it("le même poste qu'un refus, même sans délai connu : la question d'abord (21/10)", async () => {
    refusedAtPinterest(null);
    db.tables.my_opportunity.find((o) => o.id === OLD_OPP)!.title = "Software Engineering Intern (m/f/d)";
    const [status, body] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP] } });
    assert.deepEqual([status, body], [409, { error: { code: "reapply_too_early", message: "Tu as déjà postulé à ce même poste chez Pinterest : refus le 1 oct. Confirme pour préparer quand même." } }]);
    assert.equal(db.tables.copilot_run.length, 0);
    const [confirmed] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP], confirm_reapply: true } });
    assert.equal(confirmed, 201);
  });

  it("l'historique d'un compte ne touche pas les autres", async () => {
    refusedAtPinterest();
    const [alice] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP_ALICE] }, token: "tok-alice" });
    assert.equal(alice, 201);
  });
});

describe("GET /runs/:id : une annonce retirée pendant le remplissage", () => {
  it("le panneau ne charge plus : le remplissage passe « bloqué », raison « posting_closed »", async () => {
    const [id] = await start();
    Object.assign(db.tables.my_opportunity.find((o) => o.id === OPP)!, { expired_at: "2026-10-17T06:12:00.000Z", expired_reason: "not_found_page", expired_evidence: "page Ashby vide" });
    const [status, body] = await call(R.run.GET, "GET", `/runs/${id}`, { params: { id } });
    assert.equal(status, 200);
    assert.deepEqual([(body.run as Row).state, (body.run as Row).blockedReason], ["blocked", "posting_closed"]);
    assert.deepEqual([runRow(id).state, runRow(id).blocked_reason], ["blocked", "posting_closed"]);
  });

  it("déjà bloqué pour une autre raison (« Formulaire introuvable » sur une page morte) : il dit maintenant « offre retirée »", async () => {
    const [id] = await start();
    Object.assign(runRow(id), { state: "blocked", blocked_reason: "no_form" });
    Object.assign(db.tables.my_opportunity.find((o) => o.id === OPP)!, { expired_at: "2026-10-17T06:12:00.000Z", expired_reason: "http_gone" });
    const [, body] = await call(R.run.GET, "GET", `/runs/${id}`, { params: { id } });
    assert.deepEqual([(body.run as Row).state, (body.run as Row).blockedReason], ["blocked", "posting_closed"]);
  });

  it("« retirée » tient : ni la page ni un relevé ne relancent le remplissage tant que l'annonce est retirée", async () => {
    const [id] = await start();
    Object.assign(db.tables.my_opportunity.find((o) => o.id === OPP)!, { expired_at: "2026-10-17T06:12:00.000Z", expired_reason: "http_gone" });
    await call(R.run.GET, "GET", `/runs/${id}`, { params: { id } });
    const [status, body] = await call(R.run.PATCH, "PATCH", `/runs/${id}`, { body: { state: "filling" }, params: { id } });
    assert.equal(status, 200);
    assert.deepEqual([(body.run as Row).state, runRow(id).state, runRow(id).blocked_reason], ["blocked", "blocked", "posting_closed"]);
    const [surveyed, refused] = await call(R.survey.POST, "POST", `/runs/${id}/survey`, { params: { id }, body: { step: 0, survey: surveyOf([question()]) } });
    assert.deepEqual([surveyed, (refused.error as Row).code], [409, "offer_expired"]);
    assert.equal(db.tables.copilot_task.length, 0);
  });

  it("fermée par la page seule (l'extension a vu l'annonce close), mais ouverte pour Kairo : la page peut la relancer", async () => {
    const [id] = await start();
    Object.assign(runRow(id), { state: "blocked", blocked_reason: "posting_closed" });
    const [, body] = await call(R.run.PATCH, "PATCH", `/runs/${id}`, { body: { state: "filling" }, params: { id } });
    assert.equal((body.run as Row).state, "filling");
  });

  it("annonce ouverte, ou base d'avant la 125 : rien ne change", async () => {
    const [id] = await start();
    db.without125 = true;
    const [, body] = await call(R.run.GET, "GET", `/runs/${id}`, { params: { id } });
    assert.equal((body.run as Row).state, "queued");
  });
});

describe("GET /documents : le CV et le relevé du compte, pour que l'extension les dépose (série du 13/10, point 16)", () => {
  const one = (kind: string, token = "tok-ben") => call(R.document.GET, "GET", `/documents/${kind}`, { params: { kind }, token });
  beforeEach(() => {
    db.files.add(`apply-documents/${BEN}/cv.pdf`);
    db.files.add(`apply-documents/${BEN}/transcript.pdf`);
    db.files.add(`apply-documents/${ALICE}/cv.pdf`);
  });

  it("dit ce que le compte a déposé, sans rien en lire", async () => {
    assert.deepEqual(await call(R.documents.GET, "GET", "/documents"), [200, { documents: { cv: true, transcript: true } }]);
    assert.deepEqual(await call(R.documents.GET, "GET", "/documents", { token: "tok-alice" }), [200, { documents: { cv: true, transcript: false } }]);
  });

  it("rend un lien de téléchargement COURT vers le document du compte — le fichier ne passe pas par Kairo", async () => {
    const [status, body] = await one("cv");
    assert.equal(status, 200);
    // Rien d'autre que le lien : c'est l'extension qui nomme le fichier que l'employeur reçoit.
    assert.deepEqual(Object.keys(body), ["url"]);
    const url = new URL(String(body.url));
    assert.equal(url.pathname, `/storage/v1/object/sign/apply-documents/${BEN}/cv.pdf`);
    assert.equal(url.searchParams.get("ttl"), "60");
    assert.match(String(((await one("transcript"))[1] as Row).url), new RegExp(`/${BEN}/transcript\\.pdf`));
  });

  it("jamais le document d'un autre compte : chacun le sien, par sa propre session", async () => {
    const [, mine] = await one("cv");
    const [, hers] = await one("cv", "tok-alice");
    assert.match(String(mine.url), new RegExp(`/${BEN}/cv\\.pdf`));
    assert.match(String(hers.url), new RegExp(`/${ALICE}/cv\\.pdf`));
    // Alice n'a pas de relevé : celui de Ben ne lui est pas rendu.
    assert.deepEqual(await one("transcript", "tok-alice"), [404, { error: { code: "not_found", message: "Pas de relevé de notes dans ton profil Kairo : dépose-le dans Réglages › Copilote, ou joins-le dans la page." } }]);
  });

  it("un document qui n'existe pas, un type inconnu, une tentative de chemin : 404, jamais un lien", async () => {
    db.files.delete(`apply-documents/${BEN}/cv.pdf`);
    assert.equal((await one("cv"))[0], 404);
    for (const kind of ["cover_letter", "../" + ALICE + "/cv", "cv.pdf", ""]) assert.equal((await one(kind))[0], 404, kind);
  });

  it("sans session : rien ; stockage injoignable : « pas maintenant », pas « aucun document »", async () => {
    assert.equal((await one("cv", null as never))[0], 401);
    db.storageDown = true;
    assert.equal((await one("cv"))[0], 503);
    assert.equal((await call(R.documents.GET, "GET", "/documents"))[0], 503);
  });
});

describe("GET /documents/cv?run= : le PDF adapté à l'offre de CE remplissage passe devant le CV (Mon CV adapté, 175)", () => {
  const ADAPT = "cada0000-0000-4000-8000-000000000001";
  const cvFor = (run: string, token = "tok-ben") => call(R.document.GET, "GET", `/documents/cv?run=${run}`, { params: { kind: "cv" }, token });
  beforeEach(() => {
    db.files.add(`apply-documents/${BEN}/cv.pdf`);
    db.files.add(`apply-documents/${ALICE}/cv.pdf`);
    db.files.add(`cv-adapted/${BEN}/${ADAPT}.pdf`);
    db.tables.cv_adaptation.push({ id: ADAPT, user_id: BEN, opportunity_id: OPP, pdf_at: "2026-10-07T09:00:00.000Z" });
  });

  it("le remplissage d'une offre au CV adapté reçoit le PDF adapté ; sans PDF composé, le CV", async () => {
    const [run] = await start([APP]);
    const [status, body] = await cvFor(run);
    assert.equal(status, 200);
    assert.deepEqual(Object.keys(body).sort(), ["adapted", "url"]);
    assert.equal(new URL(String(body.url)).pathname, `/storage/v1/object/sign/cv-adapted/${BEN}/${ADAPT}.pdf`);
    db.tables.cv_adaptation[0].pdf_at = null;
    assert.equal(new URL(String((await cvFor(run))[1].url)).pathname, `/storage/v1/object/sign/apply-documents/${BEN}/cv.pdf`);
  });

  it("une autre offre, un remplissage inconnu ou d'un autre compte : le CV, jamais un PDF adapté d'ailleurs", async () => {
    const [other] = await start([APP_NO_FORM]);
    assert.match(String((await cvFor(other))[1].url), /apply-documents/);
    assert.match(String((await cvFor("pas-un-uuid"))[1].url), /apply-documents/);
    const [aliceRun] = await start([APP_ALICE], "tok-alice");
    assert.match(String((await cvFor(aliceRun))[1].url), new RegExp(`apply-documents/${BEN}/cv\\.pdf`));
    // Le relevé de notes n'a pas de version adaptée.
    db.files.add(`apply-documents/${BEN}/transcript.pdf`);
    const [run] = await start([APP]);
    const [, transcript] = await call(R.document.GET, "GET", `/documents/transcript?run=${run}`, { params: { kind: "transcript" } });
    assert.match(String(transcript.url), /transcript\.pdf/);
  });

  it("le PDF adapté retiré du stockage : le CV, pas une erreur", async () => {
    db.files.delete(`cv-adapted/${BEN}/${ADAPT}.pdf`);
    const [run] = await start([APP]);
    assert.match(String((await cvFor(run))[1].url), /apply-documents/);
  });
});

describe("GET /runs?live=1 : les remplissages à reprendre", () => {
  it("les remplissages vivants du compte, pas ceux d'un autre, pas les terminés", async () => {
    const [first, second] = await start([APP, APP_NO_FORM]);
    await start([APP_ALICE], "tok-alice");
    runRow(second).state = "abandoned";
    const [status, body] = await call(R.runs.GET, "GET", "/runs?live=1");
    assert.equal(status, 200);
    assert.deepEqual((body.runs as Row[]).map((r) => [r.id, r.applicationId, r.openUrl]), [[first, APP, "https://job-boards.greenhouse.io/pinterest/jobs/7001"]]);
    assert.deepEqual(((await call(R.runs.GET, "GET", "/runs?live=1", { token: "tok-alice" }))[1].runs as Row[]).map((r) => r.applicationId), [APP_ALICE]);
  });

  it("un lot précis, dans l'ordre de ses onglets", async () => {
    const lot = await start([APP_NO_FORM, APP]);
    const batch = String(runRow(lot[0]).batch_id);
    const [, body] = await call(R.runs.GET, "GET", `/runs?live=1&batch=${batch}`);
    assert.deepEqual((body.runs as Row[]).map((r) => r.id), lot);
    const [, other] = await call(R.runs.GET, "GET", "/runs?live=1&batch=cccccccc-0000-4000-8000-000000000000");
    assert.deepEqual(other.runs, []);
  });

  it("sans live=1, ou avec un lot qui n'est pas un identifiant : 400", async () => {
    assert.equal((await call(R.runs.GET, "GET", "/runs"))[0], 400);
    assert.equal((await call(R.runs.GET, "GET", "/runs?live=1&batch=lot-1"))[0], 400);
  });
});

describe("GET /runs/:id : ce que le panneau affiche", () => {
  it("le remplissage, la version du dossier, l'état du cerveau et les champs", async () => {
    const [id] = await start();
    const [status, body] = await call(R.run.GET, "GET", `/runs/${id}`, { params: { id } });
    assert.equal(status, 200);
    assert.deepEqual(Object.keys(body).sort(), ["brain", "fields", "run", "version"]);
    const run = body.run as Row;
    assert.deepEqual([run.id, run.state, run.openUrl], [id, "queued", "https://job-boards.greenhouse.io/pinterest/jobs/7001"]);
    // Compteurs lus dans le dossier à l'instant (spec § 9.5), pas ceux gardés sur le remplissage.
    assert.deepEqual(run.counts, { fields: 11, sure: 4, check: 2, you: 5, unreviewed: 2, optional: 0 });
    assert.deepEqual([body.version, body.brain], [appRow().updated_at, "idle"]);
    const fields = body.fields as Row[];
    assert.deepEqual(fields.map((f) => [f.key, f.state]), [
      ["first_name", "sure"], ["q_school", "check"], ["q_why", "check"], ["q_hear", "you"], ["q_agree", "you"], ["q_open", "you"],
      ["q_visa", "sure"], ["q_gender", "you"], ["resume", "sure"], ["q_pron", "sure"], ["q_phone", "you"],
    ]);
    // Ni la note d'un sensible ouvert, ni un chemin du Mac, ni le champ caché, ni le relevé.
    assert.doesNotMatch(JSON.stringify(body), /rempli depuis le profil local|\/Users\/|q_token|survey"/);
  });

  it("le remplissage d'un autre compte n'existe pas : 404", async () => {
    const [id] = await start([APP_ALICE], "tok-alice");
    assert.deepEqual(await call(R.run.GET, "GET", `/runs/${id}`, { params: { id } }), NOT_FOUND);
    assert.deepEqual(await call(R.run.GET, "GET", "/runs/42", { params: { id: "42" } }), NOT_FOUND);
    assert.equal((await call(R.run.GET, "GET", `/runs/${id}`, { params: { id }, token: "tok-alice" }))[0], 200);
  });

  it("dossier pas encore préparé : aucun champ, aucun compteur", async () => {
    const [id] = await start([APP_NO_FORM]);
    const [status, body] = await call(R.run.GET, "GET", `/runs/${id}`, { params: { id } });
    assert.deepEqual([status, body.fields, (body.run as Row).counts], [200, [], null]);
  });

  it("le cerveau : une tâche fraîche est attendue ; en file depuis plus de 20 s sans worker, il ne répond pas", async () => {
    const [id] = await start();
    const brain = async () => (await call(R.run.GET, "GET", `/runs/${id}`, { params: { id } }))[1].brain;
    const task = { id: "t1", user_id: BEN, run_id: id, kind: "resolve", status: "queued", created_at: "2026-10-07T10:00:25.000Z", started_at: null };
    db.tables.copilot_task.push(task);
    assert.equal(await brain(), "pending");
    task.created_at = "2026-10-07T10:00:05.000Z";
    assert.equal(await brain(), "waiting");
    Object.assign(task, { status: "running", started_at: "2026-10-07T10:00:06.000Z" });
    assert.equal(await brain(), "pending");
    task.status = "done";
    assert.equal(await brain(), "idle");
  });

  it("la tâche qui attend est celle du Mac du propriétaire : la vue le dit ; celle d'un autre compte attend le service de Kairo", async () => {
    const [id] = await start();
    const view = async () => (await call(R.run.GET, "GET", `/runs/${id}`, { params: { id } }))[1];
    const task = { id: "t1", user_id: BEN, run_id: id, kind: "resolve", backend: "claude-cli", status: "queued", created_at: "2026-10-07T10:00:05.000Z", started_at: null };
    db.tables.copilot_task.push(task);
    assert.deepEqual([(await view()).brain, (await view()).brainOnMac], ["waiting", true]);
    task.backend = "sdk";
    assert.deepEqual([(await view()).brain, (await view()).brainOnMac], ["waiting", undefined]);
  });

  it("dès la mise en file, la vue dit que le remplissage attend le Mac — plus dès qu'il a pris la tâche", async () => {
    const [id] = await start();
    const view = async () => (await call(R.run.GET, "GET", `/runs/${id}`, { params: { id } }))[1];
    // En file depuis 5 s, pas encore prise : « ton remplissage attend ton Mac ».
    const task = { id: "t1", user_id: BEN, run_id: id, kind: "resolve", backend: "claude-cli", status: "queued", created_at: "2026-10-07T10:00:25.000Z", started_at: null as string | null };
    db.tables.copilot_task.push(task);
    assert.deepEqual([(await view()).brain, (await view()).brainOnMac], ["pending", true]);
    // Le Mac l'a prise : il travaille, rien à signaler.
    Object.assign(task, { status: "running", started_at: "2026-10-07T10:00:27.000Z" });
    assert.deepEqual([(await view()).brain, (await view()).brainOnMac], ["pending", undefined]);
    // La même attente côté service de Kairo ne parle jamais d'un Mac.
    Object.assign(task, { status: "queued", started_at: null, backend: "sdk" });
    assert.deepEqual([(await view()).brain, (await view()).brainOnMac], ["pending", undefined]);
  });

  it("la dernière tâche dit ce qu'il reste à savoir : un code, jamais son message ni une réponse", async () => {
    const [id] = await start();
    const view = async () => (await call(R.run.GET, "GET", `/runs/${id}`, { params: { id } }))[1];
    assert.equal((await view()).notice, undefined);
    const task: Row = { id: "t1", user_id: BEN, run_id: id, kind: "resolve", backend: "sdk", status: "done", created_at: "2026-10-07T10:00:05.000Z", started_at: "2026-10-07T10:00:06.000Z", message: null, result: { resolved: 9, budget: "quota" } };
    db.tables.copilot_task.push(task);
    assert.equal((await view()).notice, "quota");
    Object.assign(task, { status: "failed", result: null, message: "no_profile : Remplis d'abord ton profil candidat dans Réglages." });
    const body = await view();
    assert.equal(body.notice, "no_profile");
    assert.equal(JSON.stringify(body).includes("Remplis d'abord"), false);
    // Une tâche plus récente est en route : plus rien à annoncer tant qu'elle n'a pas fini.
    db.tables.copilot_task.push({ ...task, id: "t2", status: "running", message: null, created_at: "2026-10-07T10:00:28.000Z" });
    assert.deepEqual([(await view()).brain, (await view()).notice], ["pending", undefined]);
    // Dans le budget : rien à dire.
    db.tables.copilot_task[1] = { ...task, id: "t2", status: "done", message: null, result: { resolved: 9, budget: "ok" }, created_at: "2026-10-07T10:00:28.000Z" };
    assert.equal((await view()).notice, undefined);
  });
});

describe("PATCH /runs/:id : l'extension dit où elle en est", () => {
  const patch = (id: string, body: unknown, token = "tok-ben") => call(R.run.PATCH, "PATCH", `/runs/${id}`, { params: { id }, body, token });
  const runner = () => (appRow().dossier as { runner: { mode: string; problems?: number; fields: Record<string, Row> } }).runner;

  it("état, ATS, adresse du formulaire et étape sont gardés ; chaque appel est un signe de vie", async () => {
    const [id] = await start();
    const [status, body] = await patch(id, { state: "reading", provider: "greenhouse", formUrl: "https://job-boards.greenhouse.io/pinterest/jobs/7001", stepIndex: 1, stepCount: 3 });
    assert.equal(status, 200);
    const run = body.run as Row;
    assert.deepEqual([run.state, run.provider, run.formUrl, run.stepIndex, run.stepCount], ["reading", "greenhouse", "https://job-boards.greenhouse.io/pinterest/jobs/7001", 1, 3]);
    assert.deepEqual([runRow(id).state, runRow(id).heartbeat_at, runRow(id).step_index], ["reading", NOW, 1]);
    // Compteurs recalculés depuis le dossier et gardés sur le remplissage, pour la vue du lot.
    assert.deepEqual(runRow(id).counts, { fields: 11, sure: 4, check: 2, you: 5, unreviewed: 2, optional: 0 });
    assert.deepEqual(run.counts, runRow(id).counts);
  });

  it("corps vide : signe de vie seul, rien d'autre ne bouge", async () => {
    const [id] = await start();
    await patch(id, { state: "filling" });
    runRow(id).heartbeat_at = null;
    const version = appRow().updated_at;
    assert.equal((await patch(id, {}))[0], 200);
    assert.deepEqual([runRow(id).state, runRow(id).heartbeat_at, appRow().updated_at], ["filling", NOW, version]);
  });

  it("« unconfirmed » note l'instant du clic, une seule fois", async () => {
    const [id] = await start();
    await patch(id, { state: "review" });
    assert.equal(runRow(id).submit_clicked_at, null);
    await patch(id, { state: "unconfirmed" });
    assert.equal(runRow(id).submit_clicked_at, NOW);
    runRow(id).submit_clicked_at = "2026-10-07T09:59:00.000Z";
    await patch(id, { state: "unconfirmed" });
    assert.equal(runRow(id).submit_clicked_at, "2026-10-07T09:59:00.000Z");
  });

  it("un blocage dit sa raison ; en sortir l'efface", async () => {
    const [id] = await start();
    assert.equal((await patch(id, { state: "blocked" }))[0], 400);
    assert.equal((await patch(id, { state: "reading", blockedReason: "login_required" }))[0], 400);
    assert.equal((await patch(id, { state: "blocked", blockedReason: "login_required" }))[0], 200);
    assert.deepEqual([runRow(id).state, runRow(id).blocked_reason], ["blocked", "login_required"]);
    assert.equal((await patch(id, {}))[0], 200); // signe de vie d'un remplissage bloqué : la raison reste
    assert.equal(runRow(id).blocked_reason, "login_required");
    assert.equal((await patch(id, { state: "opening" }))[0], 200);
    assert.deepEqual([runRow(id).state, runRow(id).blocked_reason], ["opening", null]);
  });

  it("les écritures relues rejoignent le rapport d'essai du dossier, sans rien en perdre ; les compteurs suivent", async () => {
    const [id] = await start();
    const version = appRow().updated_at;
    const [status, body] = await patch(id, { state: "filling", writes: { q_phone: { write: "ok" }, q_school: { write: "failed", reason: "no_option" }, inconnue: { write: "ok" } } });
    assert.equal(status, 200);
    assert.deepEqual(runner().fields.q_phone, { status: "filled", write: "ok" });
    assert.deepEqual(runner().fields.q_school, { status: "filled", chosen: "Ecole Polytechnique Fédérale de Lausanne", write: "failed", write_reason: "no_option" });
    assert.deepEqual(runner().fields.q_hear, { status: "required_empty", value: "" });
    assert.deepEqual([runner().mode, runner().problems, "inconnue" in runner().fields], ["dry-run", 1, false]);
    assert.notEqual(appRow().updated_at, version);
    // Téléphone écrit : sûr. École dont l'écriture n'a pas pris : à toi. Reste « Why Pinterest? » à relire.
    assert.deepEqual((body.run as Row).counts, { fields: 11, sure: 5, check: 1, you: 5, unreviewed: 1, optional: 0 });
    assert.deepEqual(runRow(id).counts, { fields: 11, sure: 5, check: 1, you: 5, unreviewed: 1, optional: 0 });
    // Rien d'autre du dossier n'a bougé : ni réponses, ni empreinte, ni statut de préparation.
    const fresh = rawDossier();
    assert.deepEqual((appRow().dossier as Row).fields, fresh.fields);
    assert.deepEqual([(appRow().dossier as Row).hash, appRow().apply_status], [fresh.hash, "drafted"]);
  });

  it("dossier sans essai à blanc : le copilote y ouvre son propre rapport", async () => {
    (appRow().dossier as Row).runner = null;
    const [id] = await start();
    await patch(id, { writes: { first_name: { write: "ok" } } });
    assert.deepEqual((appRow().dossier as Row).runner, { at: NOW, ok: false, captcha: false, mode: "copilot", fields: { first_name: { write: "ok" } } });
  });

  it("refuse « submitted » et « queued », et tout ce qui n'a pas la forme du contrat", async () => {
    const [id] = await start();
    const bad: unknown[] = [
      { state: "submitted" }, { state: "queued" }, { state: "envoyée" }, { provider: "taleo" }, { formUrl: "http://exemple.test/form" },
      { formUrl: "javascript:alert(1)" }, { stepIndex: -1 }, { stepIndex: 1.5 }, { stepCount: 0 }, { stepCount: 31 },
      { blockedReason: "captcha" }, { writes: [] }, { writes: { q_phone: "ok" } }, { writes: { q_phone: { write: "done" } } },
    ];
    for (const body of bad) {
      const [status, json] = await patch(id, body);
      assert.deepEqual([status, (json.error as Row).code], [400, "invalid"], JSON.stringify(body));
    }
    assert.deepEqual([runRow(id).state, runRow(id).heartbeat_at], ["queued", null]);
  });

  it("une raison d'écriture hors de la liste du contrat est jetée, pas gardée : l'écriture et l'état passent quand même", async () => {
    const [id] = await start();
    // Une raison du contrat (« occupied ») est gardée ; un texte libre — ici une valeur — jamais.
    const [status] = await patch(id, { state: "review", writes: { q_school: { write: "skipped", reason: "occupied" }, q_phone: { write: "failed", reason: "+33 6 00 00 00 00" } } });
    assert.deepEqual([status, runRow(id).state], [200, "review"]);
    assert.deepEqual(runner().fields.q_school, { status: "filled", chosen: "Ecole Polytechnique Fédérale de Lausanne", write: "skipped", write_reason: "occupied" });
    assert.deepEqual(runner().fields.q_phone, { status: "filled", write: "failed" });
    assert.doesNotMatch(JSON.stringify(runner()), /\+33/);
  });

  it("remplissage terminé : 409 ; celui d'un autre compte : 404", async () => {
    const [id] = await start();
    runRow(id).state = "abandoned";
    assert.deepEqual(await patch(id, { state: "reading" }), [409, { error: { code: "run_not_live", message: "Ce remplissage est terminé." } }]);
    const [hers] = await start([APP_ALICE], "tok-alice");
    assert.deepEqual(await patch(hers, { state: "reading" }), NOT_FOUND);
    assert.equal(runRow(hers).state, "queued");
  });

  it("écriture concurrente du dossier : relu puis réécrit, une fois — la réponse arrivée entre-temps est gardée", async () => {
    const [id] = await start();
    let races = 1;
    db.beforeApplicationUpdate = () => {
      if (races-- > 0) db.touchApplication(APP, (row) => { ((row.dossier as { fields: Row[] }).fields[3]).value = "LinkedIn"; });
    };
    assert.equal((await patch(id, { writes: { q_phone: { write: "ok" } } }))[0], 200);
    assert.equal(((appRow().dossier as { fields: Row[] }).fields[3]).value, "LinkedIn");
    assert.equal(runner().fields.q_phone.write, "ok");
  });

  it("dossier qui change sans cesse : 503 après une reprise, rien n'est écrasé", async () => {
    const [id] = await start();
    db.beforeApplicationUpdate = () => db.touchApplication(APP, () => {});
    assert.deepEqual(await patch(id, { state: "filling", writes: { q_phone: { write: "ok" } } }), [503, {
      error: { code: "server", message: "Le dossier a changé pendant l'écriture. Réessaie." },
    }]);
    assert.equal(runner().fields.q_phone.write, "failed");
  });
});

/** Question du relevé, bien formée (une liste Oui / Non requise). */
const question = (over: Row = {}): Row => ({
  key: "question_1", label: "Will you require sponsorship?", help: "", type: "multi_value_single_select", widget: "react_select",
  options: ["Yes", "No"], optionsState: "complete", required: true, visible: true, group: null, dependsOn: null, prefilled: false, from: ["dom"], ...over,
});
const surveyOf = (questions: Row[], step: Row = { index: 0, count: 2, title: null }): Row => ({ provider: "greenhouse", step, questions });

describe("POST /runs/:id/survey : le relevé d'une étape part au cerveau", () => {
  const post = (id: string, body: unknown, token = "tok-ben") => call(R.survey.POST, "POST", `/runs/${id}/survey`, { params: { id }, body, token });

  it("garde la structure du relevé, passe en « resolving », dépose UNE tâche et répond tout de suite", async () => {
    const [id] = await start();
    const sent = surveyOf([question({ value: "No", options: ["Yes", { label: "No", value: "secret" }] })]);
    assert.deepEqual(await post(id, { step: 0, survey: { ...sent, answers: { question_1: "No" } } }), [202, { version: appRow().updated_at, brain: "pending" }]);
    const run = runRow(id);
    assert.deepEqual(run.survey, surveyOf([question()])); // ni `value`, ni `answers`, ni l'identifiant d'option
    assert.deepEqual([run.state, run.step_index, run.step_count, run.heartbeat_at], ["resolving", 0, 2, NOW]);
    assert.deepEqual(db.tables.copilot_task.map((t) => [t.run_id, t.kind, t.status, t.input, t.user_id]), [[id, "resolve", "queued", { step: 0 }, BEN]]);
    // Une seule tâche déposée pour ce relevé (les autres appels : session, règles du propriétaire).
    assert.equal(db.calls.filter((c) => c.startsWith("rpc copilot_task")).join(), "rpc copilot_task_enqueue");
  });

  it("une résolution déjà ouverte n'est pas une erreur : 202, le relevé le plus récent est gardé, pas de seconde tâche", async () => {
    const [id] = await start();
    await post(id, { step: 0, survey: surveyOf([question()]) });
    const next = surveyOf([question({ key: "question_9", label: "Gender" })], { index: 1, count: 2, title: "Voluntary disclosures" });
    const [status, body] = await post(id, { step: 1, survey: next });
    assert.deepEqual([status, body.brain], [202, "pending"]);
    assert.deepEqual([runRow(id).survey, runRow(id).step_index, db.tables.copilot_task.length], [next, 1, 1]);
  });

  it("l'étape du corps fait foi ; absente, c'est celle du relevé", async () => {
    const [id] = await start();
    await post(id, { step: 3, survey: surveyOf([question()], { index: 0, count: 4, title: null }) });
    assert.deepEqual([runRow(id).step_index, (runRow(id).survey as { step: Row }).step.index, db.tables.copilot_task[0].input], [3, 3, { step: 3 }]);
    db.tables.copilot_task[0].status = "done";
    await post(id, { survey: surveyOf([question()], { index: 1, count: null, title: null }) });
    assert.deepEqual([runRow(id).step_index, runRow(id).step_count], [1, 4]); // nombre d'étapes inconnu : le précédent reste
  });

  it("relevé sans forme : 400 ; trop lourd : 413 ; rien n'est gardé ni déposé", async () => {
    const [id] = await start();
    const invalid = { error: { code: "invalid", message: "Relevé illisible." } };
    assert.deepEqual(await post(id, { step: 0 }), [400, invalid]);
    assert.deepEqual(await post(id, { step: 0, survey: { ...surveyOf([question()]), provider: "taleo" } }), [400, invalid]);
    assert.equal((await post(id, { step: -1, survey: surveyOf([question()]) }))[0], 400);
    // 200 questions aux libellés et aides au maximum : plus de 256 Ko une fois assaini.
    const heavy = surveyOf(Array.from({ length: 200 }, (_, i) => question({ key: `q${i}`, label: "L".repeat(500), help: "H".repeat(1000) })));
    assert.deepEqual(await post(id, { step: 0, survey: heavy }), [413, { error: { code: "invalid", message: "Relevé trop volumineux (256 Ko au plus)." } }]);
    assert.equal((await post(id, `{"step":0,"survey":"${"x".repeat(600_000)}"}`))[0], 413);
    assert.deepEqual([runRow(id).survey, runRow(id).state, db.tables.copilot_task.length], [null, "queued", 0]);
  });

  it("remplissage terminé : 409 ; d'un autre compte : 404 ; plafond du jour atteint : 429", async () => {
    const [id] = await start();
    db.taskCap = 0;
    assert.deepEqual(await post(id, { step: 0, survey: surveyOf([question()]) }), [429, {
      error: { code: "quota_exceeded", message: "Trop de demandes aujourd'hui : réessaie demain." },
    }]);
    runRow(id).state = "submitted";
    assert.equal((await post(id, { step: 0, survey: surveyOf([question()]) }))[0], 409);
    const [hers] = await start([APP_ALICE], "tok-alice");
    assert.deepEqual(await post(hers, { step: 0, survey: surveyOf([question()]) }), NOT_FOUND);
    assert.equal(runRow(hers).survey, null);
  });
});

describe("GET /runs/:id/fields : les champs, quand le dossier a changé", () => {
  const get = (id: string, query = "", token = "tok-ben") => call(R.fields.GET, "GET", `/runs/${id}/fields${query}`, { params: { id }, token });

  it("sans version : tous les champs du panneau, la version du dossier et l'état du cerveau", async () => {
    const [id] = await start();
    const [status, body] = await get(id);
    assert.deepEqual([status, body.version, body.brain, (body.fields as Row[]).length], [200, appRow().updated_at, "idle", 11]);
  });

  it("version inchangée : liste vide ; dossier réécrit (par le cerveau) : nouvelle version et tous les champs", async () => {
    const [id] = await start();
    const version = String(appRow().updated_at);
    assert.deepEqual(await get(id, `?after=${encodeURIComponent(version)}`), [200, { version, brain: "idle", fields: [] }]);
    // Un « + » de fuseau non encodé arrive comme une espace : c'est la même version.
    assert.deepEqual((await get(id, `?after=${version}`))[1].fields, []);
    db.touchApplication(APP, (row) => { ((row.dossier as { fields: Row[] }).fields[3]).value = "LinkedIn"; });
    const [, body] = await get(id, `?after=${encodeURIComponent(version)}`);
    assert.notEqual(body.version, version);
    assert.equal(body.version, appRow().updated_at);
    assert.deepEqual((body.fields as Row[]).map((f) => f.key).length, 11);
    assert.equal((body.fields as Row[]).find((f) => f.key === "q_hear")!.value, "LinkedIn");
  });

  it("une tâche déposée par le relevé se voit ici : en attente, puis « ne répond pas » passé 20 s sans worker", async () => {
    const [id] = await start();
    await call(R.survey.POST, "POST", `/runs/${id}/survey`, { params: { id }, body: { step: 0, survey: surveyOf([question()]) } });
    db.tables.copilot_task[0].created_at = "2026-10-07T10:00:20.000Z";
    assert.equal((await get(id))[1].brain, "pending");
    db.tables.copilot_task[0].created_at = "2026-10-07T10:00:00.000Z";
    assert.equal((await get(id))[1].brain, "waiting");
  });

  it("le remplissage d'un autre compte n'existe pas : 404", async () => {
    const [hers] = await start([APP_ALICE], "tok-alice");
    assert.deepEqual(await get(hers), NOT_FOUND);
  });
});

const rawFieldOf = (key: string): Row => (appRow().dossier as { fields: Row[] }).fields.find((f) => f.key === key)!;
const reportOf = (key: string): Row | undefined => (appRow().dossier as { runner: { fields: Record<string, Row> } }).runner.fields[key];

describe("PUT /runs/:id/fields/:key : une correction de la personne", () => {
  const put = (id: string, key: string, body: unknown, token = "tok-ben") =>
    call(R.field.PUT, "PUT", `/runs/${id}/fields/${encodeURIComponent(key)}`, { params: { id, key }, body, token });

  it("la valeur devient celle de Ben, le champ est relu, l'endroit est noté ; les non relus baissent", async () => {
    const [id] = await start();
    const [status, body] = await put(id, "q_school", { value: "ETH Zurich", where: "page" });
    assert.equal(status, 200);
    const f = rawFieldOf("q_school");
    assert.deepEqual([f.value, f.edited, f.edited_at, f.reviewed_at, f.flag, f.kind], ["ETH Zurich", true, NOW, NOW, null, "choice"]);
    // L'ancienne écriture ne dit rien de la nouvelle valeur ; le rapport de l'essai à blanc reste.
    assert.deepEqual(reportOf("q_school"), { status: "filled", chosen: "Ecole Polytechnique Fédérale de Lausanne", corrected_in: "page" });
    assert.deepEqual(body.counts, { fields: 11, sure: 5, check: 1, you: 5, unreviewed: 1, optional: 0 }); // 2 non relus avant
    assert.deepEqual(runRow(id).counts, body.counts);
    const field = body.field as Row;
    assert.deepEqual([field.key, field.value, field.state, field.source, field.sourceLabel, field.reviewedAt], ["q_school", "ETH Zurich", "sure", "user", "toi", NOW]);
    assert.equal(body.version, appRow().updated_at);
  });

  it("comme dans la fiche : empreinte du dossier recalculée, statut de préparation revu, validation retirée", async () => {
    Object.assign(appRow(), { apply_status: "approved", approved_at: "2026-10-06T09:00:00+00:00", dossier_hash: "0123456789abcdef01234567" });
    const [id] = await start();
    await put(id, "q_school", { value: "ETH Zurich", where: "panel" });
    // Empreintes calculées par la référence Python (scraper/apply/planner.py, dossier_hash).
    assert.equal((appRow().dossier as Row).hash, "0071f1464c15603921ee1ec0");
    // « How did you hear about us? » est requis et vide : le dossier n'est pas prêt.
    assert.deepEqual([appRow().apply_status, appRow().approved_at], ["drafted", null]);
    // L'empreinte VALIDÉE ne bouge pas : l'exécuteur refusera d'envoyer un dossier changé depuis.
    assert.equal(appRow().dossier_hash, "0123456789abcdef01234567");
  });

  it("répondre au dernier requis vide rend le dossier prêt", async () => {
    const [id] = await start();
    const [, body] = await put(id, "q_hear", { value: "LinkedIn", where: "panel" });
    assert.deepEqual([rawFieldOf("q_hear").value, rawFieldOf("q_hear").kind, appRow().apply_status], ["LinkedIn", "choice", "ready"]);
    assert.equal((appRow().dossier as Row).hash, "071a0bd96daf6e3187e35e7f");
    assert.deepEqual([(body.field as Row).state, (body.counts as Row).you, (body.counts as Row).sure], ["sure", 4, 5]);
  });

  it("envoi en cours : la correction est gardée, le statut de la candidature ne bouge pas", async () => {
    Object.assign(appRow(), { apply_status: "submitting", approved_at: "2026-10-06T09:00:00+00:00" });
    const [id] = await start();
    assert.equal((await put(id, "q_school", { value: "ETH Zurich", where: "panel" }))[0], 200);
    assert.deepEqual([rawFieldOf("q_school").value, appRow().apply_status, appRow().approved_at], ["ETH Zurich", "submitting", "2026-10-06T09:00:00+00:00"]);
  });

  it("sensible fermé : une option du formulaire, ou rien — une valeur hors liste est vidée", async () => {
    const [id] = await start();
    const [status, body] = await put(id, "q_visa", { value: "Peut-être", where: "panel" });
    assert.deepEqual([status, rawFieldOf("q_visa").value, rawFieldOf("q_visa").answered], [200, "", false]);
    assert.deepEqual([(body.field as Row).value, (body.field as Row).state], ["", "you"]);
    assert.doesNotMatch(JSON.stringify(appRow().dossier), /Peut-être/);
    await put(id, "q_visa", { value: "Yes", where: "panel" });
    assert.deepEqual([rawFieldOf("q_visa").value, rawFieldOf("q_visa").answered, rawFieldOf("q_visa").kind], ["Yes", true, "sensitive"]);
  });

  it("refuse une attestation, un sensible ouvert, un document, un champ caché et une réponse sans forme", async () => {
    const [id] = await start();
    const version = appRow().updated_at;
    const refused: [string, unknown, string][] = [
      ["q_agree", true, "Cette case se coche dans la page, par toi."],
      ["q_open", "Française", "Cette réponse reste hors de Kairo : saisis-la dans la page."],
      ["resume", "cv-2.pdf", "Un document se joint dans la page."],
      ["q_token", "x", "Ce champ ne se corrige pas."],
      ["q_school", { label: "ETH Zurich" }, "Cette réponse n'a pas la forme attendue."],
      ["q_school", undefined, "Cette réponse n'a pas la forme attendue."],
    ];
    for (const [key, value, message] of refused) {
      assert.deepEqual(await put(id, key, { value, where: "panel" }), [400, { error: { code: "invalid", message } }], key);
    }
    assert.equal((await put(id, "q_school", { value: "ETH Zurich" }))[0], 400); // sans dire où
    assert.equal((await put(id, "q_school", { value: "ETH Zurich", where: "fiche" }))[0], 400);
    assert.deepEqual(await put(id, "absente", { value: "x", where: "panel" }), [404, { error: { code: "not_found", message: "Champ introuvable." } }]);
    assert.equal(appRow().updated_at, version);
    assert.doesNotMatch(JSON.stringify(appRow().dossier), /Française/);
  });

  it("Ben peut vider sa réponse ; renvoyer la valeur déjà là vaut « ok », sans toucher au statut", async () => {
    Object.assign(appRow(), { apply_status: "approved", approved_at: "2026-10-06T09:00:00+00:00" });
    const [id] = await start();
    await put(id, "q_school", { value: "Ecole Polytechnique Fédérale de Lausanne", where: "panel" });
    assert.deepEqual(
      [rawFieldOf("q_school").edited, rawFieldOf("q_school").reviewed_at, appRow().apply_status, (appRow().dossier as Row).hash],
      [undefined, NOW, "approved", "0123456789abcdef01234567"],
    );
    const [, body] = await put(id, "q_why", { value: "", where: "panel" });
    assert.deepEqual([rawFieldOf("q_why").value, rawFieldOf("q_why").edited, (body.field as Row).state], ["", true, "you"]);
  });

  it("une clé de champ avec « : » ou « / » passe par l'adresse", async () => {
    (appRow().dossier as { fields: Row[] }).fields.push({ key: "page:start/month", label: "Start month", field_name: "m", type: "input_text", required: false, kind: "unknown", value: "", source: "page", confidence: "low", flag: "optionnel" });
    const [id] = await start();
    assert.equal((await put(id, "page:start/month", { value: "June", where: "panel" }))[0], 200);
    assert.equal(rawFieldOf("page:start/month").value, "June");
  });

  it("remplissage terminé : 409 ; d'un autre compte : 404, son dossier n'est pas touché", async () => {
    const [id] = await start();
    runRow(id).state = "submitted";
    assert.equal((await put(id, "q_school", { value: "ETH Zurich", where: "panel" }))[0], 409);
    const [hers] = await start([APP_ALICE], "tok-alice");
    const before = JSON.stringify(appRow(APP_ALICE));
    assert.deepEqual(await put(hers, "q_school", { value: "ETH Zurich", where: "panel" }), NOT_FOUND);
    assert.equal(JSON.stringify(appRow(APP_ALICE)), before);
  });
});

describe("POST /runs/:id/fields/:key/retain : « Retenir pour mes prochaines candidatures » (décision du 13/10)", () => {
  const put = (id: string, key: string, value: unknown, token = "tok-ben") =>
    call(R.field.PUT, "PUT", `/runs/${id}/fields/${encodeURIComponent(key)}`, { params: { id, key }, body: { value, where: "panel" }, token });
  const retain = (id: string, key: string, body: unknown = { retain: true }, token = "tok-ben") =>
    call(R.retain.POST, "POST", `/runs/${id}/fields/${encodeURIComponent(key)}/retain`, { params: { id, key }, body, token });
  const kept = (user = BEN) => db.tables.copilot_answer.filter((r) => r.user_id === user).map(({ scope, question, label, value, options, profile_key }) => ({ scope, question, label, value, options, profile_key }));

  it("la réponse qu'elle vient de donner est gardée sous son compte, et le champ le dit", async () => {
    const [id] = await start();
    assert.equal((await put(id, "q_hear", "LinkedIn"))[0], 200);
    const version = appRow().updated_at;
    const [status, body] = await retain(id, "q_hear");
    assert.equal(status, 200);
    assert.deepEqual(kept(), [{ scope: "", question: "how did you hear about us", label: "How did you hear about us?", value: "LinkedIn", options: ["LinkedIn", "Other"], profile_key: null }]);
    assert.deepEqual([(body.field as Row).retain, rawFieldOf("q_hear").retained_at], ["kept", NOW]);
    assert.notEqual(appRow().updated_at, version);
    // Ni le statut de préparation ni l'empreinte ne bougent : la réponse du dossier n'a pas changé.
    assert.deepEqual([appRow().apply_status, (appRow().dossier as Row).hash], ["ready", "071a0bd96daf6e3187e35e7f"]);
    // Rien chez Alice.
    assert.deepEqual(kept(ALICE), []);
  });

  it("la retenir deux fois ne fait qu'une ligne ; la corriger puis la retenir la remplace", async () => {
    const [id] = await start();
    await put(id, "q_hear", "LinkedIn");
    await retain(id, "q_hear");
    await retain(id, "q_hear");
    assert.equal(kept().length, 1);
    // Elle change d'avis : ce qui était retenu n'est plus sa réponse — oublié, pas rejoué
    // ailleurs comme « sûr » pendant que le panneau lui propose à nouveau de retenir.
    const [, changed] = await put(id, "q_hear", "Other");
    assert.equal((changed.field as Row).retain, "offer");
    assert.deepEqual(kept(), []);
    await retain(id, "q_hear");
    assert.deepEqual(kept().map((r) => r.value), ["Other"]);
    // Une correction faite dans la PAGE l'oublie de la même façon ; un « ok » (même valeur), non.
    await call(R.field.PUT, "PUT", `/runs/${id}/fields/q_hear`, { params: { id, key: "q_hear" }, body: { value: "Other", where: "page" } });
    assert.equal(kept().length, 1);
    await call(R.field.PUT, "PUT", `/runs/${id}/fields/q_hear`, { params: { id, key: "q_hear" }, body: { value: "LinkedIn", where: "page" } });
    assert.deepEqual(kept(), []);
  });

  it("corriger un champ qui n'était pas retenu ne touche à aucune réponse retenue", async () => {
    const [id] = await start();
    await put(id, "q_hear", "LinkedIn");
    await retain(id, "q_hear");
    await put(id, "q_school", "ETH Zurich");
    assert.equal(kept().length, 1);
    // Base sans la 116 : une correction passe toujours.
    db.without116 = true;
    assert.equal((await put(id, "q_hear", "Other"))[0], 200);
  });

  it("« oublier » : la ligne s'en va, le champ se propose à nouveau", async () => {
    const [id] = await start();
    await put(id, "q_hear", "LinkedIn");
    await retain(id, "q_hear");
    const [status, body] = await retain(id, "q_hear", { retain: false });
    assert.deepEqual([status, (body.field as Row).retain, kept(), rawFieldOf("q_hear").retained_at], [200, "offer", [], undefined]);
  });

  it("ce qui ne se retient pas est refusé, en clair : un fait du profil, une réponse sensible, un texte rédigé", async () => {
    const [id] = await start();
    await put(id, "q_visa", "Yes");
    await put(id, "q_why", "Mon texte.");
    const refused = [400, { error: { code: "invalid", message: "Cette réponse ne se retient pas." } }];
    for (const key of ["first_name", "q_school", "q_visa", "q_why", "q_agree", "resume", "q_pron", "q_hear"]) {
      assert.deepEqual(await retain(id, key), refused, key);
    }
    assert.deepEqual(await retain(id, "absente"), [404, { error: { code: "not_found", message: "Champ introuvable." } }]);
    await put(id, "q_hear", "LinkedIn");
    assert.equal((await retain(id, "q_hear", { retain: "oui" }))[0], 400);
    assert.deepEqual(kept(), []);
  });

  it("une réponse propre à l'employeur n'est gardée que pour lui", async () => {
    (appRow().dossier as { fields: Row[] }).fields.push({ key: "q_when", label: "When did you first hear about Pinterest?", field_name: "q_when", type: "multi_value_single_select", required: true, kind: "unknown", value: "", source: "(aucune source)", confidence: "low", flag: "a_remplir", options: ["High School", "University"], scope: "employer" });
    const [id] = await start();
    await put(id, "q_when", "University");
    const [, body] = await retain(id, "q_when");
    assert.deepEqual([kept()[0].scope, (body.field as Row).retain, (body.field as Row).retainFor], ["Pinterest", "kept", "Pinterest"]);
  });

  it("base sans la migration 116 : dit en clair, rien n'est marqué ; d'un autre compte : 404 ; terminé : 409", async () => {
    const [id] = await start();
    await put(id, "q_hear", "LinkedIn");
    db.without116 = true;
    assert.deepEqual(await retain(id, "q_hear"), [503, { error: { code: "server", message: "Kairo ne peut pas encore retenir de réponse. Réessaie plus tard." } }]);
    assert.equal(rawFieldOf("q_hear").retained_at, undefined);
    db.without116 = false;
    assert.deepEqual(await retain(id, "q_hear", { retain: true }, "tok-alice"), NOT_FOUND);
    assert.equal((await retain(id, "q_hear", { retain: true }, null as never))[0], 401);
    runRow(id).state = "submitted";
    assert.equal((await retain(id, "q_hear"))[0], 409);
    assert.deepEqual(kept(), []);
  });
});

describe("GET et DELETE /answers : les réponses retenues, dans Réglages", () => {
  const list = (token: string | null = "tok-ben") => call(R.answers.GET, "GET", "/answers", { token });
  const forget = (body: unknown, token = "tok-ben") => call(R.answers.DELETE, "DELETE", "/answers", { body, token });
  const row = (user: string, question: string, value: unknown, more: Row = {}): Row => ({ user_id: user, scope: "", question, label: question, value, options: null, profile_key: null, created_at: "2026-10-13T10:00:00+00:00", updated_at: "2026-10-13T10:00:00+00:00", ...more });

  it("chacun lit les siennes, la plus récente d'abord — jamais celles d'un autre", async () => {
    db.tables.copilot_answer.push(
      row(BEN, "end date month", "July", { label: "End date month", updated_at: "2026-10-13T11:00:00+00:00" }),
      row(BEN, "when did you first hear about hrt", "University Program", { label: "When did you first hear about HRT?", scope: "hudson river trading", updated_at: "2026-10-13T12:00:00+00:00" }),
      row(ALICE, "preferred office", ["London"], { label: "Preferred office" }),
    );
    assert.deepEqual(await list(), [200, {
      available: true,
      answers: [
        { scope: "hudson river trading", question: "when did you first hear about hrt", label: "When did you first hear about HRT?", value: "University Program", updatedAt: "2026-10-13T12:00:00+00:00" },
        { scope: "", question: "end date month", label: "End date month", value: "July", updatedAt: "2026-10-13T11:00:00+00:00" },
      ],
    }]);
    assert.deepEqual(((await list("tok-alice"))[1].answers as Row[]).map((a) => a.value), [["London"]]);
    assert.equal((await list(null))[0], 401);
  });

  it("oublier une réponse : la sienne seulement ; une clé mal formée est refusée", async () => {
    db.tables.copilot_answer.push(row(BEN, "preferred office", "London"), row(ALICE, "preferred office", "Paris"));
    assert.deepEqual(await forget({ scope: "", question: "preferred office" }), [200, { ok: true }]);
    assert.deepEqual(db.tables.copilot_answer.map((r) => r.user_id), [ALICE]);
    assert.equal((await forget({ scope: "", question: "" }))[0], 400);
    assert.equal((await forget({ question: 12 }))[0], 400);
    // L'oublier deux fois ne casse rien.
    assert.deepEqual(await forget({ scope: "", question: "preferred office" }), [200, { ok: true }]);
    assert.equal(db.tables.copilot_answer.length, 1);
  });

  it("base sans la migration 116 : la liste est vide et le dit, sans erreur", async () => {
    db.without116 = true;
    assert.deepEqual(await list(), [200, { available: false, answers: [] }]);
  });
});

describe("POST /runs/:id/fields/:key/review : « ok »", () => {
  const review = (id: string, key: string, token = "tok-ben") =>
    call(R.review.POST, "POST", `/runs/${id}/fields/${encodeURIComponent(key)}/review`, { params: { id, key }, token });

  it("un champ à vérifier devient relu : les non relus baissent, la valeur ne bouge pas", async () => {
    const [id] = await start();
    const [status, body] = await review(id, "q_why");
    assert.equal(status, 200);
    assert.deepEqual([rawFieldOf("q_why").reviewed_at, rawFieldOf("q_why").value, rawFieldOf("q_why").edited], [NOW, "Parce que la recherche visuelle me passionne.", undefined]);
    assert.deepEqual(body.counts, { fields: 11, sure: 4, check: 2, you: 5, unreviewed: 1, optional: 0 }); // 2 non relus avant
    assert.deepEqual(runRow(id).counts, body.counts);
    assert.deepEqual([(body.field as Row).key, (body.field as Row).state, (body.field as Row).reviewedAt], ["q_why", "check", NOW]);
    assert.deepEqual([appRow().apply_status, (appRow().dossier as Row).hash], ["drafted", "0123456789abcdef01234567"]);
  });

  it("sans effet sur un champ sûr, à toi, ou déjà relu : rien n'est écrit", async () => {
    const [id] = await start();
    await review(id, "q_why");
    const version = appRow().updated_at;
    for (const key of ["first_name", "q_hear", "q_agree", "q_why"]) {
      const [status, body] = await review(id, key);
      assert.deepEqual([status, body.version, (body.counts as Row).unreviewed], [200, version, 1], key);
    }
    assert.deepEqual([rawFieldOf("first_name").reviewed_at, rawFieldOf("q_agree").reviewed_at], [undefined, undefined]);
  });

  it("champ inconnu ou caché : 404 ; remplissage terminé : 409 ; d'un autre compte : 404", async () => {
    const [id] = await start();
    assert.deepEqual(await review(id, "absente"), [404, { error: { code: "not_found", message: "Champ introuvable." } }]);
    assert.equal((await review(id, "q_token"))[0], 404);
    runRow(id).state = "abandoned";
    assert.equal((await review(id, "q_why"))[0], 409);
    const [hers] = await start([APP_ALICE], "tok-alice");
    assert.deepEqual(await review(hers, "q_why"), NOT_FOUND);
  });
});

describe("POST /runs/:id/submitted : la confirmation est vue", () => {
  const outcome = (key: string, over: Row = {}): Row => ({ key, written: true, verified: true, finalSame: true, finalEmpty: false, correctedIn: null, ...over });
  const OUTCOMES = [
    outcome("first_name"),
    outcome("q_school", { finalSame: false, correctedIn: "page" }),
    outcome("q_hear", { written: false, verified: null, finalSame: null, finalEmpty: true }),
    outcome("absente"),
  ];
  const CONFIRMATION = { url: "https://job-boards.greenhouse.io/pinterest/jobs/7001/confirmation", text: "Thank you for applying.\n  We have received your application." };
  const submit = (id: string, body: unknown, token = "tok-ben") => call(R.submitted.POST, "POST", `/runs/${id}/submitted`, { params: { id }, body, token });
  const inReview = async (): Promise<string> => {
    const [id] = await start();
    runRow(id).state = "review";
    return id;
  };

  it("remplissage, candidature et parcours passent à « envoyée » ensemble ; une ligne de mesure par champ rapporté", async () => {
    const id = await inReview();
    const [status, body] = await submit(id, { outcomes: OUTCOMES, confirmation: CONFIRMATION });
    assert.deepEqual([status, (body.run as Row).state, (body.run as Row).id], [200, "submitted", id]);
    assert.deepEqual([runRow(id).state, appRow().status, appRow().apply_status, appRow().current_step], ["submitted", "applied", "submitted", "sent"]);
    assert.deepEqual(db.tables.application_event.map((e) => [e.application_id, e.step, e.source, e.note]), [
      [APP, "sent", "copilot", "Thank you for applying. We have received your application."],
    ]);
    const rows = db.tables.copilot_field_outcome;
    assert.deepEqual(rows.map((r) => r.field_key), ["first_name", "q_school", "q_hear"]);
    assert.deepEqual({ ...rows[0], created_at: null }, {
      run_id: id, field_key: "first_name", provider: "greenhouse", widget: "text", qtype: "input_text", class: "plain", source: "profile",
      confidence: "high", required: true, written: true, verified: true, final_same: true, final_empty: false, reviewed: null,
      corrected_in: null, user_id: BEN, created_at: null,
    });
    assert.deepEqual([rows[1].confidence, rows[1].final_same, rows[1].reviewed, rows[1].corrected_in], ["medium", false, false, "page"]);
    assert.deepEqual([rows[2].source, rows[2].written, rows[2].verified, rows[2].final_empty], ["none", false, null, true]);
  });

  it("rejouable : un second appel ne crée ni doublon, ni seconde étape, ni erreur", async () => {
    const id = await inReview();
    assert.equal((await submit(id, { outcomes: OUTCOMES, confirmation: CONFIRMATION }))[0], 200);
    const [status, body] = await submit(id, { outcomes: [...OUTCOMES, outcome("q_why")], confirmation: CONFIRMATION });
    assert.deepEqual([status, (body.run as Row).state], [200, "submitted"]);
    // Les lignes déjà là ne bougent pas ; un champ rapporté seulement la seconde fois s'ajoute.
    assert.deepEqual(db.tables.copilot_field_outcome.map((r) => r.field_key), ["first_name", "q_school", "q_hear", "q_why"]);
    assert.deepEqual([db.tables.application_event.length, db.tables.activity.length], [1, 1]);
  });

  it("jamais une valeur dans la mesure, même glissée dans le compte rendu", async () => {
    const id = await inReview();
    await submit(id, { outcomes: [outcome("first_name", { value: "Benjamin", finalValue: "Benjamin" }), outcome("q_visa", { value: "No" })], confirmation: null });
    const stored = JSON.stringify(db.tables.copilot_field_outcome);
    assert.doesNotMatch(stored, /Benjamin|"No"|"value"|finalValue/);
    assert.equal(db.tables.copilot_field_outcome.length, 2);
  });

  it("la note de l'étape : le texte de la confirmation, borné à 300 caractères ; sans confirmation, celle de la base", async () => {
    const id = await inReview();
    await submit(id, { outcomes: [], confirmation: { url: CONFIRMATION.url, text: "A".repeat(1000) } });
    assert.equal(db.tables.application_event[0].note, "A".repeat(300));
    db.tables.application_event.length = 0;
    const [other] = await start([APP_NO_FORM]);
    runRow(other).state = "unconfirmed";
    assert.equal((await submit(other, { outcomes: [], confirmation: null }))[0], 200);
    assert.equal(db.tables.application_event[0].note, "Envoyée par toi, formulaire rempli avec le copilote");
    assert.equal(db.tables.copilot_field_outcome.length, 0); // candidature sans dossier : rien à mesurer
  });

  it("pas encore à l'envoi : 409 ; abandonné : 409 ; compte rendu sans forme : 400 ; autre compte : 404", async () => {
    const [id] = await start();
    assert.deepEqual(await submit(id, { outcomes: [], confirmation: null }), [409, { error: { code: "invalid", message: "Ce remplissage n'en est pas à l'envoi." } }]);
    runRow(id).state = "review";
    const bad: unknown[] = [
      {}, { outcomes: "tout" }, { outcomes: [{ key: "first_name" }] }, { outcomes: [outcome("first_name", { written: "oui" })] },
      { outcomes: [outcome("first_name", { correctedIn: "fiche" })] }, { outcomes: [outcome("")] }, { outcomes: [], confirmation: "ok" },
      { outcomes: Array.from({ length: 501 }, (_, i) => outcome(`q${i}`)) },
    ];
    for (const body of bad) assert.deepEqual([(await submit(id, body))[0]], [400], JSON.stringify(body).slice(0, 60));
    assert.deepEqual([runRow(id).state, db.tables.copilot_field_outcome.length], ["review", 0]);
    runRow(id).state = "abandoned";
    assert.deepEqual(await submit(id, { outcomes: [], confirmation: null }), [409, { error: { code: "run_not_live", message: "Ce remplissage est terminé." } }]);
    const [hers] = await start([APP_ALICE], "tok-alice");
    runRow(hers).state = "review";
    assert.deepEqual(await submit(hers, { outcomes: OUTCOMES, confirmation: null }), NOT_FOUND);
    assert.deepEqual([runRow(hers).state, appRow(APP_ALICE).status], ["review", "saved"]);
  });
});

describe("POST /runs/:id/abandon : fermé par la personne", () => {
  const abandon = (id: string, token = "tok-ben") => call(R.abandon.POST, "POST", `/runs/${id}/abandon`, { params: { id }, token });

  it("terminal : plus aucune mise à jour, et la candidature est libre pour un nouveau remplissage", async () => {
    const [id] = await start();
    runRow(id).state = "blocked";
    runRow(id).blocked_reason = "login_required";
    const [status, body] = await abandon(id);
    assert.deepEqual([status, (body.run as Row).state, (body.run as Row).blockedReason], [200, "abandoned", null]);
    assert.equal((await call(R.run.PATCH, "PATCH", `/runs/${id}`, { params: { id }, body: { state: "reading" } }))[0], 409);
    assert.deepEqual((await call(R.runs.GET, "GET", "/runs?live=1"))[1].runs, []);
    await start([APP]);
  });

  it("abandonner deux fois ne change rien ; une candidature envoyée ne s'abandonne pas ; autre compte : 404", async () => {
    const [id] = await start();
    assert.equal((await abandon(id))[0], 200);
    assert.deepEqual([(await abandon(id))[0], runRow(id).state], [200, "abandoned"]);
    const [sent] = await start([APP_NO_FORM]);
    runRow(sent).state = "submitted";
    assert.deepEqual(await abandon(sent), [409, { error: { code: "run_not_live", message: "Ce remplissage est terminé." } }]);
    const [hers] = await start([APP_ALICE], "tok-alice");
    assert.deepEqual(await abandon(hers), NOT_FOUND);
    assert.equal(runRow(hers).state, "queued");
  });
});

describe("connexion par code reçu par e-mail (gardée, éteinte depuis le 09/10 : l'extension s'appaire depuis l'app)", () => {
  const post = (handler: unknown, path: string, body: unknown) => call(handler, "POST", path, { body, token: null });
  let logged: string[];
  let consoles: [typeof console.error, typeof console.warn, typeof console.info];

  it("éteinte : ni code envoyé, ni code accepté — rafraîchir une session reste permis", async () => {
    S.COPILOT_LOGIN.emailCode = false;
    const off = [404, { error: { code: "not_found", message: "La connexion par e-mail est désactivée : connecte l'extension depuis Kairo." } }];
    assert.deepEqual(await post(R.authStart.POST, "/auth/start", { email: "ben@example.com" }), off);
    assert.deepEqual(await post(R.authVerify.POST, "/auth/verify", { email: "ben@example.com", code: "424242" }), off);
    assert.deepEqual(db.otpRequests, []);
  });

  afterEach(() => { S.COPILOT_LOGIN.emailCode = false; });
  beforeEach(() => {
    S.COPILOT_LOGIN.emailCode = true;
    db.otps.set("ben@example.com", "424242");
    logged = [];
    consoles = [console.error, console.warn, console.info];
    console.error = console.warn = console.info = (...args: unknown[]) => { logged.push(args.map(String).join(" ")); };
  });
  afterEach(() => { [console.error, console.warn, console.info] = consoles; });

  it("demander un code : même réponse que le compte existe ou non, et jamais de compte créé", async () => {
    assert.deepEqual(await post(R.authStart.POST, "/auth/start", { email: " Ben@Example.com " }), [200, { ok: true }]);
    assert.deepEqual(await post(R.authStart.POST, "/auth/start", { email: "inconnue@example.com" }), [200, { ok: true }]);
    assert.deepEqual(db.otpRequests, [
      { email: "ben@example.com", shouldCreateUser: false },
      { email: "inconnue@example.com", shouldCreateUser: false },
    ]);
    assert.equal((await post(R.authStart.POST, "/auth/start", { email: "pas une adresse" }))[0], 400);
    assert.equal((await post(R.authStart.POST, "/auth/start", {}))[0], 400);
    assert.doesNotMatch(logged.join("\n"), /example\.com/); // l'adresse ne va pas au journal
  });

  it("inscriptions fermées : seul le propriétaire reçoit un code — la réponse ne le dit pas", async () => {
    delete process.env.KAIRO_SIGNUP_OPEN;
    db.otps.set("alice@example.com", "111111");
    assert.deepEqual(await post(R.authStart.POST, "/auth/start", { email: "alice@example.com" }), [200, { ok: true }]);
    assert.deepEqual(db.otpRequests, []);
    assert.equal((await post(R.authVerify.POST, "/auth/verify", { email: "alice@example.com", code: "111111" }))[0], 401);
    assert.deepEqual(await post(R.authStart.POST, "/auth/start", { email: "ben@example.com" }), [200, { ok: true }]);
    assert.equal(db.otpRequests.length, 1);
  });

  it("le bon code rend une session ; elle ouvre les routes du copilote", async () => {
    const [status, session] = await post(R.authVerify.POST, "/auth/verify", { email: "ben@example.com", code: "424242" });
    assert.deepEqual([status, Object.keys(session).sort()], [200, ["access_token", "expires_at", "refresh_token"]]);
    assert.deepEqual([typeof session.access_token, typeof session.refresh_token, typeof session.expires_at], ["string", "string", "number"]);
    assert.equal((await call(R.config.GET, "GET", "/config", { token: String(session.access_token) }))[0], 200);
  });

  it("mauvais code, code qui n'a pas 6 chiffres, adresse inconnue : 401, sans dire lequel", async () => {
    const refused = [401, { error: { code: "unauthenticated", message: "Code invalide ou expiré." } }];
    assert.deepEqual(await post(R.authVerify.POST, "/auth/verify", { email: "ben@example.com", code: "000000" }), refused);
    assert.deepEqual(await post(R.authVerify.POST, "/auth/verify", { email: "ben@example.com", code: "4242" }), refused);
    assert.deepEqual(await post(R.authVerify.POST, "/auth/verify", { email: "inconnue@example.com", code: "424242" }), refused);
    assert.deepEqual(await post(R.authVerify.POST, "/auth/verify", { email: "ben@example.com" }), refused);
  });

  it("rafraîchir : une nouvelle session ; un jeton déjà servi ou inconnu : 401", async () => {
    const [, first] = await post(R.authVerify.POST, "/auth/verify", { email: "ben@example.com", code: "424242" });
    const [status, second] = await post(R.authRefresh.POST, "/auth/refresh", { refresh_token: first.refresh_token });
    assert.deepEqual([status, Object.keys(second).sort()], [200, ["access_token", "expires_at", "refresh_token"]]);
    assert.notEqual(second.access_token, first.access_token);
    const expired = [401, { error: { code: "unauthenticated", message: "Session expirée : reconnecte-toi." } }];
    assert.deepEqual(await post(R.authRefresh.POST, "/auth/refresh", { refresh_token: first.refresh_token }), expired);
    assert.deepEqual(await post(R.authRefresh.POST, "/auth/refresh", {}), expired);
  });

  it("Supabase injoignable n'est pas une session morte : 503, l'extension garde ses jetons et réessaie", async () => {
    const [, session] = await post(R.authVerify.POST, "/auth/verify", { email: "ben@example.com", code: "424242" });
    db.authDown = true;
    const unreachable = [503, { error: { code: "server", message: "Kairo est injoignable pour l'instant. Réessaie." } }];
    assert.deepEqual(await post(R.authRefresh.POST, "/auth/refresh", { refresh_token: session.refresh_token }), unreachable);
    assert.deepEqual(await post(R.authVerify.POST, "/auth/verify", { email: "ben@example.com", code: "424242" }), unreachable);
    assert.deepEqual(await call(R.config.GET, "GET", "/config", { token: String(session.access_token) }), unreachable);
    assert.deepEqual(await post(R.authStart.POST, "/auth/start", { email: "ben@example.com" }), [200, { ok: true }]);
  });

  it("aucun jeton ni code dans un journal", async () => {
    const [, session] = await post(R.authVerify.POST, "/auth/verify", { email: "ben@example.com", code: "424242" });
    await post(R.authVerify.POST, "/auth/verify", { email: "ben@example.com", code: "999999" });
    await post(R.authRefresh.POST, "/auth/refresh", { refresh_token: "jeton-inconnu" });
    await post(R.authStart.POST, "/auth/start", { email: "inconnue@example.com" });
    await call(R.config.GET, "GET", "/config", { token: "jeton-inconnu" });
    assert.doesNotMatch(logged.join("\n"), new RegExp(`${session.access_token}|${session.refresh_token}|jeton-inconnu|424242|999999|example\\.com`));
  });
});

describe("appairage de l'extension depuis l'app (décision du 09/10)", () => {
  const CODE = /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;
  const REFUSED = [401, { error: { code: "unauthenticated", message: "Code invalide ou expiré. Demande-en un nouveau dans Kairo." } }];
  const sha = (text: string): string => createHash("sha256").update(text).digest("hex");
  const pairingRow = (): Row => db.tables.copilot_pairing.at(-1)!;
  const askCode = async (token = "tok-ben"): Promise<string> => {
    const [status, body] = await call(R.pairing.POST, "POST", "/auth/pairing", { token });
    assert.equal(status, 201);
    return String(body.code);
  };
  const pair = (code: unknown) => call(R.pair.POST, "POST", "/auth/pair", { body: { code }, token: null });
  /** L'extension connectée : son jeton d'accès, son jeton de rafraîchissement, son appairage. */
  const connect = async (token = "tok-ben"): Promise<{ access: string; refresh: string; id: string }> => {
    const [status, session] = await pair(await askCode(token));
    assert.equal(status, 200);
    return { access: String(session.access_token), refresh: String(session.refresh_token), id: String(pairingRow().id) };
  };

  it("demander un code : 8 caractères pour le compte connecté au site, cinq minutes — la base n'en garde que l'empreinte", async () => {
    const [status, body] = await call(R.pairing.POST, "POST", "/auth/pairing");
    assert.equal(status, 201);
    assert.deepEqual(Object.keys(body).sort(), ["code", "expiresAt"]);
    assert.match(String(body.code), CODE);
    assert.equal(body.expiresAt, "2026-10-07T10:05:30.000Z");
    const row = pairingRow();
    const plain = String(body.code).replace("-", "");
    assert.deepEqual([row.user_id, row.selector, row.verifier_hash], [BEN, plain.slice(0, 3), sha(plain.slice(3))]);
    // Le code n'est écrit nulle part : ni dans la ligne, ni dans ce que la base a reçu.
    assert.equal(JSON.stringify(db.tables.copilot_pairing).includes(plain.slice(3)), false);
  });

  it("sans session du site : pas de code ; chaque compte obtient le sien", async () => {
    assert.equal((await call(R.pairing.POST, "POST", "/auth/pairing", { token: null }))[0], 401);
    assert.equal((await call(R.pairing.POST, "POST", "/auth/pairing", { token: "tok-inconnu" }))[0], 401);
    await askCode("tok-alice");
    assert.equal(pairingRow().user_id, ALICE);
  });

  it("un nouveau code remplace le précédent, et ne lui ressemble pas", async () => {
    const first = await askCode();
    const second = await askCode();
    assert.notEqual(first, second);
    assert.deepEqual(await pair(first), REFUSED);
    assert.equal((await pair(second))[0], 200);
  });

  it("le début du code est déjà pris par un code vivant : l'app en tire un autre, sans rien dire", async () => {
    // Le tirage rend d'abord AAA… (pris par Alice), puis autre chose.
    await askCode("tok-alice");
    Object.assign(pairingRow(), { selector: "AAA" });
    const draws = [...Array(8).fill(10), ...Array(8).fill(11)];
    const undo = S.setCopilotDeps({ randomInt: () => draws.shift() ?? 12 });
    try {
      assert.equal(await askCode(), "BBBB-BBBB");
    } finally {
      undo();
    }
    assert.equal(db.calls.filter((c) => c === "rpc copilot_pairing_start").length, 3);
  });

  it("trop de codes demandés : 429, dit clairement", async () => {
    for (let i = 0; i < 10; i += 1) await askCode();
    assert.deepEqual(await call(R.pairing.POST, "POST", "/auth/pairing"), [429, { error: { code: "quota_exceeded", message: "Trop de codes demandés. Réessaie dans une heure." } }]);
  });

  it("échanger le code : la session de l'extension, pour CE compte — elle ouvre les routes du copilote", async () => {
    const code = await askCode();
    const [status, session] = await pair(code.toLowerCase().replace("-", " "));
    assert.equal(status, 200);
    assert.deepEqual(Object.keys(session).sort(), ["access_token", "email", "expires_at", "refresh_token"]);
    assert.equal(session.email, "ben@example.com");
    const [, live] = await call(R.runs.GET, "GET", "/runs?live=1", { token: String(session.access_token) });
    assert.deepEqual(live, { runs: [] });
    // Ce n'est pas la session du site : la sienne, avec ses propres jetons.
    assert.notEqual(session.access_token, "tok-ben");
    assert.equal((await call(R.authRefresh.POST, "POST", "/auth/refresh", { body: { refresh_token: session.refresh_token }, token: null }))[0], 200);
  });

  it("code réutilisé, faux, expiré, ou trop essayé : un seul refus", async () => {
    const used = await askCode();
    assert.equal((await pair(used))[0], 200);
    assert.deepEqual(await pair(used), REFUSED);

    const live = await askCode();
    // Même début (la bonne ligne), fin fausse.
    const wrong = live.slice(0, -1) + (live.endsWith("0") ? "1" : "0");
    for (let i = 0; i < 5; i += 1) assert.deepEqual(await pair(wrong), REFUSED);
    // Force brute : après cinq essais faux, même le bon code est mort.
    assert.deepEqual(await pair(live), REFUSED);

    const late = await askCode("tok-alice");
    db.clock = () => new Date("2026-10-07T10:05:31.000Z");
    assert.deepEqual(await pair(late), REFUSED);
  });

  it("le code d'un compte ne donne jamais la session d'un autre", async () => {
    const hers = await askCode("tok-alice");
    const [, session] = await pair(hers);
    assert.equal(session.email, "alice@example.com");
    const [, mine] = await call(R.runs.GET, "GET", "/runs?live=1", { token: String(session.access_token) });
    await start([APP]);
    assert.deepEqual(mine, { runs: [] });
    assert.deepEqual((await call(R.runs.GET, "GET", "/runs?live=1", { token: String(session.access_token) }))[1], { runs: [] });
  });

  it("ce qui n'est pas un code n'atteint pas la fonction ; ce qu'elle rend d'inattendu n'est pas relayé", async () => {
    for (const code of ["", "K7QF", "K7QF-2M0W-X", "K7QF_2M0W", 12345678, null, "x".repeat(200)]) assert.deepEqual(await pair(code), REFUSED, String(code));
    assert.equal(db.calls.includes("function copilot-pair"), false);

    const answers: ({ status: number; body: unknown } | null)[] = [
      null,
      { status: 500, body: { error: "service_role=cle-secrete" } },
      { status: 200, body: { access_token: "a" } },
      { status: 200, body: "<html>" },
      { status: 404, body: { message: "Function not found" } },
    ];
    for (const answer of answers) {
      const undo = S.setCopilotDeps({ pair: async () => answer });
      try {
        const [status, body] = await pair("K7QF-2M0W");
        assert.deepEqual([status, (body.error as Row).code], [503, "server"]);
        assert.equal(JSON.stringify(body).includes("cle-secrete"), false);
      } finally {
        undo();
      }
    }
    // Ses deux refus prévus, eux, passent tels quels.
    const lost = { status: 503, body: { error: { code: "server", message: "La connexion n'a pas abouti. Demande un nouveau code dans Kairo." } } };
    const undo = S.setCopilotDeps({ pair: async () => lost });
    try {
      assert.deepEqual(await pair("K7QF-2M0W"), [503, lost.body]);
    } finally {
      undo();
    }
  });

  it("les extensions connectées : celles de CE compte, sans les codes en attente", async () => {
    assert.deepEqual(await call(R.pairings.GET, "GET", "/auth/pairings"), [200, { extensions: [] }]);
    const mine = await connect();
    await connect("tok-alice");
    await askCode();
    const [status, body] = await call(R.pairings.GET, "GET", "/auth/pairings");
    assert.equal(status, 200);
    assert.deepEqual(body, { extensions: [{ id: mine.id, connectedAt: db.tables.copilot_pairing.find((r) => r.id === mine.id)!.connected_at }] });
    // Un code échangé dont la session n'a pas pu naître n'est PAS une extension connectée.
    db.tables.copilot_pairing.push({ id: crypto.randomUUID(), user_id: BEN, selector: "ZZZ", verifier_hash: "0".repeat(64), created_at: db.now(), expires_at: db.now(), attempts: 0, redeemed_at: db.now(), session_id: null, connected_at: null, revoked_at: null });
    assert.equal(((await call(R.pairings.GET, "GET", "/auth/pairings"))[1].extensions as Row[]).length, 1);
    assert.equal((await call(R.pairings.GET, "GET", "/auth/pairings", { token: null }))[0], 401);
  });

  it("déconnecter depuis l'app : l'extension ne peut plus rien, tout de suite — même avec un jeton encore valide", async () => {
    const ext = await connect();
    assert.equal((await call(R.runs.GET, "GET", "/runs?live=1", { token: ext.access }))[0], 200);
    assert.deepEqual(await call(R.pairingOne.DELETE, "DELETE", `/auth/pairings/${ext.id}`, { params: { id: ext.id } }), [200, { ok: true }]);
    const gone = [401, { error: { code: "unauthenticated", message: "Cette extension a été déconnectée depuis Kairo. Reconnecte-la avec un nouveau code." } }];
    assert.deepEqual(await call(R.runs.GET, "GET", "/runs?live=1", { token: ext.access }), gone);
    assert.deepEqual(await call(R.config.GET, "GET", "/config", { token: ext.access }), gone);
    // Sa session est fermée : plus de rafraîchissement.
    assert.equal((await call(R.authRefresh.POST, "POST", "/auth/refresh", { body: { refresh_token: ext.refresh }, token: null }))[0], 401);
    // Le site, lui, n'a rien perdu.
    assert.equal((await call(R.runs.GET, "GET", "/runs?live=1"))[0], 200);
    assert.deepEqual(await call(R.pairings.GET, "GET", "/auth/pairings"), [200, { extensions: [] }]);
  });

  it("on ne déconnecte que ses propres extensions", async () => {
    const ext = await connect();
    const missing = [404, { error: { code: "not_found", message: "Extension introuvable." } }];
    assert.deepEqual(await call(R.pairingOne.DELETE, "DELETE", `/auth/pairings/${ext.id}`, { params: { id: ext.id }, token: "tok-alice" }), missing);
    assert.deepEqual(await call(R.pairingOne.DELETE, "DELETE", "/auth/pairings/x", { params: { id: "pas-un-identifiant" } }), missing);
    assert.equal((await call(R.pairingOne.DELETE, "DELETE", `/auth/pairings/${ext.id}`, { params: { id: ext.id }, token: null }))[0], 401);
    assert.equal((await call(R.runs.GET, "GET", "/runs?live=1", { token: ext.access }))[0], 200);
  });

  it("une extension ne s'en fabrique pas une autre : un code se demande depuis le site", async () => {
    const ext = await connect();
    assert.deepEqual(await call(R.pairing.POST, "POST", "/auth/pairing", { token: ext.access }), [403, { error: { code: "invalid", message: "Un code se demande depuis Kairo, pas depuis l'extension." } }]);
  });

  it("« Se déconnecter » dans le panneau : l'extension ferme SA session ; le site n'est pas touché", async () => {
    const ext = await connect();
    assert.deepEqual(await call(R.logout.POST, "POST", "/auth/logout", { token: ext.access }), [200, { ok: true }]);
    assert.equal((await call(R.runs.GET, "GET", "/runs?live=1", { token: ext.access }))[0], 401);
    assert.equal((await call(R.authRefresh.POST, "POST", "/auth/refresh", { body: { refresh_token: ext.refresh }, token: null }))[0], 401);
    // Demandé avec la session du site (rien à fermer), ou une seconde fois : sans effet, sans erreur.
    assert.deepEqual(await call(R.logout.POST, "POST", "/auth/logout"), [200, { ok: true }]);
    assert.equal((await call(R.runs.GET, "GET", "/runs?live=1"))[0], 200);
  });

  it("base d'avant la migration 087 : les routes du copilote marchent comme avant, seul l'appairage est indisponible", async () => {
    db.without087 = true;
    assert.equal((await call(R.runs.GET, "GET", "/runs?live=1"))[0], 200);
    assert.deepEqual(await call(R.pairing.POST, "POST", "/auth/pairing"), [503, { error: { code: "server", message: "L'appairage n'est pas encore disponible sur ce serveur." } }]);
  });

  it("ni code ni jeton dans un journal", async () => {
    const logged: string[] = [];
    const consoles = [console.error, console.warn, console.info];
    console.error = console.warn = console.info = (...args: unknown[]) => { logged.push(args.map(String).join(" ")); };
    try {
      const code = await askCode();
      const [, session] = await pair(code);
      await pair("ZZZZ-ZZZZ");
      const undo = S.setCopilotDeps({ pair: async () => ({ status: 500, body: { error: `boum ${code}` } }) });
      await pair(code);
      undo();
      assert.doesNotMatch(logged.join("\n"), new RegExp(`${code}|${code.replace("-", "")}|ZZZZ|${session.access_token}|${session.refresh_token}`));
    } finally {
      [console.error, console.warn, console.info] = consoles;
    }
  });
});

describe("cases de consentement : les règles de la personne, par type (migration 083)", () => {
  const TYPES = ["truthfulness", "privacy_notice", "data_processing", "data_retention", "talent_pool", "marketing", "background_check", "criminal_record", "sanctions", "non_compete", "acknowledgment"];
  const all = (choice: string) => Object.fromEntries(TYPES.map((t) => [t, choice]));
  const read = (token = "tok-ben") => call(R.attestations.GET, "GET", "/attestations", { token });
  const set = (type: string, choice: unknown, token = "tok-ben") => call(R.attestation.PUT, "PUT", `/attestations/${type}`, { params: { type }, body: { choice }, token });
  const rules = (user: string) => Object.fromEntries(db.tables.attestation_choice.filter((r) => r.user_id === user).map((r) => [r.type, r.choice]));

  it("première ouverture du propriétaire : ses règles (onze types) sont écrites sous son jeton, sur « cocher », et annoncées", async () => {
    assert.deepEqual(await read(), [200, { choices: all("check"), seeded: true }]);
    assert.deepEqual(rules(BEN), all("check"));
    // Une seule fois : ensuite, elles se lisent, c'est tout.
    assert.deepEqual(await read(), [200, { choices: all("check"), seeded: false }]);
    assert.equal(db.tables.attestation_choice.length, TYPES.length);
  });

  it("088 : qui avait déjà ses dix règles reçoit celle des accusés de lecture, une fois, et annoncée", async () => {
    await read();
    await set("marketing", "ask");
    // L'état d'avant la 088 : dix lignes, pas celle du onzième type.
    db.tables.attestation_choice = db.tables.attestation_choice.filter((r) => r.type !== "acknowledgment");
    assert.deepEqual(await read(), [200, { choices: { ...all("check"), marketing: "ask" }, seeded: true }]);
    assert.deepEqual(await read(), [200, { choices: { ...all("check"), marketing: "ask" }, seeded: false }]);
    // Repassée sur « me demander » : jamais remise sur « cocher » derrière son dos.
    await set("acknowledgment", "ask");
    assert.deepEqual(await read(), [200, { choices: { ...all("check"), marketing: "ask", acknowledgment: "ask" }, seeded: false }]);
  });

  it("tout autre compte : rien n'est écrit — pas de ligne vaut « me demander »", async () => {
    assert.deepEqual(await read("tok-alice"), [200, { choices: all("ask"), seeded: false }]);
    assert.deepEqual(db.tables.attestation_choice, []);
    assert.equal((await call(R.attestations.GET, "GET", "/attestations", { token: null }))[0], 401);
  });

  it("changer un type : le sien seulement ; et ce qu'il a repassé sur « me demander » le reste", async () => {
    await read();
    assert.deepEqual(await set("marketing", "leave"), [200, { ok: true }]);
    assert.deepEqual(await set("criminal_record", "ask"), [200, { ok: true }]);
    assert.deepEqual(await set("truthfulness", "check", "tok-alice"), [200, { ok: true }]);
    const [, mine] = await read();
    assert.deepEqual(mine, { choices: { ...all("check"), marketing: "leave", criminal_record: "ask" }, seeded: false });
    assert.deepEqual((await read("tok-alice"))[1], { choices: { ...all("ask"), truthfulness: "check" }, seeded: false });
    // Tout repassé sur « me demander » : rien n'est reposé sur « cocher » derrière son dos.
    for (const type of TYPES) await set(type, "ask");
    assert.deepEqual(await read(), [200, { choices: all("ask"), seeded: false }]);
  });

  it("pas de règle pour un type inconnu, ni de choix hors liste", async () => {
    const invalid = [400, { error: { code: "invalid", message: "Ce réglage n'existe pas." } }];
    assert.deepEqual(await set("other", "check"), invalid);
    assert.deepEqual(await set("marketing", "toujours"), invalid);
    assert.deepEqual(await set("marketing", true), invalid);
    assert.deepEqual(await set("../auth", "check"), invalid);
    assert.equal((await call(R.attestation.PUT, "PUT", "/attestations/marketing", { params: { type: "marketing" }, body: { choice: "check" }, token: null }))[0], 401);
    assert.deepEqual(db.tables.attestation_choice, []);
  });

  it("« Ouvrir dans le copilote » pose aussi les règles du propriétaire — une fois, et le dit", async () => {
    const [status, first] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP] } });
    assert.deepEqual([status, first.rulesSeeded], [201, true]);
    assert.deepEqual(rules(BEN), all("check"));
    runRow(String((first.runs as Row[])[0].id)).state = "abandoned";
    const [, second] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP] } });
    assert.equal("rulesSeeded" in second, false);
    const [, hers] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP_ALICE] }, token: "tok-alice" });
    assert.equal("rulesSeeded" in hers, false);
    assert.deepEqual(rules(ALICE), {});
  });

  it("base d'avant la migration 083 : le copilote marche, aucune règle n'existe, les réglages le disent", async () => {
    db.without083 = true;
    const [status, body] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [APP] } });
    assert.deepEqual([status, "rulesSeeded" in body], [201, false]);
    const off = [503, { error: { code: "server", message: "Les règles de cases de consentement ne sont pas encore disponibles sur ce serveur." } }];
    assert.deepEqual(await read(), off);
    assert.deepEqual(await set("marketing", "leave"), off);
  });
});

describe("garde globale du site (middleware)", () => {
  const through = (path: string, headers: Record<string, string> = {}) =>
    updateSession(new NextRequest(`https://kairocareer.app${path}`, { headers: { host: "kairocareer.app", ...headers } }));

  it("/api/copilot/* s'authentifie par Bearer dans la route : ni redirection vers /login, ni 401 à sa place", async () => {
    for (const path of ["/api/copilot/config", "/api/copilot/auth/start", "/api/copilot/runs/42/fields/q/review"]) {
      const res = await through(path, { authorization: "Bearer tok-ben" });
      assert.deepEqual([res.status, res.headers.get("location"), res.headers.get("x-middleware-next")], [200, null, "1"], path);
    }
  });

  it("le reste du site garde sa porte : sans session, une autre route d'API repart vers /login", async () => {
    for (const path of ["/api/scan", "/api/copilote", "/"]) {
      const res = await through(path);
      assert.equal(res.status, 307, path);
      assert.equal(new URL(res.headers.get("location")!).pathname, "/login", path);
    }
  });
});
