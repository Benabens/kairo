import { test } from "node:test";
import assert from "node:assert/strict";
import { parseMarkdown, parseInline, safeHref } from "../courses/markdown.ts";

test("un cours en Markdown : titres, paragraphes, listes (imbriquées), code, citation", () => {
  const md = [
    "## Le pipeline",
    "Ingestion puis **index**.",
    "suite du paragraphe",
    "",
    "- découper",
    "\t- en chunks",
    "- vectoriser",
    "",
    "1. requête",
    "2. génération",
    "",
    "```python",
    "score = 1 / (k + r)",
    "```",
    "> [!tip] Retenir",
    "> RRF fusionne des rangs.",
  ].join("\n");
  assert.deepEqual(parseMarkdown(md), [
    { type: "heading", level: 2, text: "Le pipeline" },
    { type: "paragraph", text: "Ingestion puis **index**.\nsuite du paragraphe" },
    { type: "list", ordered: false, items: [{ text: "découper", children: [{ type: "list", ordered: false, items: [{ text: "en chunks", children: [] }] }] }, { text: "vectoriser", children: [] }] },
    { type: "list", ordered: true, items: [{ text: "requête", children: [] }, { text: "génération", children: [] }] },
    { type: "code", lang: "python", text: "score = 1 / (k + r)" },
    { type: "quote", title: "Retenir", blocks: [{ type: "paragraph", text: "RRF fusionne des rangs." }] },
  ]);
});

test("en ligne : gras, italique, code, lien, wikilien d'Obsidian (montré comme texte), surlignage", () => {
  assert.deepEqual(parseInline("**BM25** et *cosinus*, `k = 60`, [doc](https://learn.microsoft.com) · [[RAG#^q-rag-06|RRF]] ==clé=="), [
    { type: "strong", text: "BM25" },
    { type: "text", text: " et " },
    { type: "em", text: "cosinus" },
    { type: "text", text: ", " },
    { type: "code", text: "k = 60" },
    { type: "text", text: ", " },
    { type: "link", text: "doc", href: "https://learn.microsoft.com" },
    { type: "text", text: " · " },
    { type: "text", text: "RRF" },
    { type: "text", text: " " },
    { type: "mark", text: "clé" },
  ]);
});

test("un lien n'ouvre que https, http ou obsidian : jamais javascript: ni data:", () => {
  assert.equal(safeHref("javascript:alert(1)"), null);
  assert.equal(safeHref("data:text/html,x"), null);
  assert.equal(safeHref(" JavaScript:alert(1)"), null);
  assert.equal(safeHref("obsidian://adv-uri?vault=Brain"), "obsidian://adv-uri?vault=Brain");
  assert.deepEqual(parseInline("[clic](javascript:alert(1))"), [{ type: "text", text: "clic" }]);
});
