import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { KairoError } from "../../core/errors.js";
import { InputRequiredSignal } from "../../core/interaction.js";
import { CAP } from "../../testing/capacites-db.js";
import { TEST_USER } from "../../testing/context.js";
import { IV, saisieCtx, saisieDb } from "../../testing/saisie-db.js";
import { NO, YES } from "../../testing/write-db.js";
import annuler from "./annuler.js";
import entretien from "./entretien.js";
import importer from "./importer-transcription.js";

type Args = Parameters<typeof importer.run>[1];
const T = (start: number, end: number, speaker: "Moi" | "Eux", text: string) => ({ start, end, speaker, text });
const EXPORT = {
  copilote_record: {
    id: "ABC-123",
    started: 817812000,
    duration: 60,
    transcript: [
      T(1, 5, "Eux", "So, uh, how do you size a cache?"),
      T(6, 11, "Moi", "Um, I start from the working set."),
      T(20, 24, "Eux", "You would join the platform team."),
      T(30, 32, "Eux", "Do you have any questions for us?"),
      T(33, 39, "Moi", "Write to me at jane@example.com about the team."),
    ],
    notes: { keyPoints: [{ text: "The intern joins the platform team.", evidence: "join the platform team" }] },
    answers: [{ markdown: "SOUFFLE-PENDANT-L-APPEL" }],
  },
};
const CUT: Pick<Args, "questions" | "moments"> = {
  questions: [
    { titre: "How do you size a cache?", sujet: "Cache", passages: [{ de: 1, a: 2 }] },
    { titre: "Do you have any questions for us?", passages: [{ de: 4, a: 5 }] },
  ],
  moments: [{ genre: "pitch", titre: "Le poste", de: 3, a: 3 }],
};

/** La base de saisie, avec les tables de la 249 et sa RPC. */
function db(opts: Parameters<typeof saisieDb>[0] = {}) {
  const asked: string[][] = [];
  const w = saisieDb({
    ...opts,
    rpc: {
      interview_reference_request: (a) => {
        asked.push(a.p_exercises as string[]);
        return (a.p_exercises as string[]).length;
      },
    },
  });
  w.db.interview_transcript = [];
  w.db.interview_moment = [];
  return { ...w, asked };
}
type Base = ReturnType<typeof db>;
const run = (w: Base, args: Partial<Args>, answers: Record<string, unknown> = {}) =>
  importer.run(saisieCtx(w, answers), { entretien_id: IV.past, export: structuredClone(EXPORT), ...args } as Args);
const exercises = (w: Base) =>
  w.db.interview_exercise.filter((e) => e.interview_id === IV.past).sort((a, b) => Number(a.position) - Number(b.position));
const refuse = (code: string) => (e: unknown) => e instanceof KairoError && e.code === code;

