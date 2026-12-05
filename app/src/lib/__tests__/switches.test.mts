import assert from "node:assert/strict";
import { describe, it } from "node:test";

const { createSwitchReader, parseSwitches, SWITCH_OFF_MESSAGE } = await import("../switches-core");

describe("interrupteurs (236)", () => {
  it("lit l'objet de kairo_switches()", () => {
    assert.deepEqual(
      parseSwitches({ scan: false, ai_scoring: true, gmail_sync: true, mcp_write: false, signups: true }),
      { scan: false, ai_scoring: true, gmail_sync: true, mcp_write: false, signups: true },
    );
  });

  it("un interrupteur absent ou illisible est allumé (une panne ne coupe rien)", () => {
    assert.deepEqual(parseSwitches({ scan: false, mcp_write: "non" }), {
      scan: false, ai_scoring: true, gmail_sync: true, mcp_write: true, signups: true,
    });
    assert.equal(parseSwitches(null).scan, true);
    assert.equal(parseSwitches("x").ai_scoring, true);
  });

  it("garde la valeur 60 s : une lecture de la base par minute au plus", async () => {
    let calls = 0;
    let t = 0;
    const reader = createSwitchReader({
      fetch: async () => { calls += 1; return { scan: false }; },
      now: () => t,
    });
    assert.equal(await reader.isOn("scan"), false);
    t = 59_000;
    assert.equal(await reader.isOn("scan"), false);
    assert.equal(calls, 1);
    t = 61_000;
    await reader.isOn("ai_scoring");
    assert.equal(calls, 2);
  });

  it("deux lectures en même temps ne font qu'un appel", async () => {
    let calls = 0;
    const reader = createSwitchReader({
      fetch: async () => { calls += 1; await new Promise((r) => setTimeout(r, 5)); return {}; },
      now: () => 0,
    });
    await Promise.all([reader.isOn("scan"), reader.isOn("mcp_write"), reader.isOn("signups")]);
    assert.equal(calls, 1);
  });

  it("base injoignable : tout est allumé, nouvel essai 10 s plus tard", async () => {
    let calls = 0;
    let t = 0;
    const reader = createSwitchReader({
      fetch: async () => { calls += 1; throw new Error("fetch failed"); },
      now: () => t,
    });
    assert.equal(await reader.isOn("scan"), true);
    t = 5_000;
    await reader.isOn("scan");
    assert.equal(calls, 1);
    t = 11_000;
    await reader.isOn("scan");
    assert.equal(calls, 2);
  });

  it("le message montré quand c'est coupé ne dit rien de technique", () => {
    for (const msg of Object.values(SWITCH_OFF_MESSAGE)) {
      assert.match(msg, /momentanément/);
      assert.doesNotMatch(msg, /switch|interrupteur|kairo_|flag/i);
    }
  });
});
