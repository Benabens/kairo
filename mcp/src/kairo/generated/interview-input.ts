// Généré par `npm run sync:interviews` depuis app/src/lib/interviews/input.ts et model.ts. Ne pas éditer.
// biome-ignore-all lint: code de l'app regroupé par esbuild, relu et testé à la source (app/src/lib/).
// Empreinte du regroupement : 272ac1d0ecad8528a3223d1c0828afba4bacc652f3adfa6acb05df18f7a5c639
// @ts-nocheck — typé par la façade src/kairo/saisie.ts.

// ../app/src/lib/interviews/model.ts
var INTERVIEW_KINDS = ["online_test", "phone_screen", "technical", "behavioral", "case_study", "final_round", "other"];
var OUTCOMES = ["pending", "passed", "rejected", "no_news", "cancelled"];
var DIFFICULTIES = ["easy", "medium", "hard"];
var KIND_LABELS = {
  online_test: "Test en ligne",
  phone_screen: "Appel de présélection",
  technical: "Entretien technique",
  behavioral: "Entretien comportemental",
  case_study: "Étude de cas",
  final_round: "Superday / dernier tour",
  other: "Autre",
};
var OUTCOME_LABELS = {
  pending: "En attente",
  passed: "Réussi",
  rejected: "Refusé",
  no_news: "Sans nouvelles",
  cancelled: "Annulé",
};
var DIFFICULTY_LABELS = {
  easy: "Facile",
  medium: "Moyen",
  hard: "Difficile",
};
var DEFAULT_ANSWER_LANGUAGE = "python";
var PROSE_LANGUAGE = "text";
var DEFAULT_KIND = "technical";
function isKind(v) {
  return typeof v === "string" && INTERVIEW_KINDS.includes(v);
}
function isOutcome(v) {
  return typeof v === "string" && OUTCOMES.includes(v);
}
function isDifficulty(v) {
  return typeof v === "string" && DIFFICULTIES.includes(v);
}
var CAPTURE_MIMES = ["image/jpeg", "image/png", "image/webp"];
var CAPTURE_MAX_BYTES = 5 * 1024 * 1024;
var CAPTURE_BUCKET = "interview-files";
function captureExtension(mime) {
  return mime === "image/jpeg" ? "jpg" : mime === "image/png" ? "png" : "webp";
}
function capturePath(userId, interviewId, captureId, mime) {
  return `${userId}/${interviewId}/${captureId}.${captureExtension(mime)}`;
}

// ../app/src/lib/interviews/input.ts
var raw = (v) => (v && typeof v === "object" ? v : {});
function line(v, max) {
  if (typeof v !== "string") return null;
  const t = v.replace(/\s+/g, " ").trim();
  return t ? t.slice(0, max) : null;
}
function prose(v, max) {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
}
function code(v, max) {
  if (typeof v !== "string" || !v.trim()) return null;
  return `${v.replace(/\s+$/, "").slice(0, max)}
`;
}
function entries(v) {
  const all = Array.isArray(v) ? v : typeof v === "string" ? v.split("\n") : [];
  return all
    .flatMap((x) => {
      const t = typeof x === "string" ? x.trim().slice(0, 2e3) : "";
      return t ? [t] : [];
    })
    .slice(0, 60);
}
function int(v, min, max) {
  if (v === null || v === void 0 || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).trim());
  return Number.isInteger(n) && n >= min && n <= max ? n : Number.NaN;
}
var DATE = /^\d{4}-\d{2}-\d{2}$/;
function parseInterviewInput(input) {
  const r = raw(input);
  const errors = {};
  const company = line(r.company, 200);
  if (!company) errors.company = "Indique l'entreprise.";
  const heldOn = typeof r.heldOn === "string" && DATE.test(r.heldOn) && !Number.isNaN(Date.parse(r.heldOn)) ? r.heldOn : null;
  if (!heldOn) errors.heldOn = "Choisis une date.";
  const durationMinutes = int(r.durationMinutes, 1, 1440);
  if (Number.isNaN(durationMinutes)) errors.durationMinutes = "La durée va de 1 à 1 440 minutes.";
  if (!company || !heldOn || Number.isNaN(durationMinutes)) return { ok: false, errors };
  return {
    ok: true,
    value: {
      company,
      role: line(r.role, 200),
      title: line(r.title, 200),
      kind: isKind(r.kind) ? r.kind : DEFAULT_KIND,
      heldOn,
      platform: line(r.platform, 120),
      language: line(r.language, 60),
      durationMinutes,
      outcome: isOutcome(r.outcome) ? r.outcome : "pending",
      notes: prose(r.notes, 2e4),
    },
  };
}
function parseExerciseInput(input) {
  const r = raw(input);
  const title = line(r.title, 200);
  const timeLimitMinutes = int(r.timeLimitMinutes, 1, 600);
  const errors = {};
  if (!title) errors.title = "Donne un titre à l'exercice.";
  if (Number.isNaN(timeLimitMinutes)) errors.timeLimitMinutes = "Le temps va de 1 à 600 minutes.";
  if (!title || Number.isNaN(timeLimitMinutes)) return { ok: false, errors };
  return {
    ok: true,
    value: {
      title,
      difficulty: isDifficulty(r.difficulty) ? r.difficulty : null,
      format: line(r.format, 80),
      summary: prose(r.summary, 1e3),
      statement: prose(r.statement, 5e4),
      rules: entries(r.rules),
      pitfalls: entries(r.pitfalls),
      toPractice: entries(r.toPractice),
      signature: line(r.signature, 500),
      starterCode: code(r.starterCode, 5e4),
      oralPrompt: prose(r.oralPrompt, 2e3),
      timeLimitMinutes,
    },
  };
}
function parseAnswerInput(input) {
  const r = raw(input);
  const answer = typeof r.code === "string" && r.code.trim() ? r.code.replace(/\s+$/, "").slice(0, 1e5) : null;
  if (!answer) return { ok: false, errors: { code: "Colle le code de ta réponse." } };
  return { ok: true, value: { label: line(r.label, 200), code: answer, note: prose(r.note, 2e3) } };
}

// ../app/src/lib/interviews/captures.ts
function sniffImage(head) {
  const at = (i, bytes) => bytes.every((b, k) => head[i + k] === b);
  if (at(0, [255, 216, 255])) return "image/jpeg";
  if (at(0, [137, 80, 78, 71, 13, 10, 26, 10])) return "image/png";
  if (at(0, [82, 73, 70, 70]) && at(8, [87, 69, 66, 80])) return "image/webp";
  return null;
}
function captureProblem(file, head) {
  const sniffed = sniffImage(head);
  if (!sniffed || sniffed !== file.type) return `« ${file.name} » n'est pas une image JPG, PNG ou WebP.`;
  if (file.size > CAPTURE_MAX_BYTES) return `« ${file.name} » dépasse 5 Mo.`;
  return null;
}

export {
  CAPTURE_BUCKET,
  CAPTURE_MAX_BYTES,
  CAPTURE_MIMES,
  capturePath,
  captureProblem,
  DEFAULT_ANSWER_LANGUAGE,
  DEFAULT_KIND,
  DIFFICULTIES,
  DIFFICULTY_LABELS,
  INTERVIEW_KINDS,
  KIND_LABELS,
  OUTCOME_LABELS,
  OUTCOMES,
  PROSE_LANGUAGE,
  parseAnswerInput,
  parseExerciseInput,
  parseInterviewInput,
  prose,
  sniffImage,
};
