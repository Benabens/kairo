import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addedNumbers } from "../cv/numbers.ts";

// Même témoin que scraper/tests/test_cv_sheet.py : la règle du worker et celle de l'écran ne divergent pas.
const WITNESS = new URL("../../../../scraper/tests/fixtures/cvprep/numbers.json", import.meta.url);
const { cases } = JSON.parse(readFileSync(WITNESS, "utf8")) as { cases: { text: string; known: string[]; added: string[] }[] };

test("un nombre n'est accepté que s'il est dans une source (témoin partagé avec le worker)", () => {
  for (const c of cases) assert.deepEqual(addedNumbers(c.text, ...c.known), c.added, c.text);
});

const QUOTES = new URL("../../../../scraper/tests/fixtures/cvprep/quotes.json", import.meta.url);
const quoteCases = (JSON.parse(readFileSync(QUOTES, "utf8")) as { cases: { source: string; quote: string; found: boolean }[] }).cases;

test("une citation est dans sa source, à la casse, aux accents et aux apostrophes près (témoin partagé)", async () => {
  const { quoteIn } = await import("../cv/sheet.ts");
  for (const c of quoteCases) assert.equal(quoteIn(c.source, c.quote), c.found, `${c.quote} ⊂ ${c.source}`);
});
