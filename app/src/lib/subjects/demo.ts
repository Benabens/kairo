/**
 * « Mes compétences » sans base (démonstration, développement local) : des cours, des ajouts et
 * des lignes liées INVENTÉS, tenus en mémoire du serveur de développement. Les cours écrits depuis
 * l'app vont dans la démonstration de la banque (`questions/demo.ts`) et l'emportent sur ceux-ci.
 */
import { demoCv } from "../cv/demo";
import { demoBank, demoSaveCourse } from "../questions/demo";
import type { SubjectsData } from "./db";
import type { CourseEntry, CvLink, SubjectCourse, SubjectKind } from "./model";

const day = (d: string) => `${d}T09:30:00Z`;

const SEED: SubjectCourse[] = [
  {
    subject: "rag",
    label: "RAG (retrieval-augmented generation)",
    kind: "skill",
    origin: "vault",
    sourceUrl: "obsidian://open?vault=Demo&file=RAG",
    updatedAt: day("2026-11-24"),
    body: [
      "## Le pipeline",
      "Ingestion des documents, découpage en **chunks**, vectorisation, puis recherche des plus proches voisins au moment de la question.",
      "",
      "- découper selon la structure du document, pas tous les 500 caractères",
      "- garder `document_id`, version et droits à côté du vecteur",
      "- filtrer par droits **avant** la recherche, jamais après",
      "",
      "> [!tip] À dire en entretien",
      "> Partir d'un cas réel : la doc interne, ses droits, ses mises à jour.",
    ].join("\n"),
  },
  { subject: "behavioral", label: "Fit & motivation", kind: "skill", origin: "app", sourceUrl: null, updatedAt: day("2026-11-18"), body: "" },
  {
    subject: "carnet",
    label: "Carnet, simulateur de carnet d'ordres",
    kind: "project",
    origin: "app",
    sourceUrl: null,
    updatedAt: day("2026-11-12"),
    body: "Un moteur d'appariement en C++ : un carnet par instrument, les ordres au prix puis à l'heure d'arrivée.\n\n**Le chiffre à défendre** : 1 000 000 d'ordres par seconde, mesurés sur un portable avec un flux rejoué.",
  },
];

// Sur `globalThis` : en développement, chaque route a sa copie du module ; l'état doit être le même partout.
const shared = globalThis as {
  __kairoSubjectsDemo?: { kinds: Map<string, SubjectKind>; entries: CourseEntry[]; links: CvLink[] };
};
shared.__kairoSubjectsDemo ??= {
  kinds: new Map(SEED.map((c) => [c.subject, c.kind])),
  entries: [
    { id: "d0000000-0000-4000-8000-000000000001", subject: "rag", origin: "app", createdAt: day("2026-11-24"), body: "Mise à jour d'une page : **Graph delta query** + `deltaLink` comme point de reprise. On indexe la nouvelle version, puis on retire l'ancienne par `document_id`." },
    { id: "d0000000-0000-4000-8000-000000000002", subject: "rag", origin: "mcp", createdAt: day("2026-11-25"), body: "Fusion lexical + sémantique : les scores ne sont pas comparables, on fusionne les **rangs** (Reciprocal Rank Fusion, k ≈ 60)." },
    { id: "d0000000-0000-4000-8000-000000000003", subject: "sql", origin: "mcp", createdAt: day("2026-11-21"), body: "Un `LEFT JOIN` suivi d'un `WHERE` sur la table de droite redevient une jointure interne : mettre la condition dans le `ON`." },
  ],
  links: [
    { subject: "carnet", cvLineId: "00000000-0000-4000-8000-000000000006" },
    { subject: "carnet", cvLineId: "00000000-0000-4000-8000-000000000007" },
    { subject: "sql", cvLineId: "00000000-0000-4000-8000-000000000009" },
  ],
};
const store = shared.__kairoSubjectsDemo;

export function demoSubjects(): SubjectsData {
  const bank = demoBank();
  const written = new Map((bank.available ? bank.courses : []).map((c) => [c.subject, c]));
  const courses = new Map<string, SubjectCourse>(SEED.map((c) => [c.subject, c]));
  for (const [k, c] of written) courses.set(k, { ...c, kind: store.kinds.get(k) ?? courses.get(k)?.kind ?? "skill" });
  return {
    coursesAvailable: true,
    subjectsAvailable: true,
    courses: [...courses.values()],
    entries: [...store.entries],
    cvLinks: [...store.links],
    cvLines: demoCv().map((l) => ({ id: l.id, text: l.text, section: l.section, parentId: l.parentId, retired: l.retiredAt !== null })),
  };
}

/** Le cours d'un sujet de la démonstration, tel qu'il est (écrit dans l'app, ou d'origine). */
function demoCourse(subject: string): SubjectCourse | undefined {
  return demoSubjects().courses.find((c) => c.subject === subject);
}

export function demoCreateSubject(input: { subject: string; label: string; kind: SubjectKind }): { created: boolean } {
  if (demoCourse(input.subject)) return { created: false };
  store.kinds.set(input.subject, input.kind);
  demoSaveCourse({ subject: input.subject, label: input.label, body: "" });
  return { created: true };
}

function ensure(subject: string, label: string): void {
  if (!demoCourse(subject)) demoCreateSubject({ subject, label, kind: "skill" });
}

export function demoAddEntry(input: { subject: string; label: string; body: string }): CourseEntry {
  ensure(input.subject, input.label);
  const e: CourseEntry = { id: crypto.randomUUID(), subject: input.subject, body: input.body, origin: "app", createdAt: new Date().toISOString() };
  store.entries.push(e);
  return e;
}

export function demoLinkLine(input: { subject: string; label: string; cvLineId: string }): void {
  ensure(input.subject, input.label);
  if (!store.links.some((l) => l.subject === input.subject && l.cvLineId === input.cvLineId)) store.links.push({ subject: input.subject, cvLineId: input.cvLineId });
}

export function demoUnlinkLine(subject: string, cvLineId: string): void {
  store.links = store.links.filter((l) => !(l.subject === subject && l.cvLineId === cvLineId));
}
