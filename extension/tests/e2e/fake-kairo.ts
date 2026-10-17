/**
 * Faux Kairo pour le banc de bout en bout : un serveur HTTP local qui tient UN remplissage
 * en mémoire et répond comme `/api/copilot/*` — avec les VRAIES fonctions pures de l'app
 * (`app/src/lib/copilot.ts` : vue du panneau, état d'un champ, écritures, « ok », correction),
 * pas une copie. Le « cerveau » est une fonction passée par le test : relevé → dossier (JSON
 * tel qu'en base). Ce qui n'est pas rejoué ici : Supabase (RLS, jetons) — prouvé ailleurs
 * (app/src/lib/__tests__/copilot-rest.test.mts, scraper/tests/test_copilot_db.py).
 */
import type { FieldValue, RetainedRow, RunPatch, RunState, RunSummary, RunView, SubmittedBody, Survey } from "@kairo/lib/copilot";
import { panelFields, parseRunPatch, retainRow, runCounts, sanitizeSurvey, withCorrection, withRetained, withReview, withWrites } from "@kairo/lib/copilot";
import { toDossier } from "@kairo/lib/data";
import type { Dossier } from "@kairo/lib/types";
import http from "node:http";

export interface Call {
  method: string;
  path: string;
  body: any;
  /** Le jeton présenté (`Authorization`), s'il y en a un. */
  token?: string;
}

/** Ce que rend `POST /auth/pair` pour le bon code : la session de l'extension. */
export const PAIRED = { access_token: "jeton-apparie", refresh_token: "rafraichissement-apparie", email: "ada.martin@example.org" };
/** Le code affiché par « Connecter l'extension » dans le faux Kairo. */
export const PAIRING_CODE = "K7QF-2M0W";

export interface FakeKairo {
  origin: string;
  runId: string;
  calls: Call[];
  /** L'état du remplissage tel que la base le porterait. */
  state(): RunState;
  view(): RunView;
  /** Dernier relevé reçu (assaini comme le ferait la route). */
  survey(): Survey | null;
  submitted(): SubmittedBody | null;
  /** Appels aux routes de connexion (les autres sont dans `calls`). */
  authCalls: Call[];
  /** File « À envoyer » : l'état d'un des autres remplissages du lot, et le marquer envoyé. */
  queued(id: string): RunState | undefined;
  send(id: string): void;
  /** Les réponses que le compte a demandé de retenir. */
  retained(): RetainedRow[];
  /** L'extension est déconnectée depuis l'app : son jeton est refusé partout. */
  revoke(): void;
  /** Les documents téléchargés par leur lien court (`cv`, `transcript`), dans l'ordre. */
  downloads: string[];
  close(): Promise<void>;
}

export interface FakeOptions {
  port: number;
  /** Adresse que le service worker ouvrirait pour ce remplissage. */
  openUrl: string;
  /** L'annonce du remplissage, telle que le serveur la tient (`<board>/<numéro>`). */
  jobRef: string | null;
  job: RunSummary["job"];
  /** La plateforme du remplissage (défaut : Greenhouse). */
  provider?: RunSummary["provider"];
  /**
   * File « À envoyer » : d'autres remplissages du MÊME lot, à la suite de celui-ci. Sans
   * dossier ni cerveau : ce qu'on y éprouve, c'est l'ordre d'ouverture, pas le remplissage.
   */
  queue?: { id: string; openUrl: string; jobRef: string | null; job: RunSummary["job"] }[];
  /** Les documents que le compte a déposés dans Kairo (stockage privé) : leur contenu. */
  documents?: Partial<Record<"cv" | "transcript", Buffer>>;
  /** Le cerveau : relevé d'une étape → dossier (JSON de la base). Peut prendre du temps. */
  brain: (survey: Survey) => Promise<Record<string, unknown>> | Record<string, unknown>;
}

const RUN = "11111111-1111-4111-8111-111111111111";
/** Le lot des essais de file. */
export const BATCH = "33333333-3333-4333-8333-333333333333";
const TERMINAL: RunState[] = ["submitted", "abandoned"];

