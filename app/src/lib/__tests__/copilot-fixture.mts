import { createHash } from "node:crypto";
/**
 * Matière des tests du copilote : un dossier V2 (JSON tel qu'il est en base, clés snake_case)
 * où chaque champ illustre UNE règle d'état (docs/COPILOT-SPEC.md § 7.4), et une fausse base
 * Supabase en mémoire pour les routes (`copilot-routes.test.mts`). Pas un test : `npm test`
 * ne l'exécute pas.
 */

/** Champ JSON du dossier, avec les défauts d'une question texte du profil. */
export function rawField(over: Record<string, unknown>): Record<string, unknown> {
  const key = String(over.key ?? "k");
  return {
    key, label: key, field_name: key, type: "input_text", required: false, kind: "known",
    value: "", source: "profile:identity.first_name", confidence: "high", flag: null, ...over,
  };
}

const YES_NO = ["Yes", "No"];

export const RAW_FIELDS: Record<string, unknown>[] = [
  // Fait du profil, correspondance exacte : sûr.
  rawField({ key: "first_name", label: "First Name", required: true, value: "Benjamin", role: "first_name", step: 0, widget: "text", survey_key: "first_name", class: "plain" }),
  // Alias proposé, à valider : à vérifier.
  rawField({ key: "q_school", label: "School", type: "multi_value_single_select", kind: "choice", value: "Ecole Polytechnique Fédérale de Lausanne", source: "profile:education.school", confidence: "medium", flag: "a_valider", options: ["Ecole Polytechnique Fédérale de Lausanne", "ETH Zurich"], widget: "react_select" }),
  // Texte rédigé : toujours à vérifier, même tiré tel quel de la banque.
  rawField({ key: "q_why", label: "Why Pinterest?", type: "textarea", kind: "free_text", value: "Parce que la recherche visuelle me passionne.", source: "answers:why_company", sources: ["answers:why_company"] }),
  // Rien dans le profil : à toi.
  rawField({ key: "q_hear", label: "How did you hear about us?", type: "multi_value_single_select", required: true, kind: "unknown", value: "", source: "(aucune source)", confidence: "low", flag: "a_remplir", options: ["LinkedIn", "Other"] }),
  // Case de consentement, cochée par Ben dans la fiche : reste à lui dans la page.
  rawField({ key: "q_agree", label: "I certify that the information is accurate", type: "checkbox", required: true, kind: "attestation", value: true, source: "ben", flag: "attestation", edited: true, edited_at: "2026-10-05T09:00:00.000Z" }),
  // Sensible OUVERT : la réponse ne vit pas en base (la valeur du dossier est une note d'avant).
  rawField({ key: "q_open", label: "Citizenship (free text)", kind: "sensitive", value: "rempli depuis le profil local", source: "profile:(local)", flag: "sensitive", answered: true, profile_key: "eeo.citizenship" }),
  // Sensible FERMÉ avec réponse : sûr.
  rawField({ key: "q_visa", label: "Will you require sponsorship?", type: "multi_value_single_select", kind: "sensitive", value: "No", source: "profile:(local)", flag: "sensitive", options: YES_NO, answered: true, profile_key: "work_authorization.CH.sponsorship" }),
  // Sensible FERMÉ sans réponse : à toi.
  rawField({ key: "q_gender", label: "Gender", type: "multi_value_single_select", kind: "sensitive", value: "", source: "profile:(local)", flag: "sensitive", options: ["Male", "Female", "Decline to self-identify"], answered: false, profile_key: "eeo.gender" }),
  // Document présent : sûr.
  rawField({ key: "resume", label: "Resume/CV", type: "input_file", required: true, kind: "file", value: "/Users/ben/Documents/cv.pdf", filename: "cv.pdf", source: "profile:documents.cv_general" }),
  // Champ caché : jamais montré.
  rawField({ key: "q_token", label: "token", kind: "hidden", value: "abc", source: "" }),
  // Valeur saisie par Ben dans la fiche : sûre, même si le planificateur n'avait rien.
  rawField({ key: "q_pron", label: "Pronouns", value: "he/him", source: "(aucune source)", confidence: "low", edited: true, edited_at: "2026-10-05T09:00:00.000Z" }),
  // Fait du profil dont l'écriture n'a pas pris : à toi.
  rawField({ key: "q_phone", label: "Phone", value: "+33 6 00 00 00 00", source: "profile:identity.phone", widget: "phone_intl" }),
];

