import { test } from "node:test";
import assert from "node:assert/strict";
import { alertMessage, parseRailwayEvent, tokenMatches } from "../railway-webhook.ts";
import { isPublicPath } from "../auth-guard.ts";

test("webhook Railway : un plantage devient une alerte nommant le service", () => {
  const alert = parseRailwayEvent({
    type: "Deployment.crashed",
    resource: { service: { id: "s", name: "kairo-llm-worker" }, environment: { name: "production" } },
  });
  assert.deepEqual(alert, {
    type: "Deployment.crashed",
    service: "kairo-llm-worker",
    environment: "production",
    alerting: true,
  });
  assert.equal(alertMessage(alert!), "Railway : kairo-llm-worker a planté (production)");
});

test("webhook Railway : l'ancienne forme (service.name) est lue aussi", () => {
  const alert = parseRailwayEvent({ type: "Deployment.oom_killed", service: { name: "kairo-apply" } });
  assert.equal(alert?.service, "kairo-apply");
  assert.equal(alert?.environment, "inconnu");
  assert.match(alertMessage(alert!), /manqué de mémoire/);
});

test("webhook Railway : un déploiement réussi est accepté sans alerte", () => {
  assert.equal(parseRailwayEvent({ type: "Deployment.deployed" })?.alerting, false);
});

test("webhook Railway : étiquettes bornées, rien d'arbitraire ne passe", () => {
  const alert = parseRailwayEvent({
    type: "Deployment.failed",
    resource: { service: { name: "<script>alert(1)</script>" }, environment: { name: "x".repeat(200) } },
  });
  assert.equal(alert?.service, "inconnu");
  assert.equal(alert?.environment, "inconnu");
  assert.equal(parseRailwayEvent({ nope: 1 }), null);
  assert.equal(parseRailwayEvent("Deployment.crashed"), null);
});

test("webhook Railway : secret exigé, comparé entier", () => {
  assert.equal(tokenMatches("abc", "abc"), true);
  assert.equal(tokenMatches("abd", "abc"), false);
  assert.equal(tokenMatches("ab", "abc"), false);
  assert.equal(tokenMatches(null, "abc"), false);
  assert.equal(tokenMatches("abc", undefined), false);
  assert.equal(tokenMatches("", ""), false);
});

test("surveillance : la sonde et le webhook passent sans session", () => {
  assert.equal(isPublicPath("/api/health"), true);
  assert.equal(isPublicPath("/api/ops/railway"), true);
  assert.equal(isPublicPath("/api/ops"), false);
});
