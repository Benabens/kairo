// Généré par `npm run sync:cv` depuis app/src/lib/cv/ (fiche, adapt, pdf et ce qu'ils importent). Ne pas éditer.
// biome-ignore-all lint: code de l'app regroupé par esbuild, relu et testé à la source (app/src/lib/).
// Empreinte du regroupement : 7042746ac764729428aed67d13e417d4831c63b5c4945c5bcce7178792005c0d
// @ts-nocheck — typé par la façade src/kairo/cv.ts.

// ../app/src/lib/cv/numbers.ts
var NUMBER = /(?<![A-Za-z\d_.-])(\d{1,3}(?:[,'  ]\d{3})+|\d+)(?:[.,](\d+))?(?:(k|m|bn)\b|([%+]))?/gi;
var SCALE = { k: 1e3, m: 1e6, bn: 1e9 };
function value(m) {
  const whole = m[1].replace(/\D/g, "");
  let n = Number(m[2] ? `${whole}.${m[2]}` : whole);
  n *= SCALE[(m[3] ?? "").toLowerCase()] ?? 1;
  return String(n);
}
function values(texts) {
  const out = /* @__PURE__ */ new Set();
  for (const t of texts) for (const m of (t ?? "").matchAll(NUMBER)) out.add(value(m));
  return out;
}
function addedNumbers(text, ...known) {
  const allowed = values(known);
  const out = [];
  for (const m of (text ?? "").matchAll(NUMBER)) {
    if (!allowed.has(value(m)) && !out.includes(m[0])) out.push(m[0]);
  }
  return out;
}

// ../app/src/lib/cv/split.ts
var SECTIONS = {
  education: [
    "education",
    "formation",
    "formations",
    "etudes",
    "academic background",
    "diplomes",
    "scolarite",
    "cursus",
    "parcours academique",
    "education and qualifications",
    "qualifications",
  ],
  experience: [
    "experience",
    "experiences",
    "work experience",
    "professional experience",
    "experience professionnelle",
    "experiences professionnelles",
    "employment",
    "employment history",
    "work history",
    "stages",
    "internships",
    "emplois",
    "relevant experience",
    "research experience",
    "experience de recherche",
    "parcours professionnel",
  ],
  project: [
    "projects",
    "projets",
    "personal projects",
    "projets personnels",
    "selected projects",
    "academic projects",
    "projets academiques",
    "side projects",
    "other projects",
    "autres projets",
    "technical projects",
    "realisations",
  ],
  skills: [
    "skills",
    "competences",
    "technical skills",
    "competences techniques",
    "languages",
    "langues",
    "tools",
    "outils",
    "technologies",
    "certifications",
    "skills and interests",
    "competences et langues",
    "informatique",
  ],
  activity: [
    "leadership",
    "activities",
    "activites",
    "extracurricular",
    "extracurricular activities",
    "associations",
    "engagement",
    "engagements",
    "involvement",
    "community involvement",
    "volunteering",
    "benevolat",
    "interests",
    "centres d interet",
    "hobbies",
    "loisirs",
    "awards",
    "prix",
    "distinctions",
    "honors",
    "honours",
    "publications",
    "research",
    "recherche",
    "teaching",
    "enseignement",
    "divers",
    "autres",
    "others",
    "additional information",
    "informations complementaires",
    "vie associative",
  ],
};
var REFERENCES = ["references", "references professionnelles", "referees", "recommandations", "references and recommendations"];
var SECTION_OF = new Map([
  ...Object.entries(SECTIONS).flatMap(([kind, names]) => names.map((n) => [n, kind])),
  ...REFERENCES.map((n) => [n, "references"]),
]);
var TLD = "app|com|io|dev|org|net|ch|fr|ai|co|me|eu|uk|de|tech|xyz|site|page|so|sh|gg|cv|info|be|ca|us";
var URL_RX = new RegExp(
  `(?<![@\\w.\\-/])(?:https?:\\/\\/)?(?:www\\.)?[a-z0-9][a-z0-9-]*(?:\\.[a-z0-9-]+)*\\.(?:${TLD})(?![a-z0-9@-])(?:\\/[^\\s,;)<>"]*)?`,
  "gi",
);
function urlsIn(text) {
  const found = (text.match(URL_RX) ?? [])
    .map((u) => u.replace(/[.,:;!?]+$/, ""))
    .filter((u) => !/@/.test(u))
    .map((u) => (/^https?:\/\//i.test(u) ? u : `https://${u}`));
  return [...new Set(found)];
}

// ../app/src/lib/cv/sheet.ts
var STORY_PARTS = ["situation", "goal", "action", "result"];
var firstLine = (text) => text.split("\n")[0];
var QUESTION_KINDS = ["technical", "behavioral"];
var LINK_KINDS = ["code", "demo", "article", "company", "other"];
var EMPTY_SHEET = {
  notes: "",
  story: {},
  figures: [],
  links: [],
  diagram: null,
  questions: [],
  pitfalls: [],
  dontClaim: [],
  seen: [],
  items: [],
};
var LIMITS = {
  notes: 6e3,
  story: 2e3,
  items: 30,
  seen: 500,
  short: 200,
  value: 40,
  label: 120,
  question: 400,
  answer: 3e3,
  defend: 1e3,
  why: 400,
  url: 500,
  title: 120,
  mermaid: 6e3,
  ref: 80,
  quote: 300,
};
var isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var str = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
var list = (v) => (Array.isArray(v) ? v.slice(0, LIMITS.items) : []);
var oneOf = (v, allowed, fallback) => (typeof v === "string" && allowed.includes(v) ? v : fallback);
function story(v, read) {
  const out = {};
  if (!isObj(v)) return out;
  for (const part of STORY_PARTS) {
    const got = read(v[part]);
    if (got !== null) out[part] = got;
  }
  return out;
}
var figure = (f) => ({ value: str(f.value, LIMITS.value).trim(), what: str(f.what, LIMITS.short), defend: str(f.defend, LIMITS.defend) });
var question = (q) => ({
  kind: oneOf(q.kind, QUESTION_KINDS, "technical"),
  question: str(q.question, LIMITS.question).trim(),
  answer: str(q.answer, LIMITS.answer),
});
var pitfall = (p) => ({ avoid: str(p.avoid, LIMITS.short).trim(), say: str(p.say, LIMITS.short), why: str(p.why, LIMITS.why) });
var dontClaim = (d) => ({ text: str(d.text, LIMITS.short * 2).trim(), why: str(d.why, LIMITS.why) });
var withId = (o) => str(o.id, 60);
function parseSheet(raw) {
  if (!isObj(raw)) return EMPTY_SHEET;
  const d = isObj(raw.diagram) ? { title: str(raw.diagram.title, LIMITS.title), mermaid: str(raw.diagram.mermaid, LIMITS.mermaid) } : null;
  return {
    notes: str(raw.notes, LIMITS.notes),
    story: story(raw.story, (v) => (typeof v === "string" && v.trim() ? v.slice(0, LIMITS.story) : null)),
    figures: list(raw.figures)
      .filter(isObj)
      .map((f) => ({ id: withId(f), ...figure(f) }))
      .filter((f) => f.id && f.value),
    links: list(raw.links)
      .filter(isObj)
      .map((l) => ({
        id: withId(l),
        url: str(l.url, LIMITS.url).trim(),
        label: str(l.label, LIMITS.label),
        kind: oneOf(l.kind, LINK_KINDS, "other"),
      }))
      .filter((l) => l.id && /^https?:\/\//i.test(l.url)),
    diagram: d && d.mermaid.trim() ? d : null,
    questions: list(raw.questions)
      .filter(isObj)
      .map((q) => ({ id: withId(q), ...question(q) }))
      .filter((q) => q.id && q.question),
    pitfalls: list(raw.pitfalls)
      .filter(isObj)
      .map((p) => ({ id: withId(p), ...pitfall(p) }))
      .filter((p) => p.id && p.avoid),
    dontClaim: list(raw.dontClaim)
      .filter(isObj)
      .map((x) => ({ id: withId(x), ...dontClaim(x) }))
      .filter((x) => x.id && x.text),
    seen: (Array.isArray(raw.seen) ? raw.seen : []).filter((s) => typeof s === "string").slice(-LIMITS.seen),
    items: Array.isArray(raw.items) ? raw.items.slice(0, 60) : [],
  };
}
function personText(sheet) {
  return [
    sheet.notes,
    ...STORY_PARTS.map((p) => sheet.story[p] ?? ""),
    ...sheet.figures.map((f) => [f.value, f.what, f.defend].filter((s) => s.trim()).join(" — ")),
  ]
    .map((s) => s.trim())
    .filter(Boolean)
    .join("\n");
}
function foldText(s) {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[’‘`´]/g, "'")
    .replace(/[“”«»]/g, '"')
    .replace(/[‐‑‒–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}
function quoteIn(source, quote) {
  const hay = foldText(source);
  const parts = foldText(quote)
    .split(/\s*(?:…|\.\.\.)\s*/)
    .filter(Boolean);
  if (parts.length === 0 || parts.join("").replace(/[^a-z0-9]/g, "").length < 3) return false;
  let from = 0;
  for (const part of parts) {
    const at = hay.indexOf(part, from);
    if (at < 0) return false;
    from = at + part.length;
  }
  return true;
}

// ../app/src/lib/cv/fiche.ts
var FICHE_PARTS = ["context", "did", "results", "stack", "links", "questions", "pitfalls"];
var PART_LABEL = {
  context: "Contexte",
  did: "Ce que j'ai fait",
  results: "Résultats",
  stack: "Stack",
  links: "Liens",
  questions: "Questions probables",
  pitfalls: "Pièges",
};
var FACT_PARTS = /* @__PURE__ */ new Set(["context", "did", "results", "stack", "links"]);
var MATERIAL_LABEL = {
  text: "Texte",
  notes: "Notes",
  repo: "Dépôt de code",
  document: "Document",
  conversation: "Conversation",
};
var isObj2 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var str2 = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
var isPart = (v) => typeof v === "string" && FICHE_PARTS.includes(v);
var ITEM_LIMITS = { items: 60, text: 600, answer: 2e3, url: 500, ref: 80, quote: 300 };
function optional(o, out, keys) {
  for (const k of keys) if (typeof o[k] === "string") out[k] = str2(o[k], k === "answer" ? ITEM_LIMITS.answer : ITEM_LIMITS.text);
}
function parseChatFiche(raw) {
  const items = isObj2(raw) && Array.isArray(raw.items) ? raw.items : [];
  return items
    .slice(0, ITEM_LIMITS.items)
    .filter(isObj2)
    .filter((o) => isPart(o.part) && typeof o.text === "string" && o.text.trim() && typeof o.key === "string")
    .map((o) => {
      const out = {
        key: str2(o.key, 80),
        part: o.part,
        text: str2(o.text, ITEM_LIMITS.text),
        sources: (Array.isArray(o.sources) ? o.sources : [])
          .filter(isObj2)
          .map((s) => ({ ref: str2(s.ref, ITEM_LIMITS.ref), quote: str2(s.quote, ITEM_LIMITS.quote) }))
          .filter((s) => s.ref && s.quote.trim()),
      };
      optional(o, out, ["answer", "url", "say", "why"]);
      return out;
    });
}
function parsePersonItems(raw) {
  return (Array.isArray(raw) ? raw : [])
    .slice(0, ITEM_LIMITS.items)
    .filter(isObj2)
    .filter((o) => isPart(o.part) && typeof o.id === "string" && o.id && typeof o.text === "string" && o.text.trim())
    .map((o) => {
      const out = { id: str2(o.id, 60), part: o.part, text: str2(o.text, ITEM_LIMITS.text) };
      optional(o, out, ["answer", "url", "say", "why"]);
      if (typeof o.replaces === "string") out.replaces = str2(o.replaces, 120);
      return out;
    });
}
function parseMessages(raw) {
  return (Array.isArray(raw) ? raw : [])
    .filter(isObj2)
    .filter((m) => typeof m.id === "string" && ["person", "kairo", "claude"].includes(String(m.author)) && typeof m.body === "string")
    .map((m) => ({
      id: m.id,
      author: m.author,
      via: ["keyboard", "voice", "mcp"].includes(String(m.via)) ? m.via : null,
      kind: m.kind && String(m.kind) in MATERIAL_LABEL ? m.kind : null,
      title: typeof m.title === "string" ? m.title : null,
      body: m.body,
      createdAt: String(m.created_at ?? m.createdAt ?? ""),
    }));
}
function corpusOf(line, lines, messages) {
  const texts = /* @__PURE__ */ new Map();
  const labels = /* @__PURE__ */ new Map();
  for (const l of lines) {
    texts.set(`line:${l.id}`, l.text);
    labels.set(`line:${l.id}`, { label: l.id === line.id ? "Ta ligne du CV" : "Ton CV", messageId: null });
  }
  const legacy = personText(line.sheet);
  if (legacy) {
    texts.set(`notes:${line.id}`, legacy);
    labels.set(`notes:${line.id}`, { label: "Tes notes (ancienne fiche)", messageId: null });
  }
  for (const m of messages) {
    if (m.author === "kairo") continue;
    texts.set(`msg:${m.id}`, m.body);
    labels.set(`msg:${m.id}`, {
      label: m.author === "claude" ? `Ajouté depuis Claude${m.title ? ` : ${m.title}` : ""}` : "Toi, dans la discussion",
      messageId: m.id,
    });
  }
  for (const it of parsePersonItems(line.sheet.items)) {
    texts.set(`item:${it.id}`, [it.text, it.answer, it.say, it.why].filter(Boolean).join(" — "));
    labels.set(`item:${it.id}`, { label: "Ta fiche", messageId: null });
  }
  labels.set("profile", { label: "Ton profil candidat", messageId: null });
  return { texts, labels };
}
function checked(sources, corpus) {
  const shown = [];
  const texts = [];
  for (const s of sources) {
    const label = corpus.labels.get(s.ref);
    if (!label) continue;
    const text = s.ref === "profile" ? s.quote : corpus.texts.get(s.ref);
    if (text === void 0 || !quoteIn(text, s.quote)) continue;
    shown.push({ label: label.label, quote: s.quote, messageId: label.messageId });
    texts.push(text);
  }
  return { shown, texts };
}
var emptyParts = () => Object.fromEntries(FICHE_PARTS.map((p) => [p, []]));
var same = (a, b) => foldText(a) === foldText(b);
function legacyItems(sheet) {
  const out = [];
  const storyPart = { situation: "context", goal: "context", action: "did", result: "results" };
  for (const p of STORY_PARTS) {
    const text = sheet.story[p]?.trim();
    if (text) out.push({ key: `legacy:story:${p}`, part: storyPart[p], text });
  }
  for (const f of sheet.figures) {
    out.push({
      key: `legacy:fig:${f.id}`,
      part: "results",
      text: `${f.value}${f.what ? ` — ${f.what}` : ""}${f.defend.trim() ? ` (${f.defend.trim()})` : ""}`,
    });
  }
  for (const l of sheet.links) out.push({ key: `legacy:link:${l.id}`, part: "links", text: l.label || l.url, url: l.url });
  for (const q of sheet.questions) out.push({ key: `legacy:q:${q.id}`, part: "questions", text: q.question, answer: q.answer });
  for (const p of sheet.pitfalls) out.push({ key: `legacy:pit:${p.id}`, part: "pitfalls", text: p.avoid, say: p.say, why: p.why });
  for (const d of sheet.dontClaim)
    out.push({ key: `legacy:no:${d.id}`, part: "pitfalls", text: `Ne pas affirmer : ${d.text}`, why: d.why });
  return out;
}
function ficheView({ line, lines, fiche, messages }) {
  const parts = emptyParts();
  const sheet = line.sheet;
  const seen = new Set(sheet.seen);
  const mine = parsePersonItems(sheet.items);
  const corpus = corpusOf(line, lines, messages);
  const parent = line.parentId ? lines.find((l) => l.id === line.parentId) : void 0;
  const context = [
    line.text,
    ...(parent ? [parent.text] : []),
    ...lines.filter((l) => l.parentId === (parent?.id ?? line.id)).map((l) => l.text),
  ];
  for (const it of mine) {
    parts[it.part].push({ ...it, key: `item:${it.id}`, by: "you", sources: [], toConfirm: false, missing: [], personId: it.id });
  }
  const replaced = new Set(mine.flatMap((m) => (m.replaces ? [m.replaces] : [])));
  for (const it of legacyItems(sheet)) {
    if (seen.has(it.key) || replaced.has(it.key)) continue;
    parts[it.part].push({ ...it, by: "you", sources: [], toConfirm: false, missing: [] });
  }
  for (const it of fiche ?? []) {
    if (seen.has(it.key) || replaced.has(it.key)) continue;
    if (parts[it.part].some((x) => same(x.text, it.text))) continue;
    const { shown, texts } = checked(it.sources, corpus);
    const claim =
      it.part === "questions"
        ? `${it.answer ?? ""}`
        : it.part === "pitfalls"
          ? `${it.text} ${it.say ?? ""} ${it.why ?? ""}`
          : `${it.text}${it.url ? ` ${it.url}` : ""}`;
    const missing = addedNumbers(claim, ...context, ...texts);
    const needsSource = FACT_PARTS.has(it.part) || (it.part === "questions" && Boolean(it.answer?.trim()));
    parts[it.part].push({
      key: it.key,
      part: it.part,
      by: "kairo",
      text: it.text,
      ...(it.answer !== void 0 ? { answer: it.answer } : {}),
      ...(it.url ? { url: it.url } : {}),
      ...(it.say !== void 0 ? { say: it.say } : {}),
      ...(it.why !== void 0 ? { why: it.why } : {}),
      sources: shown,
      toConfirm: (needsSource && shown.length === 0) || missing.length > 0,
      missing,
    });
  }
  const children = lines.filter((l) => l.parentId === line.id);
  for (const url of urlsIn([line.text, ...children.map((c) => c.text)].join("\n"))) {
    const key = `cv:${url.toLowerCase()}`;
    if (seen.has(key) || parts.links.some((l) => l.url && l.url.replace(/\/$/, "").toLowerCase() === url.replace(/\/$/, "").toLowerCase()))
      continue;
    parts.links.push({
      key,
      part: "links",
      by: "cv",
      text: url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, ""),
      url,
      sources: [],
      toConfirm: false,
      missing: [],
    });
  }
  const all = FICHE_PARTS.flatMap((p) => parts[p]);
  return { parts, count: all.length, toConfirm: all.filter((x) => x.toConfirm).length };
}
var OPENERS = {
  experience: "Raconte-moi ce poste comme à un recruteur : l'équipe, ce qu'on t'a confié, et ce que tu as fait, toi.",
  bullet: "Sur cette ligne : qu'as-tu fait exactement, toi, et comment as-tu mesuré le résultat ?",
  project: "Ce projet en deux phrases : pourquoi l'as-tu lancé, et qu'as-tu construit toi-même ?",
  education: "Qu'est-ce que tu retiens de cette formation pour les postes que tu vises : un cours, un projet, une difficulté ?",
  skills: "Pour chaque outil de cette ligne : où l'as-tu vraiment utilisé, et pour faire quoi ?",
  activity: "Qu'as-tu fait dans cette activité, concrètement, et qu'est-ce que ça dit de toi à un recruteur ?",
};
var openerFor = (kind) => OPENERS[kind];

// ../app/src/lib/cv/adapt.ts
var JUDGES = ["ats", "recruiter", "manager"];
var SEVERITIES = ["blocking", "important", "minor"];
var KINDS = /* @__PURE__ */ new Set(["education", "experience", "bullet", "project", "skills", "activity"]);
var isObj3 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var str3 = (v) => (typeof v === "string" ? v : "");
var strOrNull = (v) => (typeof v === "string" && v ? v : null);
var strings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
var STATUSES = /* @__PURE__ */ new Set(["queued", "done", "quota", "cap", "closed", "error"]);
var JUDGE_SET = /* @__PURE__ */ new Set(["ats", "recruiter", "manager", "request"]);
var WHY = /* @__PURE__ */ new Set(["number", "skill", "link", "grade", "move", "contact"]);
function parseCorrection(v) {
  if (!isObj3(v)) return null;
  if (v.action === "remove") return { action: "remove" };
  if (v.action === "move") {
    const before = strOrNull(v.before);
    const after = strOrNull(v.after);
    if (!before === !after) return null;
    return { action: "move", before, after, scope: v.scope === "section" ? "section" : "line" };
  }
  if ((v.action === "rewrite" || v.action === "clarify") && str3(v.text).trim()) {
    const from = isObj3(v.from) ? Object.fromEntries(Object.entries(v.from).filter((e) => typeof e[1] === "string")) : {};
    return { action: v.action, text: str3(v.text).trim().slice(0, 2e3), unsourced: strings(v.unsourced), from };
  }
  return null;
}
function parseObjection(v) {
  if (!isObj3(v) || !str3(v.id)) return null;
  const judges = strings(v.judges).filter((j) => JUDGE_SET.has(j));
  const reasons = (Array.isArray(v.reasons) ? v.reasons : [])
    .filter(isObj3)
    .map((r) => ({ judge: str3(r.judge), reason: str3(r.reason), ...(SEVERITIES.includes(r.severity) ? { severity: r.severity } : {}) }))
    .filter((r) => JUDGE_SET.has(r.judge) && r.reason);
  const request = judges.includes("request");
  const severity = request ? null : SEVERITIES.includes(v.severity) ? v.severity : "minor";
  const dropped = isObj3(v.dropped) && WHY.has(v.dropped.why) ? { why: v.dropped.why, terms: strings(v.dropped.terms) } : void 0;
  return {
    id: str3(v.id),
    line: strOrNull(v.line),
    severity,
    judges,
    reasons,
    correction: parseCorrection(v.correction),
    ...(dropped ? { dropped } : {}),
  };
}
var objections = (v) => (Array.isArray(v) ? v.map(parseObjection).filter((o) => o !== null) : []);
function parseDecisions(v) {
  if (!isObj3(v)) return {};
  const out = {};
  for (const [id, d] of Object.entries(v)) {
    if (!isObj3(d) || !["keep", "dismiss", "edit"].includes(str3(d.choice))) continue;
    const decision = { choice: d.choice };
    if (typeof d.text === "string") decision.text = d.text.slice(0, 2e3);
    if (d.confirmed === true) decision.confirmed = true;
    if (typeof d.replacedBy === "string") decision.replacedBy = d.replacedBy;
    out[id] = decision;
  }
  return out;
}
function parseBase(v) {
  if (!Array.isArray(v)) return [];
  return v
    .filter(isObj3)
    .filter((r) => typeof r.id === "string" && typeof r.text === "string" && KINDS.has(r.kind))
    .map((r) => ({
      id: r.id,
      position: Number(r.position) || 0,
      kind: r.kind,
      section: strOrNull(r.section),
      parentId: strOrNull(r.parent_id),
      text: r.text,
    }))
    .sort((a, b) => a.position - b.position);
}
function parseHeader(v) {
  if (!isObj3(v)) return { name: "", contacts: [] };
  return {
    name: str3(v.name).slice(0, 120),
    contacts: strings(v.contacts)
      .map((c) => c.slice(0, 120))
      .slice(0, 8),
  };
}
function parseTargets(v) {
  if (!isObj3(v)) return { headline: "", keywords: [], companies: [] };
  return {
    headline: str3(v.headline).slice(0, 200),
    keywords: strings(v.keywords).slice(0, 30),
    companies: (Array.isArray(v.companies) ? v.companies : [])
      .filter(isObj3)
      .filter((c) => str3(c.company).trim())
      .map((c) => ({ company: str3(c.company).slice(0, 120), tier: c.tier === 1 ? 1 : 2 }))
      .slice(0, 60),
  };
}
function parseVerdicts(v) {
  if (!isObj3(v)) return {};
  return Object.fromEntries(JUDGES.filter((j) => typeof v[j] === "string" && v[j].trim()).map((j) => [j, v[j].slice(0, 240)]));
}
function parseBattle(v) {
  return (Array.isArray(v) ? v : [])
    .filter(isObj3)
    .filter((b) => str3(b.id))
    .map((b) => ({
      id: str3(b.id),
      scope: b.scope === "everywhere" || b.scope === "here" ? b.scope : null,
      why: str3(b.why).slice(0, 300),
    }))
    .slice(0, 6);
}
function parseAdaptation(row) {
  const status = (s) => (STATUSES.has(s) ? s : null);
  return {
    id: str3(row.id),
    opportunityId: str3(row.opportunity_id),
    scope: row.scope === "base" ? "base" : "offer",
    targets: parseTargets(row.targets),
    verdicts: parseVerdicts(row.verdicts),
    battle: parseBattle(row.battle),
    appliedAt: strOrNull(row.applied_at),
    base: parseBase(row.base),
    baseAt: strOrNull(row.base_at),
    juryStatus: status(row.jury_status),
    juryAt: strOrNull(row.jury_at),
    juryRetryAt: strOrNull(row.jury_retry_at),
    objections: objections(row.objections),
    request: str3(row.request),
    requestStatus: status(row.request_status),
    requestCount: Number(row.request_count) || 0,
    requestCorrections: objections(row.request_corrections),
    decisions: parseDecisions(row.decisions),
    manual: (Array.isArray(row.manual) ? row.manual : [])
      .filter(isObj3)
      .map((m) => ({ id: str3(m.id), line: str3(m.line), correction: parseCorrection(m.correction) }))
      .filter((m) => Boolean(m.id && m.line && m.correction)),
    header: parseHeader(row.header),
    pdfAt: strOrNull(row.pdf_at),
    pdfDigest: strOrNull(row.pdf_digest),
  };
}
var isText = (c) => c?.action === "rewrite" || c?.action === "clarify";
var foldWord = (s) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
function stillUnsourced(objection, text) {
  const c = objection.correction;
  if (!isText(c)) return [];
  const folded = foldWord(text);
  return c.unsourced.filter((w) => {
    const word = foldWord(w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^\\p{L}\\p{N}])${word}(?=$|[^\\p{L}\\p{N}])`, "u").test(folded);
  });
}
var needsConfirm = (o) => isText(o.correction) && o.correction.unsourced.length > 0;
function readyToKeep(objection, decision) {
  if (!decision || decision.choice === "dismiss") return false;
  if (decision.choice === "edit") {
    const text = decision.text?.trim() ?? "";
    return Boolean(text) && objection.line !== null && (stillUnsourced(objection, text).length === 0 || decision.confirmed === true);
  }
  if (!objection.correction) return false;
  return !needsConfirm(objection) || decision.confirmed === true;
}
var isDecided = (o, d) => Boolean(d) && (d.choice !== "keep" || readyToKeep(o, d));
var gestureOfCorrection = (c) => (isText(c) ? "text" : (c?.action ?? null));
function gestureOf(o, d) {
  return d?.choice === "edit" ? "text" : gestureOfCorrection(o.correction);
}
function clash(a, b) {
  if (!a || !b) return false;
  return a === b ? a !== "remove" : a === "remove" || b === "remove";
}
function decide(decisions, all, id, decision) {
  const next = { ...decisions, [id]: decision };
  const target = all.find((o) => o.id === id);
  if (!target?.line || decision.choice === "dismiss") return next;
  const mine = gestureOf(target, decision);
  for (const other of all) {
    if (other.id === id || other.line !== target.line) continue;
    const d = next[other.id];
    if (d && d.choice !== "dismiss" && clash(mine, gestureOf(other, d))) next[other.id] = { choice: "dismiss", replacedBy: id };
  }
  return next;
}
function settle(decisions, all, members, id, decision) {
  const next = decide(decisions, all, id, decision);
  const chosen = members.find((m) => m.id === id);
  if (!chosen) return next;
  const mine = gestureOf(chosen, decision);
  for (const m of members) if (m.id !== id && !next[m.id] && clash(mine, gestureOf(m))) next[m.id] = { choice: "dismiss", replacedBy: id };
  return next;
}
function undecide(decisions, id) {
  return Object.fromEntries(Object.entries(decisions).filter(([k, d]) => k !== id && d.replacedBy !== id));
}
function dropClashingManual(manual, target, d) {
  if (!target?.line || d.choice === "dismiss") return manual;
  const mine = gestureOf(target, d);
  return manual.filter((m) => m.line !== target.line || !clash(mine, gestureOfCorrection(m.correction)));
}
function choose(c, all, id, d) {
  if (!d) return { decisions: undecide(c.decisions, id), manual: c.manual };
  return {
    decisions: decide(c.decisions, all, id, d),
    manual: dropClashingManual(
      c.manual,
      all.find((o) => o.id === id),
      d,
    ),
  };
}
function chooseInConflict(c, all, members, id, d) {
  return {
    decisions: settle(c.decisions, all, members, id, d),
    manual: dropClashingManual(
      c.manual,
      all.find((o) => o.id === id),
      d,
    ),
  };
}
function effectiveCorrections(a) {
  const out = [];
  for (const o of [...a.objections, ...a.requestCorrections]) {
    const d = a.decisions[o.id];
    if (!o.line || !readyToKeep(o, d)) continue;
    if (d.choice === "edit") {
      out.push({ line: o.line, correction: { action: "rewrite", text: d.text.trim(), unsourced: [], from: {} } });
    } else if (o.correction) {
      out.push({ line: o.line, correction: o.correction });
    }
  }
  for (const m of a.manual) out.push({ line: m.line, correction: m.correction });
  return out;
}
function sectionsOf(lines) {
  const sections = [];
  const blockOf = /* @__PURE__ */ new Map();
  for (const raw of lines) {
    const line = { change: null, ...raw };
    let section = sections.find((s) => s.title === line.section);
    if (line.kind === "bullet") {
      const block2 = (line.parentId && blockOf.get(line.parentId)) || section?.blocks.at(-1) || sections.at(-1)?.blocks.at(-1);
      if (block2) {
        block2.bullets.push(line);
        continue;
      }
    }
    if (!section) {
      section = { title: line.section, blocks: [] };
      sections.push(section);
    }
    const block = { head: line, bullets: [] };
    section.blocks.push(block);
    blockOf.set(line.id, block);
  }
  return sections;
}
function place(list2, item, anchor, after) {
  const rest = list2.filter((x) => x !== item);
  const at = rest.indexOf(anchor);
  if (at < 0) return list2;
  rest.splice(after ? at + 1 : at, 0, item);
  return rest;
}
function adaptedVersion(base, applied) {
  const removed = new Set(applied.filter((a) => a.correction.action === "remove").map((a) => a.line));
  const texts = /* @__PURE__ */ new Map();
  for (const a of applied)
    if (a.correction.action === "rewrite" || a.correction.action === "clarify")
      texts.set(a.line, { text: a.correction.text, action: a.correction.action });
  const kept = base
    .filter((l) => !removed.has(l.id) && !(l.parentId && removed.has(l.parentId)))
    .map((l) => {
      const t = texts.get(l.id);
      return { ...l, text: t?.text ?? l.text, change: t?.action ?? null };
    });
  let sections = sectionsOf(kept);
  const moved = /* @__PURE__ */ new Set();
  for (const a of applied) {
    const c = a.correction;
    if (c.action !== "move") continue;
    const anchorId = c.before ?? c.after;
    const after = c.before === null;
    const sectionOf = (id) => sections.find((s) => s.blocks.some((b) => b.head.id === id || b.bullets.some((x) => x.id === id)));
    const from = sectionOf(a.line);
    const to = anchorId ? sectionOf(anchorId) : void 0;
    if (!from || !to) continue;
    if (c.scope === "section") {
      if (from !== to) sections = place(sections, from, to, after);
      moved.add(a.line);
      continue;
    }
    const block = from.blocks.find((b) => b.head.id === a.line);
    const anchorBlock = to.blocks.find((b) => b.head.id === anchorId);
    if (block && anchorBlock && from === to) {
      from.blocks = place(from.blocks, block, anchorBlock, after);
      moved.add(a.line);
      continue;
    }
    const parent = from.blocks.find((b) => b.bullets.some((x) => x.id === a.line));
    const bullet = parent?.bullets.find((x) => x.id === a.line);
    const anchorBullet = parent?.bullets.find((x) => x.id === anchorId);
    if (parent && bullet && anchorBullet) {
      parent.bullets = place(parent.bullets, bullet, anchorBullet, after);
      moved.add(a.line);
    }
  }
  const flat = sections.flatMap((s) => s.blocks.flatMap((b) => [b.head, ...b.bullets]));
  return flat.map((l, position) => ({ ...l, position, change: l.change ?? (moved.has(l.id) ? "move" : null) }));
}
function trayOf(o) {
  if (!o.correction || !o.line) return "none";
  return needsConfirm(o) ? "confirm" : "decide";
}
function conflictsOf(objections2) {
  const out = /* @__PURE__ */ new Map();
  const judged = objections2.filter((o) => o.line && o.correction && !o.judges.includes("request"));
  for (const o of judged) {
    const rivals = judged.filter(
      (x) => x !== o && x.line === o.line && clash(gestureOf(o), gestureOf(x)) && !x.judges.some((j) => o.judges.includes(j)),
    );
    if (rivals.length === 0) continue;
    const members = out.get(o.line) ?? [];
    if (!members.includes(o)) members.push(o);
    out.set(o.line, members);
  }
  for (const [line, members] of out)
    out.set(
      line,
      judged.filter((o) => members.includes(o)),
    );
  return out;
}
function verdictsOf(a) {
  const all = [...a.objections, ...a.requestCorrections];
  const judges = [...JUDGES, ...(a.requestCorrections.length ? ["request"] : [])];
  return judges.map((judge) => {
    const mine = all.filter((o) => o.judges.includes(judge));
    const own = mine.map((o) => o.reasons.find((r) => r.judge === judge)?.severity ?? o.severity);
    const worst = SEVERITIES.find((s) => own.includes(s)) ?? null;
    const decidable = mine.filter((o) => trayOf(o) !== "none");
    const decided = decidable.filter((o) => isDecided(o, a.decisions[o.id])).length;
    return { judge, said: a.verdicts?.[judge] ?? null, worst, total: mine.length, open: decidable.length - decided, decided };
  });
}
function battleOf(a) {
  const all = [...a.objections, ...a.requestCorrections];
  return a.battle.flatMap((b) => {
    const objection = all.find((o) => o.id === b.id);
    return objection ? [{ objection, scope: b.scope, why: b.why, decided: isDecided(objection, a.decisions[objection.id]) }] : [];
  });
}
function targetsSummary(t) {
  return [
    t.headline.trim(),
    t.keywords.slice(0, 4).join(", "),
    t.companies
      .slice(0, 5)
      .map((c) => c.company)
      .join(", "),
  ]
    .filter(Boolean)
    .join(" · ");
}
function basePlan(a) {
  const version = adaptedVersion(a.base, effectiveCorrections(a));
  const kept = new Set(version.map((l) => l.id));
  const out = a.base.filter((l) => !kept.has(l.id));
  const places = a.base
    .filter((l) => kept.has(l.id))
    .map((l) => l.position)
    .sort((x, y) => x - y);
  return [
    ...version.map((l, i) => ({ id: l.id, position: places[i] ?? l.position, text: l.text, removed: false })),
    ...out.map((l) => ({ id: l.id, position: l.position, text: l.text, removed: true })),
  ];
}
function changedLines(a) {
  const before = new Map(a.base.map((l) => [l.id, l]));
  return basePlan(a).filter((p) => {
    const b = before.get(p.id);
    return !b || p.removed || p.text !== b.text || p.position !== b.position;
  });
}
function revertMessage(restored, kept) {
  const s = (n) => (n > 1 ? "s" : "");
  if (!restored && !kept) return "Ton CV est revenu à l'avant.";
  if (!restored)
    return kept > 1
      ? `Rien à reprendre : les ${kept} lignes que tu as changées depuis sont gardées.`
      : "Rien à reprendre : la ligne que tu as changée depuis est gardée.";
  const back = `Ton CV est revenu à l'avant : ${restored} ligne${s(restored)} reprise${s(restored)}`;
  return kept ? `${back} ; ${kept} que tu as changée${s(kept)} depuis ${kept > 1 ? "sont gardées" : "est gardée"}.` : `${back}.`;
}
function progressOf(a) {
  const open = [...a.objections, ...a.requestCorrections].filter((o) => trayOf(o) !== "none");
  return { decided: open.filter((o) => isDecided(o, a.decisions[o.id])).length, total: open.length };
}
function panelItems(all, conflicts) {
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const o of all) {
    if (seen.has(o.id)) continue;
    const group = o.line ? conflicts.get(o.line) : void 0;
    const members = group?.includes(o) ? group : [o];
    members.forEach((m) => seen.add(m.id));
    out.push({ key: members.map((m) => m.id).join("+"), line: o.line, members, conflict: members.length > 1 });
  }
  return out;
}
function digestOf(version, header) {
  const text = JSON.stringify([header.name, header.contacts, version.map((l) => [l.kind, l.section, l.parentId, l.text])]);
  let h1 = 2166136261;
  let h2 = 16777619;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = Math.imul(h2 ^ c, 1540483477) >>> 0;
  }
  return `${h1.toString(36)}${h2.toString(36)}`;
}

// ../app/src/lib/cv/pdf.ts
import { PDFDocument, PDFName, PDFString, rgb, StandardFonts } from "pdf-lib";

// ../app/src/lib/cv/entry.ts
var MONTH = /\b(?:jan|feb|fév|fev|mar|apr|avr|may|mai|jun|juin|jul|juil|aug|aoû|aou|sep|sept|oct|nov|dec|déc)[a-zé]*\.?\b/i;
var YEAR = /\b(?:19|20)\d\d\b/;
var DATEISH = (s) => YEAR.test(s) || /\b(?:present|aujourd'hui|now|en cours|ongoing)\b/i.test(s) || (MONTH.test(s) && s.length <= 30);
var LINKISH = (s) =>
  (urlsIn(s).length > 0 && s.split(/\s+/).length <= 2) || /^(?:github|gitlab|linkedin|website|site|demo|paper)$/i.test(s.trim());
function entryParts(text) {
  const segments = text.split(" · ");
  const right = [];
  while (segments.length > 1) {
    const last = segments[segments.length - 1].trim();
    if (!(DATEISH(last) || LINKISH(last))) break;
    right.unshift(last);
    segments.pop();
  }
  const place2 = segments.length > 1 ? segments[segments.length - 1].trim() : "";
  if (right.length && DATEISH(right[0]) && place2 && place2.length <= 20 && !/[,;()]/.test(place2)) {
    right.unshift(place2);
    segments.pop();
  }
  const left = segments.join(" · ");
  const label = /^([^,;(—·]{2,40}:)\s/.exec(left);
  if (label) return { bold: label[1], rest: left.slice(label[1].length), right: right.join(" · ") };
  const cuts = [left.indexOf(", "), left.indexOf(" — "), left.indexOf(" ("), left.indexOf("; "), left.indexOf(" · ")].filter((i) => i > 0);
  if (cuts.length === 0) return { bold: left, rest: "", right: right.join(" · ") };
  const at = Math.min(...cuts);
  const end = left[at] === "," || left[at] === ";" ? at + 1 : at;
  return { bold: left.slice(0, end), rest: left.slice(end), right: right.join(" · ") };
}
function entryLines(text) {
  const [first, ...more] = text.split("\n");
  if (more.length === 0) return { first, second: "" };
  return /^\p{Ll}/u.test(more[0].trim()) ? { first: `${first} ${more.join(" ")}`, second: "" } : { first, second: more.join(" ") };
}

// ../app/src/lib/cv/pdf.ts
var TooLong = class extends Error {
  constructor(overflowLines) {
    super(`Le CV adapté dépasse une page d'environ ${overflowLines} ligne${overflowLines > 1 ? "s" : ""}.`);
    this.overflowLines = overflowLines;
  }
};
var SUBSTITUTES = {
  "→": "->",
  "←": "<-",
  "⇒": "=>",
  "≈": "~",
  "≥": ">=",
  "≤": "<=",
  "−": "-",
  "‑": "-",
  "‐": "-",
  "✓": "",
  "✔": "",
  "★": "*",
  " ": " ",
  " ": " ",
  " ": " ",
  "	": " ",
};
function writable(text, supported) {
  let out = "";
  for (const ch of text) {
    const code = ch.codePointAt(0);
    if (supported.has(code)) {
      out += ch;
      continue;
    }
    if (ch in SUBSTITUTES) {
      out += SUBSTITUTES[ch];
      continue;
    }
    const base = ch.normalize("NFD").replace(/[̀-ͯ]/g, "");
    out += [...base].every((c) => supported.has(c.codePointAt(0))) && base ? base : "?";
  }
  return out;
}
var MM = 72 / 25.4;
var PAGE = { w: 595.28, h: 841.89 };
var X0 = 12 * MM;
var WIDTH = PAGE.w - 2 * X0;
var TOP = PAGE.h - (9 * MM + 6);
var BOTTOM = 5 * MM + 6;
var SCALES = [1, 0.97, 0.94, 0.91, 0.88];
var Layout = class {
  constructor(f, k) {
    this.f = f;
    this.k = k;
    this.ops = [];
    this.height = 0;
  }
  style(size, leading) {
    return { size: size * this.k, leading: leading * this.k };
  }
  space(pt) {
    this.height += pt * this.k;
  }
  /** Coupe des morceaux de texte (polices mêlées) en lignes de `width` au plus. */
  wrap(runs, size, width) {
    const words = [];
    for (const run of runs) for (const part of run.text.split(/(?<= )/)) if (part) words.push({ text: part, font: run.font });
    const lines = [[]];
    let used = 0;
    for (const w of words) {
      const wWidth = w.font.widthOfTextAtSize(w.text, size);
      const trimmed = w.font.widthOfTextAtSize(w.text.trimEnd(), size);
      if (used + trimmed > width && lines.at(-1).length > 0) {
        lines.push([]);
        used = 0;
        if (!w.text.trim()) continue;
      }
      lines.at(-1).push(w);
      used += wWidth;
    }
    return lines.map((l) => mergeRuns(l));
  }
  paragraph(runs, st, x, width, opts = {}) {
    const lines = this.wrap(runs, st.size, width);
    lines.forEach((line, i) => {
      this.height += i === 0 && opts.firstDy !== void 0 ? opts.firstDy : st.leading;
      this.ops.push({ kind: "text", x, dy: this.height, runs: line, size: st.size, align: opts.align, width });
    });
    return lines.length;
  }
};
function mergeRuns(runs) {
  const out = [];
  for (const r of runs) {
    const last = out.at(-1);
    if (last && last.font === r.font) last.text += r.text;
    else out.push({ ...r });
  }
  if (out.length) out[out.length - 1].text = out[out.length - 1].text.trimEnd();
  return out;
}
function layout(version, header, f, k, clean) {
  const L = new Layout(f, k);
  const name = L.style(17, 19);
  const contact = L.style(9.6, 12);
  const sec = L.style(10.8, 12.5);
  const entry = L.style(9.6, 11);
  const ital = L.style(9.4, 10.6);
  const body = L.style(9.3, 10.6);
  const indent = 21 * k;
  if (header.name.trim()) L.paragraph([{ text: clean(header.name.trim()), font: f.bold }], name, X0, WIDTH, { align: "center" });
  const contacts = header.contacts.map((c) => c.trim()).filter(Boolean);
  if (contacts.length) L.paragraph([{ text: clean(contacts.join(" · ")), font: f.regular }], contact, X0, WIDTH, { align: "center" });
  for (const section of sectionsOf(version)) {
    L.space(2.6);
    if (section.title) L.paragraph([{ text: clean(section.title.toUpperCase()), font: f.bold }], sec, X0, WIDTH);
    L.space(0.5 + 0.6 / k);
    L.ops.push({ kind: "rule", dy: L.height });
    L.space(1.8);
    for (const block of section.blocks) {
      const head = block.head;
      const { first: joined, second } = entryLines(head.text);
      if (head.kind === "skills") {
        const parts = entryParts(joined);
        L.paragraph(
          [
            { text: clean(parts.bold), font: f.bold },
            { text: clean(parts.rest + (parts.right ? ` · ${parts.right}` : "")), font: f.regular },
          ],
          body,
          X0,
          WIDTH,
        );
      } else {
        const parts = entryParts(joined);
        const right = clean(parts.right);
        const rightWidth = right ? f.regular.widthOfTextAtSize(right, entry.size) + 8 : 0;
        L.space(0.9);
        const top = L.height + entry.leading;
        L.paragraph(
          [
            { text: clean(parts.bold), font: f.bold },
            { text: clean(parts.rest), font: f.regular },
          ],
          entry,
          X0,
          WIDTH - rightWidth,
        );
        if (right) {
          const link = urlsIn(right)[0];
          L.ops.push({
            kind: "text",
            x: X0,
            dy: top,
            runs: [{ text: right, font: f.regular }],
            size: entry.size,
            align: "right",
            width: WIDTH,
            link,
          });
        }
        if (second) L.paragraph([{ text: clean(second), font: f.italic }], ital, X0, WIDTH);
      }
      for (const bullet of block.bullets) {
        const n = L.paragraph([{ text: clean(bullet.text.replace(/\s*\n\s*/g, " ")), font: f.regular }], body, X0 + indent, WIDTH - indent);
        const op = L.ops[L.ops.length - n];
        if (op.kind === "text")
          L.ops.push({ kind: "text", x: X0 + 8 * k, dy: op.dy, runs: [{ text: "•", font: f.regular }], size: body.size });
      }
    }
  }
  return L;
}
function draw(page, doc, ops) {
  for (const op of ops) {
    const y = TOP - op.dy;
    if (op.kind === "rule") {
      page.drawLine({ start: { x: X0, y }, end: { x: X0 + WIDTH, y }, thickness: 0.6, color: rgb(0, 0, 0) });
      continue;
    }
    const total = op.runs.reduce((w, r) => w + r.font.widthOfTextAtSize(r.text, op.size), 0);
    let x =
      op.align === "center" ? op.x + ((op.width ?? WIDTH) - total) / 2 : op.align === "right" ? op.x + (op.width ?? WIDTH) - total : op.x;
    const startX = x;
    for (const r of op.runs) {
      page.drawText(r.text, { x, y, size: op.size, font: r.font, color: rgb(0, 0, 0) });
      x += r.font.widthOfTextAtSize(r.text, op.size);
    }
    if (op.link) {
      const annot = doc.context.register(
        doc.context.obj({
          Type: "Annot",
          Subtype: "Link",
          Rect: [startX, y - 2, startX + total, y + op.size],
          Border: [0, 0, 0],
          A: { Type: "Action", S: "URI", URI: PDFString.of(op.link) },
        }),
      );
      page.node.addAnnot(annot);
    }
  }
}
async function composePdf(version, header) {
  const doc = await PDFDocument.create();
  doc.setTitle(header.name.trim() ? `${header.name.trim()} — CV` : "CV");
  doc.setAuthor(header.name.trim());
  doc.setProducer("Kairo");
  doc.setCreator("Kairo");
  const fonts = {
    regular: await doc.embedFont(StandardFonts.TimesRoman),
    bold: await doc.embedFont(StandardFonts.TimesRomanBold),
    italic: await doc.embedFont(StandardFonts.TimesRomanItalic),
  };
  const supported = new Set(fonts.regular.getCharacterSet());
  const clean = (s) => writable(s, supported);
  const room = TOP - BOTTOM;
  let last = null;
  for (const k of SCALES) {
    last = layout(version, header, fonts, k, clean);
    if (last.height <= room) break;
  }
  if (!last || last.height > room) throw new TooLong(Math.ceil((last.height - room) / (10.6 * SCALES.at(-1))));
  const page = doc.addPage([PAGE.w, PAGE.h]);
  draw(page, doc, last.ops);
  page.node.set(PDFName.of("Tabs"), PDFName.of("S"));
  return doc.save();
}

export {
  adaptedVersion,
  basePlan,
  battleOf,
  changedLines,
  choose,
  chooseInConflict,
  composePdf,
  conflictsOf,
  digestOf,
  effectiveCorrections,
  FICHE_PARTS,
  ficheView,
  firstLine,
  isDecided,
  isText,
  JUDGES,
  MATERIAL_LABEL,
  needsConfirm,
  openerFor,
  PART_LABEL,
  panelItems,
  parseAdaptation,
  parseChatFiche,
  parseMessages,
  parseSheet,
  progressOf,
  revertMessage,
  SEVERITIES,
  TooLong,
  targetsSummary,
  trayOf,
  verdictsOf,
};
