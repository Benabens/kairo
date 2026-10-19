/** Une base locale d'entretiens INVENTÉE, de la forme d'un export (schema_version 1) : aucune donnée réelle. */
export const exported = () => ({
  schema_version: 1,
  assessment: {
    id: "acme-codearena-2026-03-02",
    company: "Acme Capital",
    provider: "CodeArena",
    platform: "Sandbox",
    title: "Order Book Assessment",
    date: "2026-03-02",
    language: "Python",
    libraries: ["pandas", "numpy"],
    evidence: "Noms visibles sur les captures.",
    result: null,
    coverage: "Deux exercices photographiés.",
  },
  exercises: [
    {
      id: "01-merge-books",
      title: "Merge Books",
      difficulty: "Medium",
      kind: "Implémentation",
      function: "merge_books(bids: list, asks: list) -> list",
      summary: "Fusionner deux carnets triés.",
      rules: ["Garder l'ordre de prix.", "Pas de doublon."],
      pitfalls: ["Les quantités nulles disparaissent."],
      practice: ["Carnets vides."],
      oral_prompt: null,
      recorded_statement: "Merge Books\n\nImplement merge_books(bids, asks).",
      resources: ["docs", "arena"],
      photos: [
        { id: "p-1", file: "images/01-merge-books-01.jpg", captured_at_utc: "2026-03-02T09:05:02.061Z", sha256: "a".repeat(64), role: "Énoncé" },
        { id: "p-2", file: "../secret.jpg", captured_at_utc: null, sha256: null, role: "Énoncé" },
        { id: "p-3", file: "images/notes.pdf", captured_at_utc: null, sha256: null, role: "Notes" },
      ],
      responses: [
        {
          id: "r-1",
          created_at: "2026-03-02T09:06:04.529Z",
          kind: "Réponse archivée",
          validation: "Non validée.",
          body: "```python\ndef merge_books(bids, asks):\n    return []\n```",
          code_files: ["code/01-merge-books-r-1.py"],
        },
        { id: "r-2", created_at: null, kind: "Brouillon", validation: null, body: "```python\nx = 1\n```", code_files: [] },
        { id: "r-3", created_at: null, kind: "Vide", validation: null, body: "", code_files: [] },
      ],
    },
    {
      id: "02-spread",
      title: "Quote A Spread",
      difficulty: "Difficile",
      kind: "Implémentation + explication",
      function: null,
      summary: null,
      rules: [],
      pitfalls: [],
      practice: [],
      oral_prompt: "Walk me through your solution.",
      recorded_statement: null,
      resources: ["docs"],
      photos: [{ id: "p-4", file: "images/02-spread-01.png", captured_at_utc: null, sha256: null, role: "Explication" }],
      responses: [],
      visible_personal_code: { file: "code/02-spread-visible.py", note: "Transcrit des captures." },
    },
  ],
  resources: [
    { id: "docs", title: "Documentation pandas", url: "https://pandas.pydata.org/docs/", kind: "Documentation", note: null },
    { id: "arena", title: "CodeArena", url: "javascript:alert(1)", kind: "Plateforme", note: "Lien douteux" },
  ],
});

export const CODE_FILES: Record<string, string> = {
  "code/01-merge-books-r-1.py": "def merge_books(bids, asks):\n    return sorted(bids + asks)\n",
  "code/02-spread-visible.py": "def spread(x):\n    return 2 * x\n",
};