export async function startFakeKairo(options: FakeOptions): Promise<FakeKairo> {
  const calls: Call[] = [];
  const authCalls: Call[] = [];
  const downloads: string[] = [];
  const documents = options.documents ?? {};
  const origin = `http://127.0.0.1:${options.port}`;
  let revoked = false;
  let state: RunState = "queued";
  let dossier: Dossier | null = null;
  let survey: Survey | null = null;
  let thinking = false;
  let version = 1;
  let sent: SubmittedBody | null = null;
  /** Ce que le compte a demandé de retenir (`copilot_answer`), par (employeur, question). */
  const retained = new Map<string, RetainedRow>();
  /** Pourquoi le remplissage attend (comme la base : seulement tant qu'il est « blocked »). */
  let blockedReason: RunSummary["blockedReason"] = null;
  // La plateforme que la page (ou le service worker) a dite, comme le serveur la garde.
  let provider: RunSummary["provider"] = options.provider ?? "greenhouse";
  const now = (): string => new Date().toISOString();

  const others = new Map((options.queue ?? []).map((q, i) => [q.id, { ...q, position: i + 1, state: "queued" as RunState }]));
  // Ce Kairo tient UN lot : le remplissage principal en fait toujours partie (un lot d'une candidature).
  const batchId = BATCH;
  const summary = (): RunSummary => ({
    id: RUN, applicationId: "22222222-2222-4222-8222-222222222222", batchId, position: 0, state, blockedReason: state === "blocked" ? blockedReason : null,
    provider, openUrl: options.openUrl, formUrl: null, jobRef: options.jobRef, stepIndex: 0, stepCount: 1,
    counts: dossier ? runCounts(panelFields(dossier)) : null, job: options.job, createdAt: "2026-10-07T10:00:00.000Z",
  });
  const view = (): RunView => ({ run: summary(), version: String(version), brain: thinking ? "pending" : "idle", fields: dossier ? panelFields(dossier) : [] });
  const other = (id: string): RunSummary => {
    const q = others.get(id)!;
    return {
      id, applicationId: id.replace(/^./, "a"), batchId, position: q.position, state: q.state, blockedReason: null, provider: "greenhouse",
      openUrl: q.openUrl, formUrl: null, jobRef: q.jobRef, stepIndex: 0, stepCount: 1, counts: null, job: q.job, createdAt: "2026-10-07T10:00:00.000Z",
    };
  };
  const change = (next: Dossier): void => {
    dossier = next;
    version += 1;
  };

  async function route(method: string, path: string, body: any): Promise<[number, unknown]> {
    if (path === "/auth/refresh") return [200, { access_token: "jeton-banc", refresh_token: "rafraichissement-banc", expires_at: Math.floor(Date.now() / 1000) + 3600 }];
    if (path === "/auth/pair") {
      const typed = String(body?.code ?? "").toUpperCase().replace(/[\s-]/g, "");
      return typed === PAIRING_CODE.replace("-", "")
        ? [200, { ...PAIRED, expires_at: Math.floor(Date.now() / 1000) + 3600 }]
        : [401, { error: { code: "unauthenticated", message: "Code invalide ou expiré. Demande-en un nouveau dans Kairo." } }];
    }
    if (path === "/auth/logout") return [200, { ok: true }];
    // Comme les routes : ce que le compte a déposé, puis un lien court vers SON document.
    if (method === "GET" && path === "/documents") return [200, { documents: { cv: Boolean(documents.cv), transcript: Boolean(documents.transcript) } }];
    const wanted = /^\/documents\/([^/]+)$/.exec(path)?.[1] as "cv" | "transcript" | undefined;
    if (method === "GET" && wanted) {
      return documents[wanted]
        ? [200, { url: `${origin}/files/${wanted}.pdf?token=court` }]
        : [404, { error: { code: "not_found", message: "Pas de document dans ton profil Kairo." } }];
    }
    if (path.startsWith("/runs?")) {
      const wanted = new URLSearchParams(path.split("?")[1]).get("batch");
      const live = [...(TERMINAL.includes(state) ? [] : [summary()]), ...[...others.keys()].map(other).filter((r) => !TERMINAL.includes(r.state))];
      return [200, { runs: live.filter((r) => !wanted || r.batchId === wanted) }];
    }
    const m = /^\/runs\/([0-9a-f-]+)(\/.*)?$/.exec(path.split("?")[0]);
    if (m && others.has(m[1])) {
      const q = others.get(m[1])!;
      const tail = m[2] ?? "";
      if (method === "PATCH" && tail === "") q.state = parseRunPatch(body)?.state ?? q.state;
      if (method === "POST" && tail === "/submitted") q.state = "submitted";
      if (method === "POST" && tail === "/abandon") q.state = "abandoned";
      return [200, { run: other(m[1]), version: "1", brain: "idle", fields: [] } satisfies RunView];
    }
    if (!m || m[1] !== RUN) return [404, { error: { code: "not_found", message: "Remplissage introuvable." } }];
    const rest = m[2] ?? "";
    if (method === "GET" && (rest === "" || rest === "/fields")) return [200, view()];
    if (method === "PATCH" && rest === "") {
      const patch: RunPatch | null = parseRunPatch(body);
      if (!patch) return [400, { error: { code: "invalid", message: "Requête illisible." } }];
      if (patch.state) state = patch.state;
      if (patch.blockedReason !== undefined) blockedReason = patch.blockedReason;
      if (patch.provider !== undefined) provider = patch.provider;
      if (patch.writes && dossier) change(withWrites(dossier, patch.writes, now()));
      return [200, { run: summary() }];
    }
    if (method === "POST" && rest === "/survey") {
      survey = sanitizeSurvey(body.survey);
      if (!survey) return [400, { error: { code: "invalid", message: "Relevé illisible." } }];
      state = "resolving";
      thinking = true;
      void Promise.resolve(options.brain(survey)).then((raw) => {
        const next = toDossier(raw);
        // Comme le worker : ce que la personne a corrigé entre-temps n'est pas perdu.
        if (next && dossier) {
          const mine = new Map(dossier.fields.filter((f) => f.edited || f.reviewedAt).map((f) => [f.key, f]));
          next.fields = next.fields.map((f) => mine.get(f.key) ?? f);
          next.runner = dossier.runner;
        }
        if (next) change(next);
        thinking = false;
      });
      return [202, { version: String(version), brain: "pending" }];
    }
    if (!dossier) return [409, { error: { code: "run_not_live", message: "Pas encore de dossier." } }];
    const kept = /^\/fields\/([^/]+)\/retain$/.exec(rest);
    if (kept && method === "POST") {
      // Comme la route : la ligne à garder (ou rien, si la réponse ne se retient pas), puis la marque.
      const key = decodeURIComponent(kept[1]);
      const row = retainRow(dossier, dossier.fields.find((f) => f.key === key));
      if (!row) return [400, { error: { code: "invalid", message: "Cette réponse ne se retient pas." } }];
      retained.set(`${row.scope}\u0000${row.question}`, row);
      if (!body.retain) retained.delete(`${row.scope}\u0000${row.question}`);
      change(withRetained(dossier, key, body.retain ? now() : null));
      return [200, { version: String(version) }];
    }
    const field = /^\/fields\/([^/]+)(\/review)?$/.exec(rest);
    if (field && method === "PUT") {
      change(withCorrection(dossier, decodeURIComponent(field[1]), body.value as FieldValue, body.where, now()));
      return [200, { version: String(version) }];
    }
    if (field && field[2] && method === "POST") {
      change(withReview(dossier, decodeURIComponent(field[1]), now()));
      return [200, { version: String(version) }];
    }
    if (method === "POST" && rest === "/submitted") {
      sent = body as SubmittedBody;
      state = "submitted";
      return [200, { run: summary() }];
    }
    if (method === "POST" && rest === "/abandon") {
      state = "abandoned";
      return [200, { run: summary() }];
    }
    return [404, { error: { code: "not_found", message: "Route inconnue." } }];
  }

  const server = http.createServer((req, res) => {
    // Le stockage : un lien signé se lit sans jeton, d'une autre origine (comme celui de Supabase).
    const file = /^\/files\/(cv|transcript)\.pdf\?token=court$/.exec(req.url ?? "")?.[1] as "cv" | "transcript" | undefined;
    if (file && documents[file]) {
      downloads.push(file);
      res.writeHead(200, { "content-type": "application/pdf", "access-control-allow-origin": "*", "cache-control": "no-store" });
      return void res.end(documents[file]);
    }
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const path = (req.url ?? "").replace(/^\/api\/copilot/, "");
      const text = Buffer.concat(chunks).toString("utf8");
      const body = text ? JSON.parse(text) : undefined;
      const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
      (path.startsWith("/auth/") ? authCalls : calls).push({ method: req.method ?? "GET", path, body, ...(token ? { token } : {}) });
      // Toute route sauf la connexion exige un jeton que ce Kairo a émis : le service worker le présente-t-il ?
      const anonymous = ["/auth/refresh", "/auth/pair"].includes(path);
      const authed = anonymous || (!revoked && (token === "jeton-banc" || token === PAIRED.access_token));
      const refusal = revoked ? "Cette extension a été déconnectée depuis Kairo. Reconnecte-la avec un nouveau code." : "Connecte-toi.";
      const work = authed ? route(req.method ?? "GET", path, body) : Promise.resolve([401, { error: { code: "unauthenticated", message: refusal } }] as [number, unknown]);
      void work.then(([status, payload]) => {
        res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
        res.end(JSON.stringify(payload));
      });
    });
  });
  await new Promise<void>((resolve) => server.listen(options.port, "127.0.0.1", resolve));
  return {
    origin,
    runId: RUN,
    calls,
    authCalls,
    downloads,
    retained: () => [...retained.values()],
    revoke: () => void (revoked = true),
    queued: (id) => others.get(id)?.state,
    send: (id) => {
      const q = others.get(id);
      if (q) q.state = "submitted";
    },
    state: () => state,
    view,
    survey: () => survey,
    submitted: () => sent,
    // Une page restée ouverte sur cette origine garde sa connexion : on ne l'attend pas.
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
