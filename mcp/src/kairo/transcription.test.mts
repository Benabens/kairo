import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { KairoError } from "../core/errors.js";
import { cleanFragments, cleanText, planTranscription, readCopiloteExport } from "./transcription.js";

/** Un export Copilote INVENTÉ, avec les défauts d'une vraie reconnaissance vocale. */
const T = (start: number, end: number, speaker: "Moi" | "Eux", text: string) => ({ start, end, speaker, text });
const EXPORT = {
  schema_version: 1,
  assessment: { id: "copilote-abc", company: "Acme", title: "Platform role" },
  copilote_record: {
    id: "ABC-123",
    // 2026-12-01T10:00:00Z, en secondes depuis le 01/01/2001 (horloge d'Apple).
    started: 817812000,
    duration: 95.4,
    title: "Platform role",
    transcript: [
      T(0.2, 1.4, "Eux", "Like, uh."), // 1
      T(1.4, 6, "Eux", ", you, can you, uh, explain how do you size a cache?"), // 2
      T(6.5, 11, "Moi", "Um, I, I start from the working set."), // 3
      T(9, 9.6, "Eux", "Mm-hmm."), // 4
      T(11.2, 18, "Moi", ", and then I look at the eviction policy,"), // 5
      T(11.3, 18.4, "Moi", "and then look the evicton policy"), // 6 : la même phrase, reconnue deux fois
      T(20, 22, "Eux", "Is that on one machine?"), // 7
      T(22.5, 23, "Moi", "Yeah."), // 8
      T(30, 36, "Eux", "You would join the platform team."), // 9
      T(36.5, 41, "Eux", "We run the build cluster for everyone."), // 10
      T(70, 72, "Eux", "Do you have any questions for us?"), // 11
      T(73, 79, "Moi", "What does a day look like in the team?"), // 12
      T(90, 92, "Eux", "Okay, thank you very much."), // 13
    ],
    notes: {
      keyPoints: [
        { text: "The intern would join the platform team.", evidence: "You would join the platform team." },
        { text: "The salary is high.", evidence: "We pay very well." },
      ],
      actions: [{ owner: "Them", text: "Send the notes.", evidence: "thank you very much." }],
      nextSteps: [{ text: "They will send notes.", evidence: "thank you very much." }],
      openQuestions: [{ text: "What does a day look like?", evidence: "a day look like in the team" }],
    },
    answers: [{ label: "Automatic answer", markdown: "Soufflé pendant l'appel" }],
  },
};
const read = () => readCopiloteExport(structuredClone(EXPORT));
const refuse = (why: RegExp) => (e: unknown) => e instanceof KairoError && e.code === "entree_invalide" && why.test(e.message);

describe("lire un export Copilote", () => {
  it("rend le début réel, la durée et les fragments numérotés", () => {
    const x = read();
    assert.equal(x.ref, "ABC-123");
    assert.equal(x.startedAt, "2026-12-01T10:00:00.000Z");
    assert.equal(x.durationSeconds, 95);
    assert.equal(x.fragments.length, 13);
    assert.deepEqual(x.fragments[1], {
      n: 2,
      start: 1.4,
      end: 6,
      who: "them",
      text: ", you, can you, uh, explain how do you size a cache?",
    });
  });

  it("refuse ce qui n'est pas un export d'écoute, avec la raison", () => {
    assert.throws(() => readCopiloteExport({ hello: 1 }), refuse(/export/i));
    assert.throws(() => readCopiloteExport({ copilote_record: { id: "x", started: 1, transcript: [] } }), refuse(/aucune/i));
  });
});

describe("nettoyer ce qui a été dit", () => {
  for (const [brut, net] of [
    [", you, can you, uh, explain how do you size a cache?", "can you, explain how do you size a cache?"],
    ["Um, I, I start from the working set.", "I start from the working set."],
    [",.., yeah, I get it", "yeah, I get it"],
    ["So the the main goal is to use the full.", "So the main goal is to use the full."],
    ["we use the... If we say", "we use the… If we say"],
    [", and then I look at the eviction policy,", "and then I look at the eviction policy"],
    [", you..", ""],
    ["Euh, je commence par, euh, le cache.", "je commence par, le cache."],
  ] as const) {
    it(`« ${brut} » → « ${net} »`, () => assert.equal(cleanText(brut), net));
  }

  it("écarte les hésitations, les « mm-hmm » et la phrase reconnue deux fois, garde le « oui » qui répond", () => {
    assert.deepEqual(
      cleanFragments(read().fragments).map((f) => f.n),
      [2, 3, 5, 7, 8, 9, 10, 11, 12, 13],
    );
  });
});

const CUT = {
  questions: [
    { titre: "How do you size a cache?", sujet: "Cache", passages: [{ de: 1, a: 8 }], enonce: [2] },
    { titre: "Do you have any questions for us?", passages: [{ de: 11, a: 12 }] },
  ],
  moments: [
    { genre: "pitch" as const, titre: "Le poste", de: 9, a: 10 },
    { genre: "close" as const, titre: "Fin de l'appel", de: 13, a: 13 },
  ],
};

