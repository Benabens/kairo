/**
 * Administration › Support (admin v3) : phrase-relevé de la page, suppressions arrêtées en tête, gestes de
 * support lus du journal, limite d'envoi du formulaire (vérifiée contre la règle écrite en base). Valeurs
 * écrites à la main.
 */
import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

const s = await import("../admin/support-page");

const NOW = new Date("2026-12-13T10:00:00Z"); // dimanche 13 décembre, 11:00 à Zurich
const RUNNING = { accountId: "u-a", email: "a@example.org", actor: "self" as const, startedAt: "2026-12-13T09:56:00Z" };
const STOPPED = { accountId: "u-b", email: "b@example.org", actor: "owner" as const, startedAt: "2026-12-11T10:00:00Z" };
const STOPPED_OLD = { accountId: "u-c", email: null, actor: "self" as const, startedAt: "2026-12-01T10:00:00Z" };
const BLOCKED = { userId: "u-d", email: "d@example.org", reason: "paiements contestés", blockedAt: "2026-12-08T10:00:00Z" };

describe("supportReading : la phrase-relevé de Support", () => {
  it("rien : la phrase le dit, et dit de quoi elle parle (les messages, eux, sont dans Gmail)", () => {
    assert.deepEqual(s.supportReading({ deletions: [], blocked: [] }, NOW), {
      tone: "ok",
      text: "Rien à traiter sur les comptes : aucune suppression en cours, aucun compte suspendu.",
    });
  });

  it("une suppression arrêtée passe en rouge et vient en premier", () => {
    assert.deepEqual(s.supportReading({ deletions: [RUNNING, STOPPED], blocked: [BLOCKED, { ...BLOCKED, userId: "u-e" }] }, NOW), {
      tone: "fail",
      text: "1 suppression arrêtée, 1 suppression en cours, 2 comptes suspendus.",
    });
  });

  it("pluriels", () => {
    assert.equal(s.supportReading({ deletions: [STOPPED, STOPPED_OLD], blocked: [] }, NOW).text, "2 suppressions arrêtées.");
  });

  it("un compte suspendu est un état, pas une alerte", () => {
    assert.deepEqual(s.supportReading({ deletions: [], blocked: [BLOCKED] }, NOW), { tone: "ok", text: "1 compte suspendu." });
    assert.deepEqual(s.supportReading({ deletions: [RUNNING], blocked: [] }, NOW), { tone: "ok", text: "1 suppression en cours." });
  });

  it("base qui ne sait pas encore les lire : la phrase le dit, sans inventer de zéro", () => {
    assert.deepEqual(s.supportReading(null, NOW), {
      tone: "ok",
      text: "Les suppressions et les comptes suspendus ne sont pas encore lisibles en base.",
    });
  });
});

describe("sortDeletions : les suppressions arrêtées d'abord, puis les plus récentes", () => {
  it("arrêtées en tête (la plus récente d'abord), en cours ensuite", () => {
    assert.deepEqual(
      s.sortDeletions([RUNNING, STOPPED_OLD, STOPPED], NOW).map((d) => d.accountId),
      ["u-b", "u-c", "u-a"],
    );
  });

  it("une seule règle pour « arrêtée » : le compte de la phrase et l'ordre de la liste se suivent", () => {
    assert.equal(s.stoppedCount([RUNNING, STOPPED_OLD, STOPPED], NOW), 2);
    assert.equal(s.stoppedCount([RUNNING], NOW), 0);
  });

  it("ne modifie pas la liste reçue", () => {
    const list = [RUNNING, STOPPED];
    s.sortDeletions(list, NOW);
    assert.deepEqual(list.map((d) => d.accountId), ["u-a", "u-b"]);
  });
});

const AUDIT = [
  { at: "2026-12-13T09:02:00Z", action: "unblock", target_user: "u-d", email: "d@example.org", detail: {} },
  { at: "2026-12-13T08:40:00Z", action: "switch_set", target_user: null, email: null, detail: { name: "scan", enabled: false } },
  { at: "2026-12-12T22:40:00Z", action: "view_as_start", target_user: "u-a", email: "a@example.org", detail: {} },
  { at: "2026-12-12T17:05:00Z", action: "job_replay", target_user: "u-a", email: "a@example.org", detail: { kind: "score" } },
  { at: "2026-12-11T17:05:00Z", action: "gift_months", target_user: "u-gone", email: null, detail: { months: 1, mode: "trial" } },
  { at: "2026-12-10T08:00:00Z", action: "account_delete", target_user: "u-b", email: "b@example.org", detail: { result: "failed", step: "files" } },
  { at: "2026-12-09T08:00:00Z", action: "block", target_user: "u-d", email: "d@example.org", detail: { with_reason: true } },
];

