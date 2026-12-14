/** La Transcription d'un entretien dans la fiche (249) : ce que l'écran lit, pur. Dialogue inventé. */
import assert from "node:assert/strict";
import test from "node:test";

import { referenceNotice, searchTranscript, sections, textParts, toReference, toTranscript } from "../interviews/transcript.ts";

const row = {
  id: "t1",
  interview_id: "i1",
  started_at: "2026-12-09T13:00:00Z",
  duration_seconds: 1200,
  lines: [
    { at: 0, who: "them", text: "Hello, can you hear me?" },
    { at: 5, who: "me", text: "Yes." },
    { at: 60, who: "them", text: "How do you size a cache?" },
    { at: 66, who: "me", text: "I start from the working set." },
    { at: 70, who: "me", text: "Then I check the hit rate." },
    { at: 90, who: "them", text: "And the eviction policy?" },
    { at: 300, who: "unknown", text: "Merci, à bientôt." },
  ],
  summary: { points: [{ text: "Le poste est à Zurich.", at: 120 }], next: [], open: [{ text: "Début du stage", at: null }] },
  interview_moment: [
    { id: "m2", kind: "close", title: "Fin", from_line: 6, to_line: 6, exercise_id: null },
    { id: "m1", kind: "question", title: "Cache", from_line: 2, to_line: 5, exercise_id: "e1" },
  ],
};

test("une transcription se lit en moments, dans l'ordre, sans perdre une réplique", () => {
  const t = toTranscript(row);
  const out = sections(t);
  assert.deepEqual(
    out.map((s) => [s.moment?.title ?? null, s.at, s.turns.flatMap((x) => x.lines.map((l) => l.index))]),
    [
      [null, 0, [0, 1]],
      ["Cache", 60, [2, 3, 4, 5]],
      ["Fin", 300, [6]],
    ],
  );
});

test("les répliques qui se suivent d'une même voix forment un tour de parole", () => {
  const cache = sections(toTranscript(row))[1];
  assert.deepEqual(
    cache.turns.map((x) => [x.who, x.at, x.lines.map((l) => l.text)]),
    [
      ["them", 60, ["How do you size a cache?"]],
      ["me", 66, ["I start from the working set.", "Then I check the hit rate."]],
      ["them", 90, ["And the eviction policy?"]],
    ],
  );
});

test("sans moment, toute la transcription tient dans une section sans titre", () => {
  const out = sections(toTranscript({ ...row, interview_moment: [] }));
  assert.equal(out.length, 1);
  assert.equal(out[0].moment, null);
});

test("une ligne de base abîmée ne casse pas l'écran : on garde ce qui se lit", () => {
  const t = toTranscript({ ...row, lines: [{ at: "x", who: "boss", text: "Salut" }, { at: 3 }, null, { at: 4, who: "me", text: "  " }], summary: null, interview_moment: null });
  assert.deepEqual(t.lines, [{ at: 0, who: "unknown", text: "Salut" }]);
  assert.deepEqual(t.summary, { points: [], next: [], open: [] });
});

test("la recherche ignore la casse, les accents et la forme de l'apostrophe, et rend la place exacte", () => {
  const lines = [
    { at: 0, who: "me" as const, text: "L’été, j'ai mesuré le DÉBIT." },
    { at: 1, who: "them" as const, text: "Débit ou debit ?" },
  ];
  assert.deepEqual(searchTranscript(lines, "debit"), [
    { line: 0, start: 22, end: 27 },
    { line: 1, start: 0, end: 5 },
    { line: 1, start: 9, end: 14 },
  ]);
  assert.deepEqual(searchTranscript(lines, "l'ete"), [{ line: 0, start: 0, end: 5 }]);
});

test("une recherche de moins de deux lettres ne cherche rien", () => {
  const lines = [{ at: 0, who: "me" as const, text: "a b a" }];
  assert.deepEqual(searchTranscript(lines, " a "), []);
  assert.deepEqual(searchTranscript(lines, ""), []);
});

test("un texte se découpe autour de ses résultats, sans rien perdre", () => {
  const hits = [{ line: 1, start: 0, end: 5 }, { line: 1, start: 9, end: 14 }];
  assert.deepEqual(textParts("Débit ou debit ?", hits), [
    { text: "Débit", hit: 0 },
    { text: " ou ", hit: null },
    { text: "debit", hit: 1 },
    { text: " ?", hit: null },
  ]);
  assert.deepEqual(textParts("Rien", []), [{ text: "Rien", hit: null }]);
});

