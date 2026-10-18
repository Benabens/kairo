// Filtre « Score » de la barre de l'Inbox : un seuil, tout, ou une corbeille (13/10).
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const { countOfScoreFilter, DEFAULT_SCORE_FILTER, isScoreFilter, SCORE_FILTER_OPTIONS, tiersOfScoreFilter } = await import("../inbox");
const { RELEVANT_TIER_IDS } = await import("../inbox-view");

describe("filtre Score de la barre", () => {
  it("un seuil cumule les paliers au-dessus de lui", () => {
    assert.deepEqual(tiersOfScoreFilter("90"), ["top"]);
    assert.deepEqual(tiersOfScoreFilter("80"), ["top", "great"]);
    assert.deepEqual(tiersOfScoreFilter("70"), ["top", "great", "good"]);
    assert.deepEqual(tiersOfScoreFilter("60"), ["top", "great", "good", "fair"]);
  });
  it("« toutes » = tous les pertinents, jamais une corbeille", () => {
    assert.deepEqual(tiersOfScoreFilter("all"), RELEVANT_TIER_IDS);
  });
  it("une corbeille est lue seule", () => {
    assert.deepEqual(tiersOfScoreFilter("dropped"), ["dropped"]);
    assert.deepEqual(tiersOfScoreFilter("unscored"), ["unscored"]);
  });
  it("le défaut est 70+, et chaque option est reconnue", () => {
    assert.equal(DEFAULT_SCORE_FILTER, "70");
    for (const o of SCORE_FILTER_OPTIONS) assert.ok(isScoreFilter(o.id));
    assert.equal(isScoreFilter("50"), false);
  });
  it("le compteur d'un filtre est la somme de ses paliers", () => {
    const counts = { top: 7, great: 90, good: 448, fair: 487, weak: 9435, dropped: 1284, unscored: 1537 };
    assert.equal(countOfScoreFilter("80", counts), 97);
    assert.equal(countOfScoreFilter("70", counts), 545);
    assert.equal(countOfScoreFilter("all", counts), 10467);
    assert.equal(countOfScoreFilter("dropped", counts), 1284);
  });
});

// Audit du 18/10 (D6) : choisir « Non notées » montrait un groupe REPLIÉ — « 1 097 affichés », 0 ligne.
const { unfoldForScoreFilter } = await import("../inbox");
describe("choisir un filtre de score déplie ce qu'il montre", () => {
  it("une corbeille choisie s'ouvre, les autres replis restent", () => {
    const before = ["tier:weak", "tier:dropped", "tier:unscored", "due:past", "age:older"];
    assert.deepEqual(unfoldForScoreFilter(before, "unscored"), ["tier:weak", "tier:dropped", "due:past", "age:older"]);
  });
  it("un seuil ouvre chacun de ses paliers repliés", () => {
    const before = ["tier:top", "tier:great", "tier:good", "tier:fair", "tier:weak"];
    assert.deepEqual(unfoldForScoreFilter(before, "70"), ["tier:fair", "tier:weak"]);
  });
  it("rien de replié dans le filtre : la liste ne change pas", () => {
    const before = ["tier:weak", "age:older"];
    assert.equal(unfoldForScoreFilter(before, "80"), before);
  });
});

// Audit du 18/10 (D7) : un compte neuf voyait « Rien avec ces filtres » — le 70+ par défaut comptait comme un filtre.
const { inboxEmptyState } = await import("../inbox");
describe("état vide de l'Inbox", () => {
  const unread = { title: "Notation en cours.", body: "1 097 offres à lire avec ton profil.", running: true };
  const base = { loading: false, hiddenLoading: false, failed: false, filtersActive: true, wantsHidden: false, unread: null };
  it("compte encore jamais noté : la première lecture, pas « rien avec ces filtres »", () => {
    assert.deepEqual(inboxEmptyState({ ...base, unread }), { title: "Notation en cours.", body: "1 097 offres à lire avec ton profil.", retry: false });
  });
  it("corbeille choisie et vide : ce sont bien les filtres", () => {
    assert.equal(inboxEmptyState({ ...base, unread, wantsHidden: true }).title, "Rien avec ces filtres.");
  });
  it("notes présentes et filtre trop serré : élargir", () => {
    assert.deepEqual(inboxEmptyState(base), { title: "Rien avec ces filtres.", body: "Élargis les filtres pour revoir les signaux mis de côté.", retry: false });
  });
  it("chargement, puis échec", () => {
    assert.equal(inboxEmptyState({ ...base, loading: true }).title, "Chargement…");
    assert.deepEqual(inboxEmptyState({ ...base, failed: true }), { title: "Signaux non chargés.", body: "La base ne répond pas pour l'instant.", retry: true });
  });
  it("aucun filtre, rien à trier : Inbox zéro", () => {
    assert.equal(inboxEmptyState({ ...base, filtersActive: false }).title, "Inbox zéro — l'horizon est dégagé.");
  });
});
