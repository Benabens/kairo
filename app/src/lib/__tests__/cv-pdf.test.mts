import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readPdf } from "../../components/cv/read-pdf.ts";
import { splitCv } from "../cv/split.ts";

// Un CV FICTIF mis en page comme un vrai (dates à droite, puce sur deux lignes), imprimé en PDF
// par Chrome : ce que pdf.js en tire, puis le découpage par règles.
const PDF = readFileSync(new URL("./fixtures/cv-fictif.pdf", import.meta.url));

test("un vrai PDF : les lignes visuelles, les dates à droite séparées par « · », puis le découpage", async () => {
  const visual = await readPdf(PDF.buffer.slice(PDF.byteOffset, PDF.byteOffset + PDF.byteLength) as ArrayBuffer);
  assert.ok(visual.some((l) => l.text === "Université du Léman — BSc Informatique · Genève · 2024 – 2027"), visual.map((l) => l.text).join("\n"));
  const lines = splitCv(visual);
  const shape = lines.map((l) => [l.kind, l.text]);
  assert.deepEqual(shape.slice(0, 2).map(([k]) => k), ["header", "header"]);
  assert.deepEqual(
    shape.filter(([k]) => k !== "header"),
    [
      ["education", "Université du Léman — BSc Informatique · Genève · 2024 – 2027"],
      ["bullet", "Cours suivis : algorithmique, probabilités, apprentissage automatique"],
      ["experience", "Atelier Rhône — Analyste de données (stage) · Lyon · Juin – Août 2025"],
      ["bullet", "Automatisé le rapport hebdomadaire des ventes avec pandas, de 4 h à 20 minutes par semaine, pour les responsables de toutes les régions du réseau de distribution"],
      ["bullet", "Présenté les résultats à 12 responsables régionaux"],
      ["project", "Carnet — simulateur de carnet d'ordres · carnet-sim.dev"],
      ["bullet", "Moteur d'appariement en C++, 1 000 000 d'ordres par seconde mesurés"],
      ["skills", "Langages : Python, C++, SQL"],
      ["skills", "Outils : Git, Docker, Linux"],
    ],
  );
});