/** Dossier V2 complet, tel que la base le porte — une copie à chaque appel : un test ne salit pas le suivant. */
export function rawDossier(over: Record<string, unknown> = {}): Record<string, unknown> {
  return structuredClone({
    version: 2,
    job: { provider: "greenhouse", board: "pinterest", gh_id: "7001", title: "Software Engineering Intern", company: "Pinterest", location: "Zurich", url: "https://www.pinterestcareers.com/jobs/7001", employment_type: null, duration: null, apply_urls: ["https://job-boards.greenhouse.io/pinterest/jobs/7001"], form_url: "https://job-boards.greenhouse.io/pinterest/jobs/7001" },
    eligibility: { verdict: "ok", reasons: [], forced: false },
    fields: RAW_FIELDS,
    empty: ["q_hear"],
    profile_missing: [],
    generated_at: "2026-10-06T08:00:00+00:00",
    profile_fingerprint: "fp-1",
    hash: "0123456789abcdef01234567",
    // Rapport du dernier essai à blanc, auquel le copilote ajoute ses écritures.
    runner: {
      at: "2026-10-06T08:05:00+00:00", ok: false, captcha: true, mode: "dry-run", problems: 1, gaps: ["q_hear"],
      fields: {
        first_name: { status: "filled", write: "ok" },
        q_school: { status: "filled", chosen: "Ecole Polytechnique Fédérale de Lausanne", write: "ok" },
        q_why: { status: "filled", write: "ok" },
        q_hear: { status: "required_empty", value: "" },
        q_phone: { status: "filled", write: "failed", write_reason: "verify_failed" },
      },
    },
    ...over,
  });
}

/* ------------------------------------------------------------------ */
/* Fausse base : ce que PostgREST + les migrations 080 / 081 / 084     */
/* répondent au client supabase-js, en mémoire. Une doublure de la     */
/* FRONTIÈRE (la base), pas d'un module de l'app : RLS par compte,     */
/* gardes des déclencheurs, index uniques, droits, et les deux RPC.    */
/* ------------------------------------------------------------------ */

export type Row = Record<string, unknown>;
interface PgError { code: string; message: string; details: string | null; hint: string | null }
type Result = { data: unknown; error: PgError | null };

const pgError = (code: string, message: string): PgError => ({ code, message, details: null, hint: null });
const TERMINAL = ["submitted", "abandoned"];
/** Tables dont chaque ligne appartient à un compte (`user_id = auth.uid()`). */
const OWNED = ["application", "application_official_form", "copilot_batch", "copilot_run", "copilot_task", "copilot_field_outcome", "copilot_pairing", "attestation_choice", "copilot_answer", "cv_adaptation"];
/** Ce que la table des réponses retenues refuse dans un libellé (garde de la migration 116). */
const NEVER_KEPT = /(authori[sz]|eligib\w* to work|(right|permit|permission|permitted|allowed|entitled) to work|legally (able|eligible|entitled|permitted|allowed)|work (permit|visa|status)|sponsor|\bvisa\b|citizen|nationalit|immigra|asylum|refugee|green card|residen(ce|cy|t) (permit|status)|permanent resident|passport|national id|social security|\bgender\b|\bsexe?\b|pronoun|\b(fe)?male\b|\b(wo)?m[ae]n\b|non[- ]binary|transgender|lgbt|orientation|\brace\b|ethnic|hispanic|latin[oax]\b|person of colou?r|minorit|underrepresent|\bidentify as\b|veteran|military|disabilit|handicap|religio|marital|date of birth|birth ?date|\bage\b|pregnan|criminal|convict|felon|\beeo\b)/i;
const ATTESTATION_TYPES = ["truthfulness", "privacy_notice", "data_processing", "data_retention", "talent_pool", "marketing", "background_check", "criminal_record", "sanctions", "non_compete", "acknowledgment"];
/** Droits par COLONNE (087) : le compte ne lit de ses appairages que ce qui s'affiche. */
const COLUMNS: Record<string, string[]> = { copilot_pairing: ["id", "created_at", "expires_at", "redeemed_at", "connected_at", "revoked_at"] };
const PAIRING_SELECTOR = /^[0-9A-HJKMNP-TV-Z]{3}$/;
/** Ce que le rôle `authenticated` a le droit de faire (grants des migrations). */
const GRANTS: Record<string, string[]> = {
  application: ["select", "insert", "update", "delete"],
  // Lue par le shell et par la garde « trop tôt pour repostuler » (historique par entreprise).
  application_event: ["select"],
  my_opportunity: ["select"],
  opportunity: ["select"],
  application_official_form: ["select", "insert", "update", "delete"],
  copilot_batch: ["select", "insert", "update", "delete"],
  copilot_run: ["select", "insert", "update", "delete"],
  copilot_task: ["select"],
  copilot_field_outcome: ["select", "insert"],
  copilot_pairing: ["select"],
  attestation_choice: ["select", "insert", "update", "delete"],
  copilot_answer: ["select", "insert", "update", "delete"],
  // Mon CV adapté à une offre (179) : le copilote ne fait que la lire.
  cv_adaptation: ["select", "delete"],
};