describe("découper l'entretien en exercices", () => {
  it("une question posée = un exercice : la question telle que posée, et ma réponse seulement", () => {
    const p = planTranscription(read(), CUT);
    assert.deepEqual(
      p.questions.map((q) => [q.title, q.format, q.statement, q.answer]),
      [
        [
          "How do you size a cache?",
          "Question orale · Cache",
          "« Can you, explain how do you size a cache? »",
          "I start from the working set. and then I look at the eviction policy\n\nYeah.",
        ],
        [
          "Do you have any questions for us?",
          "Question orale",
          "« Do you have any questions for us? »",
          "What does a day look like in the team?",
        ],
      ],
    );
  });

  it("les répliques se suivent par locuteur, chaque moment dit lesquelles sont les siennes", () => {
    const p = planTranscription(read(), CUT);
    assert.deepEqual(
      p.lines.map((l) => [l.at, l.who, l.text]),
      [
        [1, "them", "Can you, explain how do you size a cache?"],
        [6, "me", "I start from the working set. and then I look at the eviction policy"],
        [20, "them", "Is that on one machine?"],
        [22, "me", "Yeah."],
        [30, "them", "You would join the platform team. We run the build cluster for everyone."],
        [70, "them", "Do you have any questions for us?"],
        [73, "me", "What does a day look like in the team?"],
        [90, "them", "Okay, thank you very much."],
      ],
    );
    assert.deepEqual(
      p.moments.map((m) => [m.kind, m.title, m.from, m.to, m.question]),
      [
        ["question", "How do you size a cache?", 0, 3, 0],
        ["pitch", "Le poste", 4, 4, null],
        ["question", "Do you have any questions for us?", 5, 6, 1],
        ["close", "Fin de l'appel", 7, 7, null],
      ],
    );
  });

  it("une relance plus loin rejoint sa question sans ouvrir un autre exercice", () => {
    const p = planTranscription(read(), {
      questions: [
        {
          titre: "Questions",
          passages: [
            { de: 1, a: 3 },
            { de: 11, a: 12 },
          ],
          enonce: [2],
        },
      ],
      moments: [],
    });
    assert.equal(p.questions.length, 1);
    assert.match(p.questions[0]?.statement ?? "", /^« Can you.*»\n\nPuis : « Do you have any questions for us\? »$/s);
    assert.match(p.questions[0]?.answer ?? "", /working set\.\n\nWhat does a day/);
    assert.deepEqual(
      p.moments.map((m) => m.question),
      [0, 0],
    );
    // Ce que le découpage ne couvre pas reste dans la transcription, sans moment.
    assert.ok(p.lines.some((l) => l.text.startsWith("You would join")));
  });

  it("les fragments que le client écarte ne sont pas gardés, sans rien réécrire", () => {
    const p = planTranscription(read(), { ...CUT, ecarter: [10, 8] });
    assert.ok(!p.lines.some((l) => /build cluster|Yeah/.test(l.text)));
  });

  it("un mot déformé par la reconnaissance est rétabli partout : transcription, question et réponse", () => {
    const p = planTranscription(read(), {
      ...CUT,
      corriger: [
        { numero: 2, entendu: "can you, explain", dit: "can you explain" },
        { numero: 3, entendu: "working set.", dit: "working set," },
        { numero: 10, entendu: "build cluster", dit: "CI cluster" },
        { numero: 10, entendu: "for everyone", dit: "" },
      ],
    });
    assert.equal(p.questions[0]?.statement, "« Can you explain how do you size a cache? »");
    assert.match(p.questions[0]?.answer ?? "", /^I start from the working set, and then I look/);
    assert.ok(p.lines.some((l) => l.text === "You would join the platform team. We run the CI cluster."));
  });

  it("rétablir un mot n'est pas écrire : le mot doit avoir été entendu, et rien ne s'ajoute", () => {
    const fix = (numero: number, entendu: string, dit: string) => () =>
      planTranscription(read(), { ...CUT, corriger: [{ numero, entendu, dit }] });
    assert.throws(fix(3, "cold set", "working set"), refuse(/3.*cold set/));
    // Un bout de mot n'est pas un mot : « set » dans « asset » ne se corrige pas.
    assert.throws(fix(3, "or", "our"), refuse(/« or »/));
    assert.throws(fix(3, "working set", "working set, then the hit rate and the eviction policy"), refuse(/ajoute/));
    assert.throws(fix(1, "Like", "Hello"), refuse(/parole 1\b/));
    assert.throws(fix(40, "Like", "Hello"), refuse(/40/));
  });

  it("refuse un découpage impossible, avec la raison", () => {
    const q = (passages: { de: number; a: number }[], enonce?: number[]) => ({
      questions: [{ titre: "Q", passages, ...(enonce && { enonce }) }],
      moments: [],
    });
    assert.throws(() => planTranscription(read(), q([{ de: 1, a: 99 }])), refuse(/13/));
    assert.throws(() => planTranscription(read(), q([{ de: 8, a: 2 }])), refuse(/8/));
    assert.throws(
      () =>
        planTranscription(
          read(),
          q([
            { de: 1, a: 8 },
            { de: 5, a: 9 },
          ]),
        ),
      refuse(/chevauch/),
    );
    assert.throws(() => planTranscription(read(), q([{ de: 12, a: 12 }])), refuse(/intervieweur/));
    assert.throws(() => planTranscription(read(), q([{ de: 1, a: 8 }], [11])), refuse(/11/));
  });
});

describe("le compte rendu", () => {
  it("ne garde que ce que la transcription dit, et jamais les réponses soufflées pendant l'appel", () => {
    const p = planTranscription(read(), CUT);
    assert.deepEqual(p.summary, {
      points: [{ text: "The intern would join the platform team.", at: 30 }],
      next: [{ text: "Send the notes.", at: 90 }],
      open: [{ text: "What does a day look like?", at: 73 }],
    });
    assert.equal(p.summaryDropped, 1);
    assert.ok(!JSON.stringify([p.lines, p.questions, p.moments, p.summary]).includes("Soufflé"));
  });
});
