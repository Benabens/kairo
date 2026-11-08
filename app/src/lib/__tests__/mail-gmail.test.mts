import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CONNECT_RESULT,
  GMAIL_SCOPE,
  authUrl,
  backfillLine,
  connectResult,
  gmailFull,
  gmailNeedsReconnect,
  parseGmailBox,
  parseSlots,
  scopeIsReadOnly,
  type GmailState,
} from "../mail-gmail.ts";
import { exchangeCode, gmailConfig, newAttempt, readAttempt, sealToken, unsealToken } from "../mail-gmail-server.ts";

const KEY = Buffer.from(Array.from({ length: 32 }, (_, i) => i));
const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";

test("l'autorisation demandée à Google : lecture seule, jeton de rafraîchissement, PKCE S256", () => {
  const url = new URL(authUrl({ clientId: "cid", redirectUri: "https://app.kairocareer.app/api/mail/google/callback", state: "st", challenge: "ch" }));
  assert.equal(url.origin + url.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(url.searchParams.get("scope"), GMAIL_SCOPE);
  assert.equal(url.searchParams.get("access_type"), "offline");
  assert.equal(url.searchParams.get("prompt"), "consent");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("include_granted_scopes"), "false");
  assert.equal(url.searchParams.get("state"), "st");
});

test("un jeton qui donne plus que la lecture de Gmail est refusé", () => {
  assert.equal(scopeIsReadOnly(GMAIL_SCOPE), true);
  assert.equal(scopeIsReadOnly(`${GMAIL_SCOPE} https://www.googleapis.com/auth/gmail.send`), false);
  assert.equal(scopeIsReadOnly("https://mail.google.com/"), false);
  assert.equal(scopeIsReadOnly(""), false);
});

test("l'état de l'autorisation n'est valable que pour ce compte, cet état, dix minutes", () => {
  const now = Date.UTC(2026, 9, 22, 12);
  const a = newAttempt(ALICE, KEY, now);
  assert.ok(readAttempt(a.cookie, ALICE, KEY, a.state, now + 60_000));
  assert.equal(readAttempt(a.cookie, BOB, KEY, a.state, now), null); // un autre compte
  assert.equal(readAttempt(a.cookie, ALICE, KEY, `${a.state}x`, now), null); // un autre état
  assert.equal(readAttempt(a.cookie, ALICE, KEY, a.state, now + 11 * 60_000), null); // expiré
  assert.equal(readAttempt(undefined, ALICE, KEY, a.state, now), null);
  assert.equal(readAttempt("v1.abc.def", ALICE, KEY, a.state, now), null); // illisible
  // Un jeton scellé (même clé, même compte) ne passe jamais pour l'état d'une autorisation.
  const token = sealToken({ refreshToken: "1//r", accessToken: "a", scope: GMAIL_SCOPE }, ALICE, KEY);
  assert.equal(readAttempt(token, ALICE, KEY, a.state, now), null);
  assert.equal(unsealToken(a.cookie, ALICE, KEY), null);
});

test("le jeton de rafraîchissement est scellé pour SON compte", () => {
  const sealed = sealToken({ refreshToken: "1//r", accessToken: "a", scope: GMAIL_SCOPE }, ALICE, KEY);
  assert.match(sealed, /^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]+$/);
  assert.ok(!sealed.includes("1//r"));
  assert.equal(unsealToken(sealed, ALICE, KEY), "1//r");
  assert.equal(unsealToken(sealed, BOB, KEY), null);
});