test("une réponse de référence garde son texte pendant qu'elle se refait", () => {
  const r = toReference({ exercise_id: "e1", status: "queued", body: "Avant", error: null, retry_at: null, requested_at: "2026-12-14T10:00:00Z" });
  assert.deepEqual([r.status, r.body], ["queued", "Avant"]);
  assert.equal(referenceNotice(r), null);
});

test("un échec se dit avec ce qu'on peut faire, jamais avec un code", () => {
  const failed = (error: string | null, retryAt: string | null = null) =>
    referenceNotice({ exerciseId: "e1", status: "failed", body: null, error, retryAt, requestedAt: "" });
  assert.deepEqual(failed("error"), { text: "La réponse n'a pas pu être écrite.", retry: true });
  assert.deepEqual(failed("quota", "2027-01-01T00:00:00Z"), {
    text: "Tu as utilisé toutes tes réponses du mois. Elles reviennent le 1er janvier.",
    retry: false,
  });
  assert.equal(failed("paywall")?.retry, false);
  assert.match(failed("cap")?.text ?? "", /plus tard/);
  assert.equal(failed(null)?.retry, true);
});

/* --- Lecture en base --- */

const { readSpoken } = await import("../interviews/db.ts");
type Answer = { data: unknown; error: { code: string; message: string } | null };

/** Une base qui rend une réponse par table, et garde ce qu'on lui a demandé. */
function base(answers: Record<string, Answer>) {
  const asked: string[] = [];
  const query = (table: string) => {
    const q = {
      select: (cols: string) => (asked.push(`${table}: ${cols}`), q),
      eq: () => q,
      order: () => q,
      limit: () => q,
      then: (ok: (a: Answer) => unknown) => Promise.resolve(answers[table]).then(ok),
    };
    return q;
  };
  return { asked, sb: { from: query } as unknown as Parameters<typeof readSpoken>[0] };
}
const missing: Answer = { data: null, error: { code: "PGRST205", message: "absente" } };

test("une base sans la migration rend une fiche sans transcription, pas une panne", async () => {
  const { sb } = base({ interview_transcript: missing, interview_reference: missing });
  assert.deepEqual(await readSpoken(sb, "i1"), { transcripts: [], references: [], canAsk: false, failed: false });
});

test("l'export d'origine n'est jamais demandé par l'écran", async () => {
  const { sb, asked } = base({ interview_transcript: { data: [row], error: null }, interview_reference: { data: [], error: null } });
  const spoken = await readSpoken(sb, "i1");
  assert.equal(spoken.transcripts[0].moments.length, 2);
  assert.equal(asked.some((a) => /\braw\b|\*/.test(a)), false);
});

test("une lecture qui échoue se dit, et le reste s'affiche", async () => {
  const down: Answer = { data: null, error: { code: "57014", message: "trop long" } };
  const { sb } = base({ interview_transcript: down, interview_reference: { data: [{ exercise_id: "e1", status: "ready", body: "Oui" }], error: null } });
  const spoken = await readSpoken(sb, "i1");
  assert.equal(spoken.failed, true);
  assert.equal(spoken.references[0].body, "Oui");
});

/* --- Mise en page d'une longue prise de parole, et plusieurs enregistrements --- */

const { joinTranscripts, paragraphs } = await import("../interviews/transcript.ts");

test("une longue prise de parole se coupe en paragraphes, à la fin d'une phrase", () => {
  const long = "Un mot après l'autre pour remplir la ligne jusqu'au bout sans s'arrêter".repeat(3);
  const lines = [`${long}`, `${long}.`, "Puis autre chose.", "Et encore."].map((text, index) => ({ index, text }));
  assert.deepEqual(paragraphs(lines).map((p) => p.map((l) => l.index)), [[0, 1], [2, 3]]);
  assert.deepEqual(paragraphs([{ index: 4, text: "Oui." }]).length, 1);
});

test("deux enregistrements d'un même entretien se lisent à la suite, chaque moment à sa place", () => {
  const one = toTranscript(row);
  const two = toTranscript({ ...row, id: "t2", interview_moment: [{ id: "m3", kind: "pitch", title: "Suite", from_line: 0, to_line: 6, exercise_id: null }] });
  const all = joinTranscripts([one, two]);
  assert.equal(all.lines.length, 14);
  assert.deepEqual(all.moments.map((m) => [m.title, m.from, m.to]), [["Cache", 2, 5], ["Fin", 6, 6], ["Suite", 7, 13]]);
});