export class FakeDb {
  tables: Record<string, Row[]> = {
    application: [], application_official_form: [], my_opportunity: [], opportunity: [], copilot_batch: [], copilot_run: [], copilot_task: [],
    copilot_field_outcome: [], application_event: [], activity: [], copilot_pairing: [], attestation_choice: [], copilot_answer: [],
    cv_adaptation: [],
  };
  /** Base d'avant la migration 116 : la table des réponses retenues n'existe pas. */
  without116 = false;
  /** Le compte du propriétaire (`kairo_is_owner()`). */
  owner = "18142fb3-2c50-439b-b672-07f75ea2f332";
  /** Base d'avant la migration 083 : ni la table des règles, ni sa fonction. */
  without083 = false;
  /** Jetons d'accès valides → compte (et la session Supabase qui les porte, si on la suit). */
  tokens = new Map<string, { sub: string; email: string; session?: string }>();
  /** Adresse de chaque compte (`auth.users`). */
  emails = new Map<string, string>();
  /** L'heure de la base pour ce qui expire (un code d'appairage). */
  clock: () => Date = () => new Date("2026-10-07T10:00:30.000Z");
  /** Base d'avant la migration 087 : ses fonctions n'existent pas. */
  without087 = false;
  /** Codes envoyés par e-mail (adresse → code) et jetons de rafraîchissement valides. */
  otps = new Map<string, string>();
  refreshTokens = new Map<string, { sub: string; email: string; session?: string }>();
  otpRequests: { email: string; shouldCreateUser: unknown }[] = [];
  /** Journal des appels reçus (« select copilot_run », « rpc copilot_mark_submitted »…). */
  calls: string[] = [];
  /** Plafond quotidien de tâches (081 : 300). */
  taskCap = 300;
  /** Stockage privé (`<compartiment>/<compte>/<fichier>`) : les documents déposés par les comptes. */
  files = new Set<string>();
  /** Stockage injoignable : chaque appel rend une erreur. */
  storageDown = false;
  /** Base d'avant la migration 112 : la table des formulaires officiels n'existe pas. */
  without112 = false;
  /** Base d'avant la migration 111 : `opportunity.apply_limit` n'existe pas. */
  without111 = false;
  /** Base d'avant la migration 125 : les colonnes `expired_*` n'existent pas. */
  without125 = false;
  /** Base d'avant la migration 126 : `company_process_list` n'existe pas. */
  without126 = false;
  /** Entreprises en process de chaque compte (`company_process_list`, 126). */
  processes = new Map<string, Row[]>();
  /** Supabase Auth injoignable (panne réseau) : chaque appel d'auth rend une erreur passagère. */
  authDown = false;
  /** Erreur que PostgREST rendra à la prochaine requête (une fois) : jeton refusé, panne… */
  failNext: { code: string; message: string } | null = null;
  /** Appelé juste avant chaque `update application` : simule une écriture concurrente. */
  beforeApplicationUpdate: (() => void) | null = null;
  private tick = 0;
  private serial = 0;

  /** L'horloge de la base : strictement croissante, au format que rend PostgREST. */
  now(): string {
    this.tick += 1;
    return `2026-10-07T10:00:00.${String(this.tick).padStart(6, "0")}+00:00`;
  }

  /** Écrit en « service » (hors RLS), comme le ferait un worker ou une autre session. */
  touchApplication(id: string, change: (row: Row) => void): void {
    const row = this.tables.application.find((r) => r.id === id)!;
    change(row);
    row.updated_at = this.now();
  }

