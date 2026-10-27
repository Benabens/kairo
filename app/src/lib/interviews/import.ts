/**
 * Import d'une base locale d'entretiens (export « schema_version 1 » : `database.json`, un dossier
 * `images/` et un dossier `code/`) — le PLAN, pur : ce qui sera écrit dans le compte, et ce qui est
 * écarté avec sa raison. Le script `scripts/import-interviews.mts` lit les fichiers, puis écrit ce
 * plan sous la session du compte (RLS) ; rien n'est lu ni écrit ici.
 *
 * Chaque ligne porte une clé d'import stable, tirée des identifiants de la base (unique par
 * compte, migration 142) : rejouer l'import n'ajoute que ce qui manque, sans doubler ni
 * remplacer ce que la personne a modifié depuis dans Kairo.
 */
import {
  importKey,
  isDifficulty,
  isKind,
  isOutcome,
  isWebUrl,
  type CaptureMime,
  type Difficulty,
  type ExerciseFields,
  type InterviewFields,
  type Outcome,
} from "./model";

export interface PlannedInterview extends InterviewFields {
  importKey: string;
  /** « Ce que j'en retiens » (facultatif dans l'export). */
  takeaways: string | null;
}
export interface PlannedExercise extends ExerciseFields {
  importKey: string;
  position: number;
}
export interface PlannedAnswer {
  importKey: string;
  exerciseKey: string;
  label: string | null;
  /** Le langage de la réponse (`text` : une réponse orale, écrite en prose) ; null = celui par défaut. */
  language: string | null;
  code: string;
  note: string | null;
  recordedAt: string | null;
}
export interface PlannedFile {
  importKey: string;
  exerciseKey: string | null;
  /** Chemin relatif au dossier importé (`images/…`). */
  path: string;
  mime: CaptureMime;
  sha256: string | null;
  caption: string | null;
  capturedAt: string | null;
  position: number;
}
export interface PlannedResource {
  importKey: string;
  title: string;
  url: string;
  note: string | null;
  position: number;
}

export interface ImportPlan {
  interview: PlannedInterview;
  exercises: PlannedExercise[];
  answers: PlannedAnswer[];
  files: PlannedFile[];
  resources: PlannedResource[];
  warnings: string[];
}

export type PlanResult = { ok: true; plan: ImportPlan } | { ok: false; error: string };

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function text(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
}

function lines(v: unknown): string[] {
  return list(v).flatMap((x) => {
    const t = text(x, 2000);
    return t ? [t] : [];
  }).slice(0, 60);
}

const DIFFICULTY_WORDS: Record<string, Difficulty> = {
  easy: "easy", facile: "easy",
  medium: "medium", moyen: "medium", moyenne: "medium", intermediate: "medium",
  hard: "hard", difficile: "hard",
};

function difficulty(v: unknown): Difficulty | null {
  if (typeof v !== "string") return null;
  const word = v.trim().toLowerCase();
  return isDifficulty(word) ? word : DIFFICULTY_WORDS[word] ?? null;
}

const OUTCOME_WORDS: Record<string, Outcome> = {
  pass: "passed", passed: "passed", "réussi": "passed", success: "passed",
  fail: "rejected", failed: "rejected", rejected: "rejected", "refusé": "rejected",
};

function outcome(v: unknown, warnings: string[]): Outcome {
  if (v === null || v === undefined || v === "") return "pending";
  const word = String(v).trim().toLowerCase();
  if (isOutcome(word)) return word;
  if (OUTCOME_WORDS[word]) return OUTCOME_WORDS[word];
  warnings.push(`Résultat « ${String(v)} » non reconnu : l'entretien reste « en attente ».`);
  return "pending";
}

/** Le premier bloc de code d'un texte Markdown, sinon le texte lui-même. */
function codeOfBody(body: unknown): string | null {
  if (typeof body !== "string") return null;
  const fenced = /```[A-Za-z0-9_+-]*\n([\s\S]*?)```/.exec(body);
  const code = (fenced ? fenced[1] : body).replace(/\s+$/, "");
  return code.trim() ? `${code}\n` : null;
}

const IMAGE_PATH = /^images\/[A-Za-z0-9._ -]+$/;
const MIME_OF: Record<string, CaptureMime> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };

function capture(path: unknown, warnings: string[]): { path: string; mime: CaptureMime } | null {
  if (typeof path !== "string" || !path) return null;
  if (path.includes("..") || !IMAGE_PATH.test(path)) {
    warnings.push(`Capture ${path} : hors du dossier images/, écartée.`);
    return null;
  }
  const mime = MIME_OF[path.split(".").pop()?.toLowerCase() ?? ""];
  if (!mime) {
    warnings.push(`Capture ${path} : pas une image (jpg, png, webp), écartée.`);
    return null;
  }
  return { path, mime };
}

/** Un langage admis par la base (1 à 40 caractères, `interview_answer_language_check`), en minuscules. */
function answerLanguage(v: unknown): string | null {
  const t = text(v, 40);
  return t ? t.toLowerCase() : null;
}

function isoOrNull(v: unknown): string | null {
  return typeof v === "string" && v.length <= 40 && !Number.isNaN(Date.parse(v)) ? v : null;
}

/**
 * @param raw        le contenu de `database.json`
 * @param codeFiles  le contenu des fichiers de code qu'il cite (`code/…` → texte) ; un fichier
 *                   absent fait reprendre le code du texte de la réponse.
 */
