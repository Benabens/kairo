// Audit du 18/10 (D5) : la vue de l'Inbox servie avec la page portait tous les paliers alors que
// l'écran démarre sur 70+ — clés différentes, la lecture serveur était jetée à chaque chargement et
// l'écran relisait (deux fois : réglages par défaut, puis ceux du navigateur).
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const { inboxQueryKey, initialInboxQuery, inboxQueryOf } = await import("../inbox-view");
const { DEFAULT_COLLAPSED, DEFAULT_SCORE_FILTER, parseInboxPrefs } = await import("../inbox");

const clock = { today: "2026-10-18", lastVisitAt: "2026-10-17T00:00:00.000Z" };
const screen = {
  space: "stages" as const,
  sort: "score" as const,
  group: "auto" as const,
  scoreFilter: DEFAULT_SCORE_FILTER,
  kinds: null,
  sources: null,
  due: "all" as const,
  onlyNew: false,
  onlyIds: null,
  collapsed: [...DEFAULT_COLLAPSED],
  ...clock,
};

describe("la vue servie avec la page est celle que l'écran demande d'abord", () => {
  it("réglages par défaut : même clé", () => {
    assert.equal(inboxQueryKey(initialInboxQuery("stages", {}, clock)), inboxQueryKey(inboxQueryOf(screen)));
  });
  it("le défaut de l'écran ne lit que 70+", () => {
    assert.deepEqual([...initialInboxQuery("stages", {}, clock).tiers].sort(), ["good", "great", "top"]);
  });
  it("réglages gardés par le navigateur : la page sert la vue de CES réglages", () => {
    const prefs = { sort: "due" as const, group: "company" as const, collapsed: ["tier:top"] };
    assert.equal(
      inboxQueryKey(initialInboxQuery("jobs", prefs, clock)),
      inboxQueryKey(inboxQueryOf({ ...screen, space: "jobs", ...prefs })),
    );
  });
});

describe("réglages de l'Inbox lus dans un cookie ou le navigateur", () => {
  it("garde ce qui est reconnu, jette le reste", () => {
    assert.deepEqual(parseInboxPrefs({ sort: "due", group: "zzz", collapsed: ["tier:weak", 3] }), { sort: "due", collapsed: ["tier:weak"] });
  });
  it("illisible : rien", () => {
    assert.deepEqual(parseInboxPrefs("pas du json"), {});
    assert.deepEqual(parseInboxPrefs(null), {});
  });
});