  client(token: string | null) {
    const account = token ? (this.tokens.get(token) ?? null) : null;
    const down = { data: { user: null, session: null }, error: { name: "AuthRetryableFetchError", message: "fetch failed", status: 0 } };
    return {
      from: (table: string) => new FakeQuery(this, table, account?.sub ?? null),
      // Même règle que les politiques de la 050 : un compte ne lit que SON dossier.
      storage: {
        from: (bucket: string) => ({
          list: async (folder: string) => {
            if (this.storageDown) return { data: null, error: { message: "storage down" } };
            const mine = account?.sub && folder === account.sub ? [...this.files].filter((f) => f.startsWith(`${bucket}/${folder}/`)) : [];
            return { data: mine.map((f) => ({ name: f.split("/").pop()! })), error: null };
          },
          createSignedUrl: async (path: string, seconds: number) => {
            if (this.storageDown) return { data: null, error: { message: "storage down" } };
            const own = account?.sub && path.startsWith(`${account.sub}/`) && this.files.has(`${bucket}/${path}`);
            return own
              ? { data: { signedUrl: `https://test-project.supabase.co/storage/v1/object/sign/${bucket}/${path}?token=signe&ttl=${seconds}` }, error: null }
              : { data: null, error: { message: "Object not found" } };
          },
        }),
      },
      rpc: (name: string, args: Row = {}) => Promise.resolve(this.rpc(name, args, account?.sub ?? null, account?.session ?? null)),
      auth: {
        getClaims: async (jwt?: string) => {
          if (this.authDown) return { data: null, error: down.error };
          const who = jwt ? this.tokens.get(jwt) : null;
          return who
            ? { data: { claims: { sub: who.sub, email: who.email, role: "authenticated", ...(who.session ? { session_id: who.session } : {}) } }, error: null }
            : { data: null, error: { name: "AuthApiError", message: "invalid JWT", status: 401 } };
        },
        signInWithOtp: async (p: { email: string; options?: { shouldCreateUser?: boolean } }) => {
          this.otpRequests.push({ email: p.email, shouldCreateUser: p.options?.shouldCreateUser });
          if (this.authDown) return down;
          return this.otps.has(p.email)
            ? { data: { user: null, session: null }, error: null }
            : { data: { user: null, session: null }, error: { name: "AuthApiError", message: "Signups not allowed for otp", status: 422 } };
        },
        verifyOtp: async (p: { email: string; token: string; type: string }) => {
          if (this.authDown) return down;
          if (p.type !== "email" || this.otps.get(p.email) !== p.token) {
            return { data: { user: null, session: null }, error: { name: "AuthApiError", message: "Token has expired or is invalid", status: 403 } };
          }
          return { data: { session: this.session(p.email) }, error: null };
        },
        refreshSession: async (p: { refresh_token: string }) => {
          if (this.authDown) return down;
          const who = this.refreshTokens.get(p.refresh_token);
          if (!who) return { data: { session: null }, error: { name: "AuthApiError", message: "Invalid Refresh Token", status: 400 } };
          this.refreshTokens.delete(p.refresh_token); // un jeton de rafraîchissement ne sert qu'une fois
          return { data: { session: this.session(who.email, who.sub, who.session) }, error: null };
        },
      },
    };
  }

  private session(email: string, sub = `sub-${email}`, sessionId?: string) {
    this.serial += 1;
    const session = { access_token: `access-${this.serial}`, refresh_token: `refresh-${this.serial}`, expires_at: 1_791_370_800 + this.serial, token_type: "bearer" };
    this.tokens.set(session.access_token, { sub, email, ...(sessionId ? { session: sessionId } : {}) });
    this.refreshTokens.set(session.refresh_token, { sub, email, ...(sessionId ? { session: sessionId } : {}) });
    return session;
  }

  /**
   * La fonction Supabase `copilot-pair`, telle que la route la voit : le code contre la session
   * de l'extension. Mêmes règles que la base (087) : un usage, cinq minutes, cinq essais.
   */
  pairFunction = async (typed: string): Promise<{ status: number; body: unknown }> => {
    this.calls.push("function copilot-pair");
    const refused = { status: 401, body: { error: { code: "unauthenticated", message: "Code invalide ou expiré. Demande-en un nouveau dans Kairo." } } };
    const code = typed.toUpperCase().replace(/[\s-]/g, "");
    const row = this.tables.copilot_pairing.find((r) => r.selector === code.slice(0, 3) && !r.redeemed_at && !r.revoked_at);
    if (!row || this.clock() >= new Date(String(row.expires_at)) || Number(row.attempts) >= 5) return refused;
    if (row.verifier_hash !== createHash("sha256").update(code.slice(3)).digest("hex")) {
      row.attempts = Number(row.attempts) + 1;
      return refused;
    }
    row.redeemed_at = this.now();
    row.session_id = crypto.randomUUID();
    row.connected_at = this.now();
    const email = this.emails.get(String(row.user_id)) ?? "";
    const { access_token, refresh_token, expires_at } = this.session(email, String(row.user_id), String(row.session_id));
    return { status: 200, body: { access_token, refresh_token, expires_at, email } };
  };

  /** Paywall (migration 140) : comptes sans abonnement en cours, à qui `kairo_has_access` dit non. */
  unpaid = new Set<string>();

  /** Règles de cadence connues de la base : action → appels permis dans la fenêtre. */
  rateRules = new Map<string, number>([["copilot_batch", 60]]);
  private rateHits = new Map<string, number>();