test("l'échange du code : le vérificateur PKCE part, un refus ou un jeton incomplet ne donnent rien", async () => {
  const cfg = { clientId: "cid", clientSecret: "sec", redirectUri: "https://app.kairocareer.app/api/mail/google/callback", key: KEY };
  let sent = new URLSearchParams();
  const ok = (async (_url: string, init: RequestInit) => {
    sent = new URLSearchParams(String(init.body));
    return new Response(JSON.stringify({ refresh_token: "1//r", access_token: "a", scope: GMAIL_SCOPE }), { status: 200 });
  }) as unknown as typeof fetch;
  assert.deepEqual(await exchangeCode(cfg, "code", "verif", ok), { refreshToken: "1//r", accessToken: "a", scope: GMAIL_SCOPE });
  assert.equal(sent.get("code_verifier"), "verif");
  assert.equal(sent.get("redirect_uri"), cfg.redirectUri);
  assert.equal(sent.get("grant_type"), "authorization_code");
  const refused = (async () => new Response("{}", { status: 400 })) as unknown as typeof fetch;
  assert.equal(await exchangeCode(cfg, "code", "verif", refused), null);
  const revoked: string[] = [];
  const noRefresh = (async (url: string, init: RequestInit) => {
    if (url.includes("/revoke")) revoked.push(String(new URLSearchParams(String(init.body)).get("token")));
    return new Response(JSON.stringify({ access_token: "a", scope: GMAIL_SCOPE }), { status: 200 });
  }) as unknown as typeof fetch;
  assert.equal(await exchangeCode(cfg, "code", "verif", noRefresh), null);
  assert.deepEqual(revoked, ["a"]); // l'accès inutile est retiré tout de suite
});

test("sans client ni clé de scellement, la connexion n'est pas ouverte", () => {
  assert.equal(gmailConfig({}), null);
  assert.equal(gmailConfig({ GOOGLE_MAIL_CLIENT_ID: "c", GOOGLE_MAIL_CLIENT_SECRET: "s" }), null);
  const cfg = gmailConfig({ GOOGLE_MAIL_CLIENT_ID: "c", GOOGLE_MAIL_CLIENT_SECRET: "s", KAIRO_MAIL_TOKEN_KEY: KEY.toString("base64") });
  assert.ok(cfg && cfg.redirectUri.endsWith("/api/mail/google/callback"));
});

test("la boîte connectée et son rattrapage, en clair", () => {
  const box = parseGmailBox({
    address: "ben@gmail.com",
    connected_at: "2026-10-22T10:00:00Z",
    backfill_since: "2026-07-01",
    backfill_until: "2026-09-12T00:00:00Z",
    backfill_done_at: null,
    backfill_read: 120,
    backfill_found: 9,
    error: null,
  })!;
  assert.equal(backfillLine(box), "Rattrapage depuis le 1 juil. : jusqu'au 12 sept. pour l'instant · 120 e-mails relus, 9 candidatures trouvées");
  assert.equal(backfillLine({ ...box, backfillDoneAt: "2026-10-22T11:00:00Z" }), "Rattrapage depuis le 1 juil. : terminé · 120 e-mails relus, 9 candidatures trouvées");
  assert.equal(backfillLine({ ...box, backfillUntil: null, backfillRead: 0, backfillFound: 0 }), "Rattrapage depuis le 1 juil. : il démarre à la première lecture");
  assert.equal(parseGmailBox({ address: "x" }), null);
});

test("l'incident Gmail expiré est reconnu pour le bandeau global", () => {
  const box = parseGmailBox({ connected_at: "2026-11-07T08:00:00Z", error: "Autorisation Gmail retirée ou expirée : reconnecte Gmail dans Courrier" });
  assert.equal(gmailNeedsReconnect(box), true);
  assert.equal(gmailNeedsReconnect({ ...box!, error: "débit limité" }), false);
});

test("complète : plus de place et pas déjà connectée", () => {
  const base: GmailState = { available: true, configured: true, box: null, slots: { cap: 100, used: 100 } };
  assert.equal(gmailFull(base), true);
  assert.equal(gmailFull({ ...base, slots: { cap: 100, used: 99 } }), false);
  assert.equal(gmailFull({ ...base, box: parseGmailBox({ connected_at: "2026-10-22T10:00:00Z" }) }), false);
});

test("le retour de Google se dit en clair, et rien d'autre ne passe", () => {
  assert.equal(connectResult("connected"), "connected");
  assert.equal(connectResult("<script>"), null);
  assert.equal(connectResult("toString"), null); // pas une clé héritée du prototype
  assert.equal(connectResult(null), null);
  assert.match(CONNECT_RESULT.full, /adresse de suivi/);
});

test("les places : plafond, prises, la sienne, et si une boîte est encore connectée", () => {
  assert.deepEqual(parseSlots([{ cap: 100, used: 37, mine: false, connected: true }]), { cap: 100, used: 37, mine: false, connected: true });
  assert.equal(parseSlots(null), null);
  assert.equal(parseSlots([{ cap: "100" }]), null);
});
