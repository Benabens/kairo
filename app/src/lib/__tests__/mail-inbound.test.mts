import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mailForwardEnabled, parseInboundEvent, verifySvix } from "../mail-inbound.ts";

const KEY = Buffer.from("cle-de-test-du-webhook-resend-32o").toString("base64");
const SECRET = `whsec_${KEY}`;
const NOW = 1_792_483_200;

function sign(body: string, id = "msg_2Lh", ts = NOW, key = KEY): string {
  return `v1,${createHmac("sha256", Buffer.from(key, "base64")).update(`${id}.${ts}.${body}`).digest("base64")}`;
}

const BODY = JSON.stringify({
  type: "email.received",
  created_at: "2026-10-20T08:00:01.000Z",
  data: {
    email_id: "4ef9a417-02e9-4d39-ad75-9611e0fcc33c",
    created_at: "2026-10-20T08:00:00.000Z",
    from: "Optiver Recruiting <careers@optiver.com>",
    to: ["0123456789abcdef0123456789abcdef@suivi.kairocareer.app"],
    subject: "Your application",
  },
});

test("une signature Svix juste passe ; tout le reste est refusé", () => {
  const ok = { body: BODY, id: "msg_2Lh", timestamp: String(NOW), signature: sign(BODY), secret: SECRET, nowSec: NOW };
  assert.equal(verifySvix(ok), true);
  // Plusieurs signatures (rotation du secret chez Resend) : une seule juste suffit.
  assert.equal(verifySvix({ ...ok, signature: `v1,AAAA ${sign(BODY)}` }), true);
  assert.equal(verifySvix({ ...ok, body: BODY.replace("Optiver", "Optiver ") }), false);
  assert.equal(verifySvix({ ...ok, signature: sign(BODY, "msg_autre") }), false);
  assert.equal(verifySvix({ ...ok, signature: sign(BODY, "msg_2Lh", NOW, Buffer.from("autre cle").toString("base64")) }), false);
  // Rejouée plus de 5 minutes après : refusée.
  assert.equal(verifySvix({ ...ok, nowSec: NOW + 301 }), false);
  assert.equal(verifySvix({ ...ok, signature: null }), false);
  assert.equal(verifySvix({ ...ok, secret: "" }), false);
});

test("l'événement « email.received » donne de quoi trouver le compte, rien d'autre", () => {
  const ev = parseInboundEvent(JSON.parse(BODY));
  assert.deepEqual(ev, {
    resendId: "4ef9a417-02e9-4d39-ad75-9611e0fcc33c",
    to: ["0123456789abcdef0123456789abcdef@suivi.kairocareer.app"],
    receivedAt: "2026-10-20T08:00:00.000Z",
    from: "Optiver Recruiting <careers@optiver.com>",
    subject: "Your application",
  });
  assert.equal(parseInboundEvent({ type: "email.sent", data: {} }), null);
  assert.equal(parseInboundEvent({ type: "email.received", data: { email_id: "../../etc" } }), null);
  assert.equal(parseInboundEvent(null), null);
});

test("fermée tant que tout n'est pas posé", () => {
  assert.equal(mailForwardEnabled({}), false);
  assert.equal(mailForwardEnabled({ KAIRO_MAIL_FORWARD: "1", RESEND_INBOUND_WEBHOOK_SECRET: SECRET }), false);
  assert.equal(
    mailForwardEnabled({ KAIRO_MAIL_FORWARD: "1", RESEND_INBOUND_WEBHOOK_SECRET: SECRET, MAIL_INBOUND_RPC_SECRET: "x", KAIRO_MAIL_FORWARD_DOMAIN: "suivi.kairocareer.app" }),
    true,
  );
});

test("Resend poste sans session : la route est publique, sa garde est la signature", async () => {
  const { isPublicPath } = await import("../auth-guard.ts");
  assert.equal(isPublicPath("/api/mail/inbound"), true);
  assert.equal(isPublicPath("/api/mail/other"), false);
});
