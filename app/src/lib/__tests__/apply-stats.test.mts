/** Taux de réussite de « Candidater » par plateforme (page d'administration, migration 093) :
 * des comptes rendus par la base aux lignes que la page montre. Module pur. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const S = await import("../apply-stats");

const row = (over: Record<string, unknown>) => ({ channel: "copilot", step: "fill", platform: "greenhouse", outcome: "sent", reason: null, n: 1, prepared: 1, ...over });

describe("comptes de la base → lignes par plateforme", () => {
  it("une ligne par plateforme : lancées, préparées, envoyées, bloquées, et le taux d'envoi", () => {
    const lines = S.platformLines(
      S.parseStats([
        row({ outcome: "sent", n: 6, prepared: 6 }),
        row({ outcome: "ready", n: 2, prepared: 2 }),
        row({ outcome: "blocked", reason: "login_required", n: 1, prepared: 0 }),
        row({ outcome: "abandoned", n: 1, prepared: 1 }),
        row({ platform: "lever", outcome: "blocked", reason: "no_form", n: 2, prepared: 0 }),
      ]),
      "copilot",
    );
    assert.deepEqual(lines.map((l) => l.label), ["Greenhouse", "Lever"]);
    const [gh, lever] = lines;
    assert.deepEqual(
      { started: gh.started, prepared: gh.prepared, sent: gh.sent, blocked: gh.blocked, abandoned: gh.abandoned, pending: gh.pending, sentRate: gh.sentRate },
      { started: 10, prepared: 9, sent: 6, blocked: 1, abandoned: 1, pending: 0, sentRate: 60 },
    );
    assert.deepEqual(gh.reasons, [{ label: "connexion demandée par le site", n: 1 }]);
    assert.deepEqual({ started: lever.started, sent: lever.sent, sentRate: lever.sentRate }, { started: 2, sent: 0, sentRate: 0 });
    assert.deepEqual(lever.reasons, [{ label: "pas de formulaire sur la page", n: 2 }]);
  });

  it("les plateformes les plus utilisées d'abord ; les raisons les plus fréquentes d'abord", () => {
    const lines = S.platformLines(
      S.parseStats([
        row({ platform: "lever", n: 1 }),
        row({ platform: "greenhouse", n: 5 }),
        row({ platform: "greenhouse", outcome: "blocked", reason: "error", n: 1, prepared: 0 }),
        row({ platform: "greenhouse", outcome: "blocked", reason: "unsupported", n: 3, prepared: 0 }),
      ]),
      "copilot",
    );
    assert.deepEqual(lines.map((l) => l.label), ["Greenhouse", "Lever"]);
    assert.deepEqual(lines[0].reasons.map((r) => r.n), [3, 1]);
  });

  it("ce qui est en route dit où ça attend : jamais ouverte, onglet fermé", () => {
    const [line] = S.platformLines(S.parseStats([row({ outcome: "pending", reason: "queued", n: 2, prepared: 0 }), row({ outcome: "pending", reason: "interrupted", n: 1, prepared: 0 })]), "copilot");
    assert.equal(line.pending, 3);
    assert.deepEqual(line.waiting, [{ label: "jamais ouverte", n: 2 }, { label: "onglet fermé en route", n: 1 }]);
    // Rien d'envoyé, mais rien de fini non plus : le taux reste un fait (0 %), pas un jugement.
    assert.equal(line.sentRate, 0);
  });

  it("le cloud se lit par étape : préparation, essai à blanc, envoi", () => {
    const lines = S.platformLines(
      S.parseStats([
        row({ channel: "cloud", step: "plan", outcome: "ready", n: 4, prepared: 4 }),
        row({ channel: "cloud", step: "dry_run", outcome: "blocked", reason: "captcha", n: 2, prepared: 0 }),
        row({ channel: "cloud", step: "dry_run", outcome: "ready", n: 1, prepared: 1 }),
        row({ channel: "cloud", step: "send", outcome: "blocked", reason: "send_closed", n: 1, prepared: 0 }),
        row({ channel: "copilot", n: 9 }),
      ]),
      "cloud",
    );
    assert.deepEqual(lines.map((l) => l.label), ["Greenhouse · préparation", "Greenhouse · essai à blanc", "Greenhouse · envoi"]);
    assert.deepEqual(lines[1].reasons, [{ label: "protection anti-robot", n: 2 }]);
    // Chaque étape a son taux d'aboutissement ; elles ne s'additionnent pas.
    assert.deepEqual(lines.map(S.doneRate), [100, 33, 0]);
    assert.deepEqual(lines[2].reasons, [{ label: "envoi par le cloud fermé", n: 1 }]);
  });

  it("noms lisibles : agrégateur, site d'employeur, plateforme inconnue ; un code de raison inconnu reste tel quel", () => {
    const lines = S.platformLines(
      S.parseStats([
        row({ platform: "linkedin", n: 4 }),
        row({ platform: "generic", n: 3 }),
        row({ platform: "unknown", n: 2 }),
        row({ platform: "workday", outcome: "blocked", reason: "nouvelle_raison", n: 1, prepared: 0 }),
      ]),
      "copilot",
    );
    assert.deepEqual(lines.map((l) => l.label), ["LinkedIn", "Site de l'employeur", "Plateforme inconnue", "Workday"]);
    assert.deepEqual(lines[3].reasons, [{ label: "nouvelle_raison", n: 1 }]);
  });
});

describe("ce que la base rend n'est jamais cru sur parole", () => {
  it("une ligne mal formée est écartée, un nombre négatif ou fractionnaire aussi", () => {
    const rows = S.parseStats([
      row({}),
      row({ channel: "autre" }),
      row({ outcome: "gagné" }),
      row({ n: -1 }),
      row({ n: 1.5 }),
      row({ platform: "" }),
      row({ prepared: 5, n: 2 }),
      null,
      "x",
    ]);
    // La bonne ligne, et celle dont « préparées » dépassait le total : ramenée au total.
    assert.equal(rows.length, 2);
    assert.equal(rows[1].prepared, 2);
    assert.deepEqual(S.parseStats("pas une liste"), []);
  });

  it("« pourquoi » : les raisons du blocage, ce que la personne a fermé, ce qui attend — ou rien", () => {
    const [line] = S.platformLines(
      S.parseStats([
        row({ n: 2 }),
        row({ outcome: "blocked", reason: "login_required", n: 3, prepared: 0 }),
        row({ outcome: "blocked", reason: "no_form", n: 1, prepared: 0 }),
        row({ outcome: "abandoned", n: 2, prepared: 1 }),
        row({ outcome: "pending", reason: "queued", n: 1, prepared: 0 }),
        row({ outcome: "pending", n: 1, prepared: 0 }),
      ]),
      "copilot",
    );
    const why = S.whyLine(line);
    assert.equal(why.replaceAll("\u00a0", " "), "connexion demandée par le site × 3, pas de formulaire sur la page × 1 · fermées par la personne × 2 · en route × 2 (jamais ouverte × 1)");
    // « × 3 » ne se détache pas de ce qu'il compte : jamais une espace sécable autour du signe.
    assert.doesNotMatch(why, / ×|× /);
    const [clean] = S.platformLines(S.parseStats([row({ n: 4 })]), "copilot");
    assert.equal(S.whyLine(clean), "—");
  });

  it("un total : la somme des lignes, et son taux", () => {
    const lines = S.platformLines(S.parseStats([row({ n: 3, prepared: 3 }), row({ platform: "lever", outcome: "blocked", reason: "error", n: 1, prepared: 0 })]), "copilot");
    assert.deepEqual(S.totalOf(lines), { started: 4, prepared: 3, sent: 3, blocked: 1, sentRate: 75 });
    assert.deepEqual(S.totalOf([]), { started: 0, prepared: 0, sent: 0, blocked: 0, sentRate: null });
  });
});
