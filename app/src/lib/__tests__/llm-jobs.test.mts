/**
 * File llm_job côté app (chantier backend LLM) — fonctions pures, sans réseau :
 * quels changements de profil rendent les notes obsolètes (→ job rescore enfilé),
 * et le texte de Réglages « N offres à renoter · état · backend · tokens ».
 * Lancer : `npm test`.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const { profileMakesScoresStale, jobHeadline, jobState, jobMeta, formatTokens, featuredJob, aiJobs, rankStatus } =
  await import("../llm-jobs");

const base = { headline: "BA3 EPFL", keywords: ["ml", "quant"], excludeKeywords: ["senior"] };
/** Les séparateurs de milliers fr-FR sont des espaces insécables : on compare sur des espaces simples. */
const norm = (s: string) => s.replace(/[\u202f\u00a0]/g, " ");

function job(over: Record<string, unknown> = {}) {
  return {
    id: "j1", kind: "rescore", backend: "claude-cli", status: "queued", attempts: 0,
    createdAt: "2026-09-27T08:30:00Z", startedAt: null, finishedAt: null, runAfter: null,
    lastError: null, estimated: 1245, reason: "profile_changed", progress: null, usage: null,
    ...over,
  } as Parameters<typeof jobHeadline>[0];
}

describe("profileMakesScoresStale : seuls les champs de l'empreinte de scoring comptent", () => {
  it("intitulé, mots-clés recherchés ou exclus modifiés → stale", () => {
    assert.equal(profileMakesScoresStale(base, { ...base, headline: "BA4 EPFL" }), true);
    assert.equal(profileMakesScoresStale(base, { ...base, keywords: ["ml"] }), true);
    assert.equal(profileMakesScoresStale(base, { ...base, excludeKeywords: [] }), true);
  });
  it("même contenu (espaces autour de l'intitulé tolérés) → rien à renoter", () => {
    assert.equal(profileMakesScoresStale(base, { ...base, headline: "  BA3 EPFL " }), false);
    assert.equal(profileMakesScoresStale(base, { ...base }), false);
  });
  it("l'ordre des mots-clés fait partie de l'empreinte (comme côté scraper)", () => {
    assert.equal(profileMakesScoresStale(base, { ...base, keywords: ["quant", "ml"] }), true);
  });
});

describe("texte de Réglages", () => {
  it("job en attente : l'estimation du RPC", () => {
    assert.equal(norm(jobHeadline(job())), "1 245 offres dans ce recalcul");
    assert.deepEqual(jobState(job()), { label: "en attente", tone: "muted" });
    assert.equal(jobMeta(job()), "abonnement Claude Code");
  });
  it("job en cours : notées + reste, tokens cumulés", () => {
    const j = job({
      status: "running",
      progress: { scored: 612, remaining: 633, planned: 1245, passes: 2 },
      usage: { inputTokens: 800_000, outputTokens: 12_000, calls: 60, costUsd: 1.2, billed: false },
    });
    assert.equal(norm(jobHeadline(j)), "1 245 offres dans ce recalcul");
    assert.deepEqual(jobState(j), { label: "en cours (612 notées)", tone: "active" });
    assert.equal(jobMeta(j), "abonnement Claude Code · 812 k tokens");
  });
  it("job terminé : offres renotées ; job en échec : la raison", () => {
    const done = job({ status: "done", progress: { scored: 1245, remaining: 0 } });
    assert.equal(norm(jobHeadline(done)), "1 245 offres renotées");
    assert.equal(jobState(done).tone, "ok");
    const failed = job({ status: "failed", lastError: "exit 2 après 6 tentatives", attempts: 6 });
    assert.equal(jobState(failed).label, "en échec — exit 2 après 6 tentatives");
    assert.equal(jobMeta(failed), "abonnement Claude Code · 6 tentatives");
  });
  it("job sdk facturé : coût affiché ; autres types : libellé du type", () => {
    const sdk = job({ backend: "sdk", kind: "requirements", status: "done", progress: { scored: 40 },
      usage: { inputTokens: 20_000, outputTokens: 4_000, costUsd: 0.031, billed: true } });
    assert.equal(jobHeadline(sdk), "Exigences des annonces · 40 annonces traitées");
    // Un compte du cloud ne lit ni le fournisseur, ni les tokens, ni le coût de son job.
    assert.equal(jobMeta(sdk), "");
  });
  it("compte du cloud : la raison d'une attente en clair, jamais la sortie du worker", () => {
    const wait = (lastError: string) => jobState(job({ backend: "sdk", status: "waiting", lastError })).label;
    assert.equal(wait("quota pro atteint : 150 offre(s) notée(s) aujourd'hui sur 150"), "en attente — quota du jour atteint, reprise demain");
    // Sans abonnement, le worker referme le job (scoring/routing.py, NO_SUBSCRIPTION) : il le dit.
    const closed = jobState(job({ backend: "sdk", status: "failed", lastError: "abonnement Kairo requis : l'IA est réservée aux abonnés" }));
    assert.equal(closed.label, "en échec — l'IA est réservée aux abonnés");
    assert.equal(wait("plafond mensuel atteint : 0.50 $ dépensés + 0.01 $ estimés > 0.50 $ — règles seules jusqu'au mois prochain"), "en attente — plafond du mois atteint, reprise le mois prochain");
    assert.equal(wait("plafond global atteint : 50.00 $ dépensés ou engagés ce mois-ci + 0.01 $ estimés > 50.00 $ (KAIRO_SPEND_CAP_USD)"), "en attente (reprise prévue)");
    assert.equal(wait("exit 1 : Traceback (most recent call last): File \"/app/account_score.py\""), "en attente (reprise prévue)");
    assert.equal(jobState(job({ backend: "sdk", status: "failed", lastError: "exit 1 après 6 tentatives : Traceback…" })).label, "en échec");
  });
  it("formatTokens", () => {
    assert.equal(norm(formatTokens(3200)), "3 200 tokens");
    assert.equal(formatTokens(812_000), "812 k tokens");
    assert.equal(formatTokens(1_250_000), "1,3 M tokens");
  });
  it("featuredJob : le rescore ouvert avant le plus récent", () => {
    const recent = job({ id: "a", kind: "deadlines", status: "done" });
    const open = job({ id: "b", status: "waiting" });
    assert.equal(featuredJob([recent, open])?.id, "b");
    assert.equal(featuredJob([recent])?.id, "a");
    assert.equal(featuredJob([]), null);
  });
});

