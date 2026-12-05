import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { supportMail } from "../support";

const base = {
  message: "Le bouton Exporter ne fait rien sur Safari.",
  page: "/reglages#abonnement",
  email: "ada@exemple.fr",
  userId: "0f8f2a3e-1111-4222-8333-444455556666",
  userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_2) AppleWebKit/605.1.15 Safari/605.1.15",
  now: new Date("2026-12-06T09:30:00Z"),
};

describe("support : « Un souci, une idée ? »", () => {
  it("écrit au support avec la page, le compte et le navigateur", () => {
    const out = supportMail(base);
    assert.ok(out.ok);
    assert.match(out.mail.subject, /Un souci, une idée/);
    assert.match(out.mail.subject, /ada@exemple\.fr/);
    for (const want of ["Le bouton Exporter ne fait rien sur Safari.", "/reglages#abonnement", "ada@exemple.fr", base.userId, "Safari/605.1.15"]) {
      assert.ok(out.mail.text.includes(want), want);
    }
    assert.equal(out.replyTo, "ada@exemple.fr");
  });

  it("échappe le message dans la version HTML", () => {
    const out = supportMail({ ...base, message: "<script>alert(1)</script> & co" });
    assert.ok(out.ok);
    assert.ok(out.mail.html);
    assert.doesNotMatch(out.mail.html, /<script>/);
    assert.match(out.mail.html, /&lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; co/);
  });

  it("refuse un message vide ou trop long, en le disant", () => {
    const empty = supportMail({ ...base, message: "   " });
    assert.equal(empty.ok, false);
    assert.match(empty.ok ? "" : empty.error, /Écris/);
    const long = supportMail({ ...base, message: "x".repeat(5001) });
    assert.equal(long.ok, false);
    assert.match(long.ok ? "" : long.error, /5 000/);
  });

  it("ne garde de la page qu'un chemin de l'app, sans paramètres", () => {
    const out = supportMail({ ...base, page: "https://evil.example/x?token=abc" });
    assert.ok(out.ok);
    assert.ok(!out.mail.text.includes("evil.example"));
    assert.ok(!out.mail.text.includes("token=abc"));
    const q = supportMail({ ...base, page: "/offres/42?code=secret#fiche" });
    assert.ok(q.ok);
    assert.ok(q.mail.text.includes("/offres/42#fiche"));
    assert.ok(!q.mail.text.includes("secret"));
  });

  it("coupe un navigateur démesuré et enlève les retours à la ligne de l'objet", () => {
    const out = supportMail({ ...base, email: "ada@exemple.fr\nBcc: x@y.z", userAgent: "U".repeat(2000) });
    assert.ok(out.ok);
    assert.doesNotMatch(out.mail.subject, /\n/);
    assert.equal(out.replyTo, null);
    assert.ok(out.mail.text.length < 3000);
  });
});

describe("routes du compte : un POST venu d'un autre site est refusé", () => {
  it("suppression, reprise d'abonnement et support passent par sameOriginPost avant tout", () => {
    for (const r of ["account/delete", "billing/resume", "support"]) {
      const src = readFileSync(new URL(`../../app/api/${r}/route.ts`, import.meta.url), "utf8");
      const body = src.slice(src.indexOf("export async function POST"));
      assert.match(body.split("\n")[1], /sameOriginPost\(request\.headers\)/, r);
    }
  });
});