describe("outil importer_transcription", () => {
  it("sans découpage : rend ce qui a été dit, numéroté, et n'écrit rien", async () => {
    const w = db();
    const out = await run(w, {});
    assert.equal(out.statut, "a_decouper");
    const text = importer.render(out);
    assert.match(text, /^1 · 0:01 · Eux · So, how do you size a cache\?$/m);
    assert.match(text, /^2 · 0:06 · Moi · I start from the working set\.$/m);
    assert.ok(!text.includes("jane@example.com"));
    assert.equal(w.db.interview_transcript.length, 0);
    assert.equal(exercises(w).length, 0);
  });

  it("avec le découpage : un exercice par question, ma réponse, la transcription et ses moments, après confirmation", async () => {
    const w = db();
    await assert.rejects(run(w, CUT), (e) => e instanceof InputRequiredSignal);
    assert.equal(exercises(w).length + w.db.interview_transcript.length, 0);

    const out = await run(w, CUT, { confirmer: YES });
    assert.equal(out.statut, "importee");
    const [q1, q2] = exercises(w);
    assert.deepEqual(
      [q1?.title, q1?.format, q1?.statement],
      ["How do you size a cache?", "Question orale · Cache", "« So, how do you size a cache? »"],
    );
    const mine = w.db.interview_answer.filter((a) => a.exercise_id === q1?.id);
    assert.deepEqual(
      mine.map((a) => [a.language, a.code]),
      [["text", "I start from the working set."]],
    );
    const [t] = w.db.interview_transcript;
    assert.equal(t?.interview_id, IV.past);
    assert.equal((t?.lines as unknown[]).length, 5);
    assert.deepEqual(
      w.db.interview_moment.map((m) => [m.kind, m.from_line, m.to_line, m.exercise_id]),
      [
        ["question", 0, 1, q1?.id],
        ["pitch", 2, 2, null],
        ["question", 3, 4, q2?.id],
      ],
    );
    // L'export d'origine est gardé entier ; les réponses de référence sont demandées pour ces exercices.
    assert.deepEqual(t?.raw, EXPORT);
    assert.deepEqual(w.asked, [[q1?.id, q2?.id]]);
    assert.ok(!importer.render(out).includes("SOUFFLE"));
  });

  it("un mot rétabli se voit dans l'aperçu ; l'export d'origine garde ce qui a été entendu", async () => {
    const w = db();
    const cut = { ...CUT, corriger: [{ numero: 2, entendu: "working set", dit: "hot set" }] };
    await assert.rejects(run(w, cut), (e) => e instanceof InputRequiredSignal && /1 passage mal reconnu rétabli/.test(JSON.stringify(e)));
    await run(w, cut, { confirmer: YES });
    const mine = w.db.interview_answer.find((a) => a.exercise_id === exercises(w)[0]?.id);
    assert.equal(mine?.code, "I start from the hot set.");
    assert.deepEqual(w.db.interview_transcript[0]?.raw, EXPORT);
  });

  it("rejoué : rien en double, rien demandé", async () => {
    const w = db();
    await run(w, CUT, { confirmer: YES });
    const again = await run(w, CUT);
    assert.equal(again.statut, "deja_la");
    assert.equal(exercises(w).length, 2);
    assert.equal(w.db.interview_transcript.length, 1);
  });

  it("une question déjà notée dans la fiche reçoit sa réponse et son moment, sans être ajoutée deux fois", async () => {
    const w = db();
    w.db.interview_exercise.push({
      id: CAP.exerciseA.replace(/.$/, "9"),
      interview_id: IV.past,
      position: 0,
      title: "how do you size a cache?",
    });
    const out = await run(w, CUT, { confirmer: YES });
    assert.equal(exercises(w).length, 2);
    assert.equal(w.db.interview_moment[0]?.exercise_id, exercises(w)[0]?.id);
    assert.deepEqual(
      out.exercices.map((e) => e.nouveau),
      [false, true],
    );
  });

  it("annuler retire tout ce que l'import a posé", async () => {
    const w = db();
    const out = await run(w, CUT, { confirmer: YES });
    assert.ok(out.annulation);
    await annuler.run(saisieCtx(w, { confirmer: YES }), { jeton: out.annulation.jeton });
    assert.equal(exercises(w).length, 0);
    assert.equal(w.db.interview_transcript.length, 0);
  });

  it("refus, paywall, entretien inconnu, export illisible : rien d'écrit", async () => {
    const w = db();
    assert.equal((await run(w, CUT, { confirmer: NO })).statut, "refusee");
    await assert.rejects(run(w, { ...CUT, entretien_id: "c7200000-0000-4000-8000-0000000000ff" }), refuse("introuvable"));
    await assert.rejects(run(w, { ...CUT, export: { hello: 1 } }), refuse("entree_invalide"));
    await assert.rejects(run(w, { export: undefined }), refuse("entree_invalide"));
    await assert.rejects(run(db({ access: false }), CUT, { confirmer: YES }));
    assert.equal(exercises(w).length + w.db.interview_transcript.length, 0);
  });

  it("lit le fichier local ; le MCP en ligne n'ouvre jamais un fichier", async () => {
    const path = join(mkdtempSync(join(tmpdir(), "kairo-tr-")), "export.json");
    writeFileSync(path, JSON.stringify(EXPORT));
    const w = db();
    assert.equal((await run(w, { export: undefined, fichier: path })).statut, "a_decouper");
    await assert.rejects(run(w, { export: undefined, fichier: "/etc/passwd" }), refuse("entree_invalide"));
    const http = Object.assign(saisieCtx(w), { user: { userId: TEST_USER, via: "http-bearer", scopes: [] } });
    await assert.rejects(importer.run(http as never, { entretien_id: IV.past, fichier: path } as Args), refuse("entree_invalide"));
  });
});

describe("outil entretien : la transcription", () => {
  const fiche = async (transcription?: "nettoyee" | "brute") => {
    const w = db();
    await run(w, CUT, { confirmer: YES });
    const out = await entretien.run(saisieCtx(w), { id: IV.past, ...(transcription && { transcription }) });
    return entretien.render(out);
  };

  it("par défaut, dit qu'elle existe sans la dérouler", async () => {
    const text = await fiche();
    assert.match(text, /Transcription.*nettoyee.*brute/s);
    assert.ok(!text.includes("working set"));
  });

  it("nettoyée : par moments, « Moi » / « Eux », sans coordonnées", async () => {
    const text = await fiche("nettoyee");
    assert.match(text, /### Le poste[^\n]*\n\n0:20 · Eux · You would join the platform team\./);
    assert.match(text, /0:06 · Moi · I start from the working set\./);
    assert.ok(!text.includes("jane@example.com"));
  });

  it("brute : chaque parole telle que reconnue, notes comprises, sans coordonnées", async () => {
    const text = await fiche("brute");
    assert.match(text, /0:06 · Moi · Um, I start from the working set\./);
    assert.match(text, /The intern joins the platform team\./);
    assert.ok(!text.includes("jane@example.com"));
  });
});