describe("recalcul du classement (job rerank, sans IA)", () => {
  const rerank = (over: Record<string, unknown> = {}) =>
    job({ id: "r1", kind: "rerank", backend: "none", estimated: null, ...over });

  it("n'est pas une notation par l'IA : absent de cette liste, ni backend ni tokens", () => {
    const rescore = job({ id: "a", status: "done" });
    assert.deepEqual(aiJobs([rerank(), rescore]).map((j) => j.id), ["a"]);
    assert.equal(jobMeta(rerank({ status: "done" })), "");
    assert.equal(jobHeadline(rerank()), "Classement");
  });

  it("rankStatus : ce que Réglages dit du dernier recalcul demandé", () => {
    assert.equal(rankStatus([]), null);
    assert.equal(rankStatus([job({ id: "a" })]), null); // une notation n'est pas un recalcul
    const asked = "2026-09-27T08:30:00Z";
    assert.deepEqual(rankStatus([rerank()]), { label: "Recalcul du classement en attente", tone: "muted", settled: false, at: asked });
    assert.deepEqual(rankStatus([rerank({ status: "waiting" })]), { label: "Recalcul du classement en attente", tone: "muted", settled: false, at: asked });
    assert.deepEqual(rankStatus([rerank({ status: "running", startedAt: "2026-09-27T08:30:04Z" })]), {
      label: "Recalcul du classement en cours",
      tone: "active",
      settled: false,
      at: "2026-09-27T08:30:04Z",
    });
    assert.deepEqual(rankStatus([rerank({ status: "done", startedAt: "2026-09-27T08:30:04Z", finishedAt: "2026-09-27T08:30:09Z" })]), {
      label: "Classement à jour",
      tone: "ok",
      settled: true,
      at: "2026-09-27T08:30:09Z",
    });
  });

  it("un recalcul en échec ne montre jamais la sortie du worker, et dit ce qui va se passer", () => {
    const failed = rerank({ status: "failed", lastError: "exit 1 après 6 tentatives : Traceback…" });
    assert.deepEqual(rankStatus([failed]), {
      label: "Le recalcul n'a pas abouti. Le prochain scan mettra le classement à jour.",
      tone: "error",
      settled: true,
      at: "2026-09-27T08:30:00Z",
    });
  });

  it("le plus récent des recalculs fait foi (la file est rendue du plus récent au plus ancien)", () => {
    const older = rerank({ id: "old", status: "failed" });
    assert.equal(rankStatus([rerank({ id: "new", status: "running" }), older])?.tone, "active");
  });
});