  private rpc(name: string, args: Row, sub: string | null, session: string | null): Result {
    this.calls.push(`rpc ${name}`);
    const runs = this.tables.copilot_run;
    const pairings = this.tables.copilot_pairing;
    if (name === "kairo_has_access") return { data: !(sub && this.unpaid.has(sub)), error: null };
    if (name === "company_process_list") {
      if (this.without126) return { data: null, error: pgError("PGRST202", `Could not find the function public.${name}`) };
      if (!sub) return { data: null, error: pgError("42501", `permission denied for function ${name}`) };
      return { data: this.processes.get(sub) ?? [], error: null };
    }
    if (name === "rate_limit_hit") {
      // Cadence par compte (migration 071) : une action inconnue de la base lève — l'app laisse alors passer.
      if (!this.rateRules.has(String(args.p_scope))) return { data: null, error: pgError("22023", `rate_limit_hit : action inconnue « ${String(args.p_scope)} »`) };
      const key = `${sub}:${String(args.p_scope)}`;
      const hits = (this.rateHits.get(key) ?? 0) + 1;
      this.rateHits.set(key, hits);
      const allowed = hits <= this.rateRules.get(String(args.p_scope))!;
      return { data: [{ allowed, retry_after_seconds: allowed ? 0 : 900 }], error: null };
    }
    if (name === "attestation_owner_defaults") {
      if (this.without083) return { data: null, error: pgError("PGRST202", `Could not find the function public.${name}`) };
      if (!sub) return { data: null, error: pgError("42501", `permission denied for function ${name}`) };
      // Les règles du propriétaire, une fois (083) ; qui les a déjà reçoit seulement, une fois, la
      // ligne du onzième type si elle manque (088). Un autre compte : rien.
      if (sub !== this.owner) return { data: false, error: null };
      const mine = this.tables.attestation_choice.filter((r) => r.user_id === sub);
      const missing = mine.length === 0 ? [...ATTESTATION_TYPES] : mine.some((r) => r.type === "acknowledgment") ? [] : ["acknowledgment"];
      for (const type of missing) this.tables.attestation_choice.push({ user_id: sub, type, choice: "check", decided_at: this.now() });
      return { data: missing.length > 0, error: null };
    }
    if (name.startsWith("copilot_pairing_") || name === "copilot_session_revoked") {
      if (this.without087) return { data: null, error: pgError("PGRST202", `Could not find the function public.${name}`) };
      if (!sub) return { data: null, error: pgError("42501", `permission denied for function ${name}`) };
      const revoke = (row: Row): void => {
        row.revoked_at = this.now();
        // La session de l'extension est fermée : ses jetons de rafraîchissement tombent ; un jeton
        // d'accès déjà émis, lui, reste valide jusqu'à son heure (c'est un JWT).
        for (const [token, who] of this.refreshTokens) if (row.session_id && who.session === row.session_id) this.refreshTokens.delete(token);
      };
      if (name === "copilot_session_revoked") return { data: pairings.some((p) => p.revoked_at && session !== null && p.session_id === session), error: null };
      if (name === "copilot_pairing_start") {
        if (session && pairings.some((p) => p.session_id === session)) return { data: null, error: pgError("42501", "copilot_pairing : un code se demande depuis Kairo, pas depuis l'extension") };
        if (!PAIRING_SELECTOR.test(String(args.p_selector)) || !/^[0-9a-f]{64}$/.test(String(args.p_verifier_hash))) return { data: null, error: pgError("22023", "copilot_pairing : code mal formé") };
        if (pairings.filter((p) => p.user_id === sub).length >= 10) return { data: null, error: pgError("P0001", "copilot_pairing : trop de codes demandés, réessaie plus tard") };
        for (const p of pairings) if (!p.redeemed_at && !p.revoked_at && (p.user_id === sub || this.clock() >= new Date(String(p.expires_at)))) p.revoked_at = this.now();
        if (pairings.some((p) => p.selector === args.p_selector && !p.redeemed_at && !p.revoked_at)) return { data: null, error: pgError("23505", 'duplicate key value violates unique constraint "copilot_pairing_live_selector"') };
        const row = { id: crypto.randomUUID(), user_id: sub, selector: args.p_selector, verifier_hash: args.p_verifier_hash, created_at: this.now(), expires_at: new Date(this.clock().getTime() + 300_000).toISOString(), attempts: 0, redeemed_at: null, session_id: null, connected_at: null, revoked_at: null };
        pairings.push(row);
        return { data: [{ id: row.id, expires_at: row.expires_at }], error: null };
      }
      if (name === "copilot_pairing_revoke" || name === "copilot_pairing_close") {
        const row = pairings.find((p) => p.user_id === sub && !p.revoked_at && (name === "copilot_pairing_revoke" ? p.id === args.p_id : session !== null && p.session_id === session));
        if (row) revoke(row);
        return { data: Boolean(row), error: null };
      }
      return { data: null, error: pgError("42501", `permission denied for function ${name}`) };
    }
    if (name === "copilot_task_enqueue") {
      if (!sub) return { data: null, error: pgError("42501", "Session requise.") };
      if (!runs.some((r) => r.id === args.p_run && r.user_id === sub && !TERMINAL.includes(String(r.state)))) {
        return { data: null, error: pgError("42501", "Remplissage introuvable.") };
      }
      if (this.tables.copilot_task.filter((t) => t.user_id === sub).length >= this.taskCap) {
        return { data: null, error: pgError("P0001", "Trop de demandes aujourd'hui : réessaie demain.") };
      }
      if (args.p_kind === "resolve" && this.tables.copilot_task.some((t) => t.run_id === args.p_run && t.kind === "resolve" && ["queued", "running", "waiting"].includes(String(t.status)))) {
        return { data: null, error: pgError("23505", 'duplicate key value violates unique constraint "copilot_task_one_resolve"') };
      }
      const id = crypto.randomUUID();
      this.tables.copilot_task.push({ id, user_id: sub, run_id: args.p_run, kind: args.p_kind, backend: "claude-cli", status: "queued", input: args.p_input, created_at: this.now(), started_at: null });
      return { data: id, error: null };
    }
    if (name === "copilot_mark_submitted") {
      const run = runs.find((r) => r.id === args.p_run && r.user_id === sub);
      if (!run) return { data: null, error: pgError("42501", "Remplissage introuvable.") };
      if (run.state === "submitted") return { data: { ...run }, error: null };
      if (!["review", "unconfirmed"].includes(String(run.state))) return { data: null, error: pgError("P0001", "Ce remplissage n'en est pas à l'envoi.") };
      const at = this.now();
      Object.assign(run, { state: "submitted", submitted_at: at, submit_clicked_at: run.submit_clicked_at ?? at, updated_at: at });
      const app = this.tables.application.find((a) => a.id === run.application_id)!;
      Object.assign(app, { status: "applied", apply_status: "submitted", submitted_at: at, current_step: "sent", updated_at: at });
      const note = String(args.p_note ?? "Envoyée par toi, formulaire rempli avec le copilote").slice(0, 300);
      this.tables.application_event.push({ application_id: app.id, step: "sent", occurred_at: at, source: "copilot", note });
      this.tables.activity.push({ application_id: app.id, type: "status_change", content: "Candidature envoyée (copilote)" });
      return { data: { ...run }, error: null };
    }
    return { data: null, error: pgError("PGRST202", `Could not find the function public.${name}`) };
  }