describe("supportGestures : les gestes faits pour quelqu'un, lus du journal", () => {
  it("mois offerts, suspensions, vues lecture seule, suppressions ; ni travaux ni interrupteurs", () => {
    assert.deepEqual(
      s.supportGestures(AUDIT, NOW).map((g) => g.text),
      [
        "Accès rendu",
        "Vue lecture seule ouverte",
        "1 mois offert (abonnement offert)",
        "Suppression du compte arrêtée, compte gardé",
        "Accès suspendu",
      ],
    );
  });

  it("quand, en mots (heure de Zurich), et la date entière pour l'infobulle", () => {
    const [first, second] = s.supportGestures(AUDIT, NOW);
    assert.equal(first!.when, "aujourd’hui à 10:02");
    assert.equal(second!.when, "hier à 23:40");
    assert.equal(first!.full, "dimanche 13 décembre 2026 à 10:02");
  });

  it("pour qui : la fiche du compte, ou « compte supprimé » sans lien", () => {
    const g = s.supportGestures(AUDIT, NOW);
    assert.deepEqual(g[0]!.target, { href: "/admin/comptes?compte=u-d", label: "d@example.org" });
    assert.deepEqual(g[2]!.target, { href: null, label: "compte supprimé" });
  });

  it("huit au plus : le reste se lit dans le journal", () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ ...AUDIT[0]!, at: `2026-12-13T09:${String(59 - i).padStart(2, "0")}:00Z` }));
    assert.equal(s.SUPPORT_GESTURES_SHOWN, 8);
    assert.equal(s.supportGestures(many, NOW).length, 8);
    assert.equal(s.supportGestures(many, NOW)[0]!.when, "aujourd’hui à 10:59");
  });

  it("aucun geste de support : liste vide", () => {
    assert.deepEqual(s.supportGestures([AUDIT[1]!, AUDIT[3]!], NOW), []);
  });

  it("liste vide : la phrase dit comment elle se remplit", () => {
    assert.equal(s.supportGesturesEmpty(2), "Aucun geste de support pour l’instant : offrir un mois, suspendre ou voir comme un compte s’inscrit ici.");
  });

  it("liste vide à la limite du journal : la phrase ne laisse pas croire qu'il n'y en a jamais eu", () => {
    assert.equal(s.supportGesturesEmpty(100), "Aucun geste de support parmi les 100 derniers gestes du journal ; les plus anciens ne se lisent plus ici.");
  });
});

describe("limite d'envoi du formulaire « Un souci, une idée ? »", () => {
  it("la phrase dit la règle en mots, sans redire le nom du formulaire (le titre du bloc le porte)", () => {
    assert.equal(s.supportRateSentence(), "Le formulaire accepte 5 messages par heure et par compte ; au-delà, il demande d’attendre.");
    assert.equal(
      s.supportRateSentence({ max: 1, windowSeconds: 600 }),
      "Le formulaire accepte 1 message par tranche de 10 min et par compte ; au-delà, il demande d’attendre.",
    );
  });

  it("la règle affichée est celle écrite en base (dernière migration qui pose la portée « support »)", () => {
    const dir = join(import.meta.dirname, "../../../../supabase/migrations");
    const rule = /\(\s*'support'\s*,\s*(\d+)\s*,\s*(\d+)\s*,/;
    const found = readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .sort()
      .map((f) => rule.exec(readFileSync(join(dir, f), "utf8")))
      .filter((m): m is RegExpExecArray => m !== null);
    assert.ok(found.length > 0, "aucune migration ne pose la règle « support »");
    const last = found[found.length - 1]!;
    assert.deepEqual(s.SUPPORT_RATE, { max: Number(last[1]), windowSeconds: Number(last[2]) });
  });
});