export function planImport(raw: unknown, codeFiles: Record<string, string>): PlanResult {
  const root = rec(raw);
  if (root.schema_version !== 1) {
    return { ok: false, error: `Base d'entretiens de version inconnue (${String(root.schema_version)}) : seule la version 1 est lue.` };
  }
  const a = rec(root.assessment);
  const company = text(a.company, 200);
  if (!company) return { ok: false, error: "L'entretien n'a pas de nom d'entreprise." };
  const heldOn = typeof a.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(a.date) ? a.date : null;
  if (!heldOn) return { ok: false, error: "L'entretien n'a pas de date valide (AAAA-MM-JJ)." };
  const base = importKey(String(a.id ?? ""), String(a.id ? "" : `${company}-${heldOn}`));
  if (!base) return { ok: false, error: "L'entretien n'a pas d'identifiant." };

  const warnings: string[] = [];
  const libraries = list(a.libraries).filter((x): x is string => typeof x === "string" && x.trim() !== "");
  const language = text(a.language, 60);
  const duration = typeof a.duration_minutes === "number" && Number.isInteger(a.duration_minutes)
    && a.duration_minutes >= 1 && a.duration_minutes <= 1440 ? a.duration_minutes : null;
  const notes = [text(a.evidence, 5000), text(a.coverage, 5000)].filter(Boolean).join("\n");

  const interview: PlannedInterview = {
    importKey: base,
    company,
    role: text(a.role, 200),
    title: text(a.title, 200),
    kind: isKind(a.kind) ? a.kind : "online_test",
    heldOn,
    platform: [text(a.provider, 60), text(a.platform, 60)].filter(Boolean).join(" · ").slice(0, 120) || null,
    language: language ? `${language}${libraries.length ? ` (${libraries.join(", ")})` : ""}`.slice(0, 60) : null,
    durationMinutes: duration,
    outcome: outcome(a.result, warnings),
    notes: notes || null,
    takeaways: text(a.takeaways, 20000),
  };

  const exercises: PlannedExercise[] = [];
  const answers: PlannedAnswer[] = [];
  const files: PlannedFile[] = [];

  list(root.exercises).forEach((rawEx, position) => {
    const ex = rec(rawEx);
    const title = text(ex.title, 200);
    if (!title || typeof ex.id !== "string") {
      warnings.push(`Exercice n° ${position + 1} : sans titre ou sans identifiant, écarté.`);
      return;
    }
    const key = importKey(base, ex.id);
    exercises.push({
      importKey: key,
      position,
      title,
      difficulty: difficulty(ex.difficulty),
      format: text(ex.kind, 80),
      summary: text(ex.summary, 1000),
      statement: text(ex.recorded_statement, 50000),
      rules: lines(ex.rules),
      pitfalls: lines(ex.pitfalls),
      toPractice: lines(ex.practice),
      signature: text(ex.function, 500),
      starterCode: typeof ex.starter_code === "string" && ex.starter_code.trim() ? ex.starter_code.slice(0, 50000) : null,
      oralPrompt: text(ex.oral_prompt, 2000),
    });

    for (const rawAnswer of list(ex.responses)) {
      const r = rec(rawAnswer);
      const id = typeof r.id === "string" ? r.id : null;
      if (!id) continue;
      const file = list(r.code_files).find((f): f is string => typeof f === "string");
      let code = file && codeFiles[file]?.trim() ? codeFiles[file] : null;
      if (file && !code) warnings.push(`Fichier ${file} introuvable : code repris du texte de la réponse.`);
      code ??= codeOfBody(r.body);
      if (!code) {
        warnings.push(`Réponse ${id} (exercice ${ex.id}) : aucun code, écartée.`);
        continue;
      }
      answers.push({
        importKey: importKey(base, "answer", id),
        exerciseKey: key,
        label: text(r.kind, 200),
        language: answerLanguage(r.language),
        code: code.slice(0, 100000),
        note: text(r.validation, 2000),
        recordedAt: isoOrNull(r.created_at),
      });
    }

    const visible = rec(ex.visible_personal_code);
    if (typeof visible.file === "string") {
      const code = codeFiles[visible.file];
      if (code?.trim()) {
        const name = visible.file.split("/").pop()?.replace(/\.[^.]+$/, "") ?? "visible";
        answers.push({
          importKey: importKey(base, "answer", name),
          exerciseKey: key,
          label: "Code visible sur les captures",
          language: null,
          code: code.slice(0, 100000),
          note: text(visible.note, 2000),
          recordedAt: null,
        });
      } else {
        warnings.push(`Fichier ${visible.file} introuvable : code visible non repris.`);
      }
    }

    let filePosition = 0;
    for (const rawPhoto of list(ex.photos)) {
      const p = rec(rawPhoto);
      const ok = capture(p.file, warnings);
      if (!ok || typeof p.id !== "string") continue;
      files.push({
        importKey: importKey(base, "file", p.id),
        exerciseKey: key,
        path: ok.path,
        mime: ok.mime,
        sha256: typeof p.sha256 === "string" && /^[0-9a-f]{64}$/.test(p.sha256) ? p.sha256 : null,
        caption: text(p.role, 200),
        capturedAt: isoOrNull(p.captured_at_utc),
        position: filePosition++,
      });
    }
  });

  const resources: PlannedResource[] = [];
  const seen = new Set<string>();
  for (const rawResource of list(root.resources)) {
    const r = rec(rawResource);
    const title = text(r.title, 200);
    const url = typeof r.url === "string" ? r.url.trim() : "";
    if (typeof r.id !== "string" || !title || seen.has(url)) continue;
    if (!isWebUrl(url)) {
      warnings.push(`Ressource « ${title} » : pas un lien web (http ou https), écartée.`);
      continue;
    }
    seen.add(url);
    resources.push({ importKey: importKey(base, "resource", r.id), title, url, note: text(r.note, 1000), position: resources.length });
  }

  return { ok: true, plan: { interview, exercises, answers, files, resources, warnings } };
}