  /** Lignes que ce compte voit (RLS). */
  visible(table: string, sub: string | null): Row[] {
    if (!sub) return [];
    return this.tables[table].filter((r) => (OWNED.includes(table) ? r.user_id === sub : !r.only_for || r.only_for === sub));
  }
}

/** Colonne demandée : `col`, ou `alias:col->clé` (sous-objet JSON). */
function project(row: Row, columns: string): Row {
  if (columns === "*") return { ...row };
  return Object.fromEntries(
    columns.split(",").map((c) => {
      const [alias, expr] = c.includes(":") ? c.split(":") : [null, c];
      const [col, ...path] = expr.split("->");
      const value = path.reduce<unknown>((v, k) => (v && typeof v === "object" ? (v as Row)[k] : null), row[col]);
      return [alias ?? col, value === undefined ? null : structuredClone(value)];
    }),
  );
}

class FakeQuery implements PromiseLike<Result> {
  private op: "select" | "insert" | "update" | "delete" | "upsert" = "select";
  private columns: string | null = null;
  private payload: Row[] = [];
  private ignoreDuplicates = false;
  private filters: ((r: Row) => boolean)[] = [];
  private sorts: { col: string; ascending: boolean }[] = [];
  private max: number | null = null;
  private offset = 0;
  private one: "single" | "maybe" | null = null;

  constructor(private db: FakeDb, private table: string, private sub: string | null) {}

  // Le second argument (`{ count }`, `fetchAllRows`) est accepté et ignoré : le banc rend toujours `count` absent.
  select(columns = "*") { this.columns = columns; return this; }
  insert(rows: Row | Row[]) { this.op = "insert"; this.payload = Array.isArray(rows) ? rows : [rows]; return this; }
  upsert(rows: Row | Row[], opts: { onConflict?: string; ignoreDuplicates?: boolean } = {}) {
    this.op = "upsert"; this.payload = Array.isArray(rows) ? rows : [rows]; this.ignoreDuplicates = opts.ignoreDuplicates === true; return this;
  }
  update(patch: Row) { this.op = "update"; this.payload = [patch]; return this; }
  delete() { this.op = "delete"; return this; }
  private used: string[] = [];
  eq(col: string, v: unknown) { this.used.push(col); this.filters.push((r) => r[col] === v); return this; }
  is(col: string, v: null) { this.used.push(col); this.filters.push((r) => (r[col] ?? null) === v); return this; }
  in(col: string, vs: unknown[]) { this.filters.push((r) => vs.includes(r[col])); return this; }
  /** Strictement avant — des dates : comparées comme des instants, pas comme du texte. */
  lt(col: string, v: string) { this.used.push(col); this.filters.push((r) => r[col] != null && Date.parse(String(r[col])) < Date.parse(v)); return this; }
  not(col: string, op: string, v: string | null) {
    this.used.push(col);
    if (op === "is" && v === null) { this.filters.push((r) => (r[col] ?? null) !== null); return this; }
    if (op !== "in" || v === null) throw new Error(`fausse base : not(${op}) non géré`);
    const list = v.replace(/^\(|\)$/g, "").split(",");
    this.filters.push((r) => !list.includes(String(r[col])));
    return this;
  }
  order(col: string, opts: { ascending?: boolean } = {}) { this.sorts.push({ col, ascending: opts.ascending !== false }); return this; }
  limit(n: number) { this.max = n; return this; }
  /** Une page, comme PostgREST (`fetchAllRows`). */
  range(from: number, to: number) { this.offset = from; this.max = to - from + 1; return this; }
  maybeSingle() { this.one = "maybe"; return this; }
  single() { this.one = "single"; return this; }

