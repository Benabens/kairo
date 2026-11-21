/**
 * Export du compte (223) — tests SANS réseau : le fichier assemblé dans le navigateur reprend
 * chaque section du manifeste en entier, page par page (curseur), dans l'ordre ; une section qui
 * revient avec un autre nombre de lignes que le manifeste est dite dans le fichier ; un manifeste d'avant la 223 sort tel quel.
 * Lancer : `npm test`.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const { assembleExport } = await import("../account-export");

type Row = { id: number };

const manifest = (sections: { section: string; rows: number; page_rows?: number }[]) => ({
  format: "kairo-export-2",
  exported_at: "2026-11-18T18:00:00Z",
  account: { email: "alice@example.org" },
  sections: sections.map((s) => ({ page_rows: 1000, ...s })),
  not_exported: [{ table: "public.llm_job", reason: "File technique." }],
  files: [],
});

/** Une base en mémoire : `rows[section]` lignes numérotées, servies comme la RPC (curseur = dernier id). */
function pagesOf(rows: Record<string, number>) {
  const calls: string[] = [];
  const fetchPage = async (section: string, after: string[] | null, limit: number) => {
    calls.push(`${section}@${after?.[0] ?? "-"}`);
    const start = after ? Number(after[0]) + 1 : 0;
    const n = rows[section] ?? 0;
    const page: Row[] = Array.from({ length: Math.max(0, Math.min(limit, n - start)) }, (_, i) => ({ id: start + i }));
    return { rows: page, next: page.length === limit ? [String(page[page.length - 1].id)] : null };
  };
  return { calls, fetchPage };
}

describe("assembleExport", () => {
  it("rend chaque section en entier, dans l'ordre, sans appel pour une section vide", async () => {
    const { calls, fetchPage } = pagesOf({ offer_notes: 2500, todo: 3, cv_answer: 0 });
    const out = await assembleExport(
      manifest([
        { section: "offer_notes", rows: 2500 },
        { section: "todo", rows: 3 },
        { section: "cv_answer", rows: 0 },
      ]),
      fetchPage,
    );
    assert.equal((out.data.offer_notes as Row[]).length, 2500);
    assert.deepEqual((out.data.offer_notes as Row[]).map((r) => r.id).slice(998, 1002), [998, 999, 1000, 1001]);
    assert.deepEqual(out.data.todo, [{ id: 0 }, { id: 1 }, { id: 2 }]);
    assert.deepEqual(out.data.cv_answer, []);
    assert.equal(calls.filter((c) => c.startsWith("cv_answer")).length, 0);
    assert.deepEqual(out.mismatches, []);
    assert.equal(out.format, "kairo-export-2");
    assert.deepEqual(out.not_exported, [{ table: "public.llm_job", reason: "File technique." }]);
  });

  it("suit la taille de page de chaque section (une image par page)", async () => {
    const { calls, fetchPage } = pagesOf({ skill_post_image_inbox: 3 });
    const out = await assembleExport(manifest([{ section: "skill_post_image_inbox", rows: 3, page_rows: 1 }]), fetchPage);
    assert.equal((out.data.skill_post_image_inbox as Row[]).length, 3);
    assert.deepEqual(calls, [
      "skill_post_image_inbox@-",
      "skill_post_image_inbox@0",
      "skill_post_image_inbox@1",
      "skill_post_image_inbox@2",
    ]);
  });

  it("dit dans le fichier une section revenue avec un autre compte que le manifeste (lignes changées entre-temps)", async () => {
    const { fetchPage } = pagesOf({ todo: 2 });
    const out = await assembleExport(manifest([{ section: "todo", rows: 3 }]), fetchPage);
    assert.deepEqual(out.mismatches, [{ section: "todo", expected: 3, got: 2 }]);
  });

  it("annonce l'avancée section par section", async () => {
    const { fetchPage } = pagesOf({ a: 1, b: 1 });
    const seen: string[] = [];
    await assembleExport(manifest([{ section: "a", rows: 1 }, { section: "b", rows: 1 }]), fetchPage, (done, total) =>
      seen.push(`${done}/${total}`),
    );
    assert.deepEqual(seen.at(-1), "2/2");
  });

  it("une page en erreur fait échouer l'export, jamais un fichier incomplet en silence", async () => {
    const fetchPage = async () => {
      throw new Error("Export non commencé");
    };
    await assert.rejects(assembleExport(manifest([{ section: "todo", rows: 1 }]), fetchPage), /Export non commencé/);
  });

  it("un manifeste d'avant la 223 (sans sections) sort tel quel", async () => {
    const legacy = { format: "kairo-export-1", todo: [{ text: "x" }] };
    const out = await assembleExport(legacy, async () => {
      throw new Error("aucune page attendue");
    });
    assert.deepEqual(out, legacy);
  });
});
