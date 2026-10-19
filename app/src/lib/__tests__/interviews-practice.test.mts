import { test } from "node:test";
import assert from "node:assert/strict";
import { canPractice, clock, defaultTimeLimitMinutes, formatClock, starterCode } from "../interviews/practice.ts";

test("le code de départ reprend la signature de l'exercice et les bibliothèques de l'entretien", () => {
  assert.equal(
    starterCode({ starterCode: null, signature: "merge_books(bids: pd.DataFrame, asks: pd.DataFrame) -> pd.DataFrame" }, "Python (pandas, numpy)"),
    "import numpy as np\nimport pandas as pd\n\n\ndef merge_books(bids: pd.DataFrame, asks: pd.DataFrame) -> pd.DataFrame:\n    # Ton code ici\n    raise NotImplementedError\n",
  );
  assert.equal(
    starterCode({ starterCode: null, signature: "spread(x)" }, "Python"),
    "def spread(x):\n    # Ton code ici\n    raise NotImplementedError\n",
  );
  // Un code fourni par l'énoncé passe avant la signature ; sans rien, une page presque blanche.
  assert.equal(starterCode({ starterCode: "x = 1\n", signature: "spread(x)" }, "Python"), "x = 1\n");
  assert.equal(starterCode({ starterCode: null, signature: null }, null), "# Ton code ici\n");
  // Une signature qui n'en est pas une ne devient pas du code faux.
  assert.equal(starterCode({ starterCode: null, signature: "voir la capture" }, "Python"), "# Ton code ici\n# voir la capture\n");
});

test("le mode S'entraîner lance du Python, et seulement du Python", () => {
  assert.equal(canPractice("Python (pandas, numpy)"), true);
  assert.equal(canPractice(null), true);
  assert.equal(canPractice("C++"), false);
  assert.equal(canPractice("SQL"), false);
});

test("le minuteur décompte, prévient dans les cinq dernières minutes, puis dit le dépassement", () => {
  const start = Date.parse("2026-03-02T09:00:00Z");
  const at = (minutes: number) => clock(start, 30 * 60, start + minutes * 60_000);
  assert.deepEqual(at(10), { elapsedSeconds: 600, remainingSeconds: 1200, phase: "running" });
  assert.deepEqual(at(26), { elapsedSeconds: 1560, remainingSeconds: 240, phase: "last_minutes" });
  assert.deepEqual(at(31), { elapsedSeconds: 1860, remainingSeconds: -60, phase: "over" });
  // Sans limite : le temps passé seulement.
  assert.deepEqual(clock(start, null, start + 90_000), { elapsedSeconds: 90, remainingSeconds: null, phase: "running" });
  assert.equal(formatClock(1200), "20:00");
  assert.equal(formatClock(-60), "-01:00");
  assert.equal(formatClock(3725), "1:02:05");
});

test("le temps d'un exercice : le sien, sinon la durée du test partagée entre ses exercices, sinon 30 minutes", () => {
  assert.equal(defaultTimeLimitMinutes({ timeLimitMinutes: 20 }, { durationMinutes: 90 }, 6), 20);
  assert.equal(defaultTimeLimitMinutes({ timeLimitMinutes: null }, { durationMinutes: 90 }, 6), 15);
  assert.equal(defaultTimeLimitMinutes({ timeLimitMinutes: null }, { durationMinutes: 100 }, 3), 33);
  assert.equal(defaultTimeLimitMinutes({ timeLimitMinutes: null }, { durationMinutes: null }, 6), 30);
});