  then<A = Result, B = never>(ok?: ((v: Result) => A | PromiseLike<A>) | null, ko?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    return Promise.resolve().then(() => this.run()).then(ok, ko);
  }

  private run(): Result {
    const { db, table, sub } = this;
    db.calls.push(`${this.op} ${table}`);
    if (db.failNext) {
      const error = pgError(db.failNext.code, db.failNext.message);
      db.failNext = null;
      return { data: null, error };
    }
    if (!db.tables[table] || (table === "attestation_choice" && db.without083) || (table === "copilot_answer" && db.without116) || (table === "application_official_form" && db.without112)) return { data: null, error: pgError("PGRST205", `Could not find the table 'public.${table}'`) };
    if ((table === "opportunity" || table === "my_opportunity") && db.without125 && [...this.used, ...(this.columns ?? "").split(",")].some((c) => c.startsWith("expired_"))) return { data: null, error: pgError("42703", `column ${table}.expired_at does not exist`) };
    if (table === "opportunity" && db.without111 && [...this.used, ...(this.columns ?? "").split(",")].includes("apply_limit")) return { data: null, error: pgError("42703", "column opportunity.apply_limit does not exist") };
    const op = this.op === "upsert" ? "insert" : this.op;
    if (!sub || !(GRANTS[table] ?? []).includes(op)) return { data: null, error: pgError("42501", `permission denied for table ${table}`) };
    if (COLUMNS[table]) {
      const asked = [...this.used, ...this.sorts.map((o) => o.col), ...(this.columns ?? "*").split(",").map((c) => c.split(":").pop()!.split("->")[0])];
      if (asked.some((c) => !COLUMNS[table].includes(c))) return { data: null, error: pgError("42501", `permission denied for table ${table}`) };
    }
    const matching = () => db.visible(table, sub).filter((r) => this.filters.every((f) => f(r)));
    let rows: Row[];
    if (this.op === "select") {
      rows = matching();
    } else if (this.op === "insert" || this.op === "upsert") {
      const made = this.insertRows();
      if ("code" in made) return { data: null, error: made };
      rows = made;
    } else if (this.op === "update") {
      if (table === "application") db.beforeApplicationUpdate?.();
      rows = matching();
      for (const row of rows) {
        const error = this.updateRow(row, this.payload[0]);
        if (error) return { data: null, error };
      }
    } else {
      rows = matching();
      db.tables[table] = db.tables[table].filter((r) => !rows.includes(r));
    }
    const order = (a: Row, b: Row): number => {
      for (const { col, ascending } of this.sorts) {
        if (a[col] !== b[col]) return (a[col]! < b[col]! ? -1 : 1) * (ascending ? 1 : -1);
      }
      return 0;
    };
    if (this.sorts.length) rows = [...rows].sort(order);
    if (this.max !== null || this.offset > 0) rows = rows.slice(this.offset, this.max === null ? undefined : this.offset + this.max);
    if (this.op !== "select" && this.columns === null) return { data: null, error: null };
    const out = rows.map((r) => project(r, this.columns ?? "*"));
    if (this.one === null) return { data: out, error: null };
    if (out.length === 1) return { data: out[0], error: null };
    if (out.length === 0 && this.one === "maybe") return { data: null, error: null };
    return { data: null, error: pgError("PGRST116", "JSON object requested, multiple (or no) rows returned") };
  }

  /** Insertion en un seul ordre SQL : tout passe, ou rien. */
  private insertRows(): Row[] | PgError {
    const { db, table, sub } = this;
    const at = db.now();
    const made: Row[] = [];
    for (const given of this.payload) {
      if (table === "copilot_batch") {
        made.push({ id: crypto.randomUUID(), label: null, closed_at: null, ...given, user_id: sub, created_at: at });
      } else if (table === "copilot_run") {
        // Garde 080 : compte et état imposés ; la candidature doit être celle de l'appelant.
        if (!db.tables.application.some((a) => a.id === given.application_id && a.user_id === sub)) return pgError("42501", "Candidature introuvable.");
        const live = [...db.tables.copilot_run, ...made].some((r) => r.application_id === given.application_id && !TERMINAL.includes(String(r.state)));
        if (live) return pgError("23505", 'duplicate key value violates unique constraint "copilot_run_one_live"');
        made.push({
          id: crypto.randomUUID(), batch_id: null, position: 0, provider: null, form_url: null, step_index: 0, step_count: null,
          survey: null, counts: null, client: null, heartbeat_at: null, ...given,
          user_id: sub, state: "queued", blocked_reason: null, submit_clicked_at: null, submitted_at: null, created_at: at, updated_at: at,
        });
      } else if (table === "copilot_field_outcome") {
        const twice = [...db.tables.copilot_field_outcome, ...made].some((r) => r.run_id === given.run_id && r.field_key === given.field_key);
        if (twice && this.op === "upsert" && this.ignoreDuplicates) continue;
        if (twice) return pgError("23505", 'duplicate key value violates unique constraint "copilot_field_outcome_run_id_field_key_key"');
        if (!db.tables.copilot_run.some((r) => r.id === given.run_id && r.user_id === sub)) return pgError("23503", "insert or update on table violates foreign key constraint");
        made.push({ ...given, user_id: sub, created_at: at });
      } else if (table === "attestation_choice") {
        // 083 : dix types (jamais « other »), trois choix ; une ligne par compte et par type.
        if (!ATTESTATION_TYPES.includes(String(given.type))) return pgError("23514", 'new row for relation "attestation_choice" violates check constraint "attestation_choice_type_check"');
        if (!["check", "leave", "ask"].includes(String(given.choice))) return pgError("23514", 'new row for relation "attestation_choice" violates check constraint "attestation_choice_choice_check"');
        const mine = db.tables.attestation_choice.find((r) => r.user_id === sub && r.type === given.type);
        if (mine && this.op !== "upsert") return pgError("23505", 'duplicate key value violates unique constraint "attestation_choice_pkey"');
        if (mine) Object.assign(mine, { choice: given.choice, decided_at: given.decided_at ?? at });
        else made.push({ decided_at: at, ...given, user_id: sub });
      } else if (table === "copilot_answer") {
        // 116 : jamais une question de diversité ou de droit au travail ; un texte ou une liste de
        // textes ; un fait de profil d'une section ordinaire ; une ligne par (compte, employeur, question).
        const value = given.value;
        const text = (v: unknown) => typeof v === "string" && v.length >= 1 && v.length <= 2000;
        if (typeof given.label !== "string" || given.label === "" || NEVER_KEPT.test(given.label)) return pgError("23514", 'new row for relation "copilot_answer" violates check constraint "copilot_answer_label_check"');
        if (!(text(value) || (Array.isArray(value) && value.length >= 1 && value.length <= 50 && value.every((v) => typeof v === "string")))) return pgError("23514", 'new row for relation "copilot_answer" violates check constraint "copilot_answer_value_check"');
        if (given.profile_key != null && !/^(education|employment|availability|application)\.[a-z_]{1,40}$/.test(String(given.profile_key))) return pgError("23514", 'new row for relation "copilot_answer" violates check constraint "copilot_answer_profile_key_check"');
        const mine = db.tables.copilot_answer.find((r) => r.user_id === sub && r.scope === (given.scope ?? "") && r.question === given.question);
        if (mine && this.op !== "upsert") return pgError("23505", 'duplicate key value violates unique constraint "copilot_answer_pkey"');
        if (mine) Object.assign(mine, structuredClone(given), { updated_at: given.updated_at ?? at });
        else if ([...db.tables.copilot_answer, ...made].filter((r) => r.user_id === sub).length >= 500) return pgError("P0001", "copilot_answer : 500 réponses retenues au plus par compte");
        else made.push({ scope: "", options: null, profile_key: null, created_at: at, updated_at: at, ...structuredClone(given), user_id: sub });
      } else {
        return pgError("0A000", `fausse base : insertion dans ${table} non gérée`);
      }
    }
    db.tables[table].push(...made);
    return made;
  }

  private updateRow(row: Row, patch: Row): PgError | null {
    const next = { ...row, ...structuredClone(patch) };
    if (this.table === "copilot_run") {
      // Garde 080 : un remplissage terminé ne bouge plus ; « envoyée » ne s'écrit que par la RPC.
      if (TERMINAL.includes(String(row.state)) && next.state !== row.state) return pgError("P0001", "Ce remplissage est terminé.");
      if (next.state === "submitted" && row.state !== "submitted") return pgError("P0001", "Passe par copilot_mark_submitted pour marquer une candidature envoyée.");
      if ((next.state === "blocked") !== (next.blocked_reason !== null)) return pgError("23514", 'new row for relation "copilot_run" violates check constraint "copilot_run_check"');
      if (next.form_url !== null && !/^https:\/\//.test(String(next.form_url))) return pgError("23514", 'new row for relation "copilot_run" violates check constraint "copilot_run_form_url_check"');
    }
    Object.assign(row, next, { updated_at: this.db.now() });
    return null;
  }
}
