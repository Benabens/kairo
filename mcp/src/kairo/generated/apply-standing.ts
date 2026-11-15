// Généré par `npm run sync:standing` depuis app/src/lib/apply-standing.ts (et ce qu'il importe). Ne pas éditer.
// biome-ignore-all lint: code de l'app regroupé par esbuild, relu et testé à la source (app/src/lib/).
// Empreinte du regroupement : b78fe5e30dc7d04c62970d7ad5c4a33dab36032b16095823ac60f32baf031fb8
// @ts-nocheck — typé par la façade src/kairo/file.ts.

// ../app/src/lib/ats.ts
var PLATFORM_LABELS = {
  greenhouse: "Greenhouse",
  lever: "Lever",
  ashby: "Ashby",
  workday: "Workday",
  smartrecruiters: "SmartRecruiters",
  generic: "Site de l'employeur",
  amazon: "Amazon",
  apple: "Apple",
  eightfold: "Eightfold",
  icims: "iCIMS",
  oracle: "Oracle",
  successfactors: "SuccessFactors",
  teamtailor: "Teamtailor",
  workable: "Workable",
  personio: "Personio",
  taleo: "Taleo",
};
var UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
var SLUG = "[a-z0-9][a-z0-9_-]{0,63}";
var LEVER_PATH = new RegExp(`^/(${SLUG})/(${UUID})(?:/(apply|thanks))?/?$`, "i");
var LEVER_REF = new RegExp(`^lever:(${SLUG})/(${UUID})$`);
var ASHBY_ORG = "[a-z0-9][a-z0-9._-]{0,63}";
var ASHBY_PATH = new RegExp(`^/(${ASHBY_ORG})/(${UUID})(?:/(application))?/?$`, "i");
var ASHBY_REF = new RegExp(`^ashby:(${ASHBY_ORG})/(${UUID})$`);
var SOURCE_PLATFORMS = new Set(Object.keys(PLATFORM_LABELS).filter((p) => p !== "generic"));

// ../app/src/lib/reseau/phone.ts
var DIAL = { CH: "41", FR: "33", GB: "44", DE: "49", IT: "39", US: "1" };
var DIAL_ENTRIES = Object.entries(DIAL).sort((a, b) => b[1].length - a[1].length);

// ../app/src/lib/reseau/types.ts
var RELATION_KINDS = ["current", "intern", "past", "knows_someone"];
var ORG_KINDS = ["entreprise", "école", "club", "event"];
var FACT_KINDS = ["topic", "info", "preference", "family", "joke", "event_mentioned"];

// ../app/src/lib/reseau/capture.ts
var EXTRACTION_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    is_existing_contact: { type: "boolean" },
    matched_slug: { type: ["string", "null"] },
    is_interaction: { type: "boolean" },
    summary_clean: { type: "string" },
    first_name: { type: ["string", "null"] },
    last_name: { type: ["string", "null"] },
    descriptor: { type: ["string", "null"] },
    title: { type: ["string", "null"] },
    phone: { type: ["string", "null"] },
    phone_country_hint: { type: ["string", "null"] },
    email: { type: ["string", "null"] },
    met_context: { type: ["string", "null"] },
    birthday: { type: ["string", "null"] },
    city: { type: ["string", "null"] },
    organizations: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          name: { type: "string" },
          kind: { type: "string", enum: ORG_KINDS },
          relation: { type: ["string", "null"], enum: [...RELATION_KINDS, null] },
          role: { type: ["string", "null"] },
          start: { type: ["string", "null"] },
          end: { type: ["string", "null"] },
          new_position: { type: "boolean" },
          quote: { type: ["string", "null"] },
        },
        required: ["name", "kind", "relation", "role", "start", "end", "new_position", "quote"],
      },
    },
    facts: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: { kind: { type: "string", enum: FACT_KINDS }, content: { type: "string" } },
        required: ["kind", "content"],
      },
    },
    events: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          content: { type: "string" },
          date: { type: ["string", "null"] },
          reminder: { type: ["string", "null"] },
        },
        required: ["content", "date", "reminder"],
      },
    },
    suggested_tags: { type: "array", items: { type: "string" } },
  },
  required: [
    "is_existing_contact",
    "matched_slug",
    "is_interaction",
    "summary_clean",
    "first_name",
    "last_name",
    "descriptor",
    "title",
    "phone",
    "phone_country_hint",
    "email",
    "met_context",
    "birthday",
    "city",
    "organizations",
    "facts",
    "events",
    "suggested_tags",
  ],
};
var ORG_RE = new RegExp(
  String.raw`(stage\s+)?chez\s+(\p{Lu}[\p{L}\p{N}&'’. -]{1,40}?)(?=[,.;!\n]|\s+(?:en|depuis|pendant|il|elle|et)\b|$)`,
  "u",
);

// ../app/src/lib/company-history.ts
var WAIT = /^P(\d{1,3})([DWMY])$/;
var SHORT = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });
function numericDay(d, today) {
  const [y, m, day] = d.slice(0, 10).split("-");
  return y === today.slice(0, 4) ? `${day}/${m}` : `${day}/${m}/${y}`;
}
function waitWords(wait) {
  const m = WAIT.exec(wait);
  if (!m) return wait;
  const n = Number(m[1]);
  const unit = { D: n > 1 ? "jours" : "jour", W: n > 1 ? "semaines" : "semaine", M: "mois", Y: n > 1 ? "ans" : "an" }[m[2]];
  return `${n} ${unit}`;
}

// ../app/src/lib/apply-standing.ts
var str = (v) => (typeof v === "string" && v.trim() !== "" ? v : null);
var int = (v) => (typeof v === "number" && Number.isInteger(v) ? v : null);
var FLAG_KINDS = /* @__PURE__ */ new Set(["forbidden", "limit", "wait"]);
var SOURCES = /* @__PURE__ */ new Set(["posting", "careers", "person"]);
function parseApplyStanding(raw) {
  if (!raw || typeof raw !== "object") return null;
  const r = raw;
  const ac = r.appliedCompany;
  const fl = r.flag;
  const ap = r.apply ?? {};
  const kind = str(fl?.kind);
  const source = str(fl?.source);
  const flag =
    fl && kind && FLAG_KINDS.has(kind) && source && SOURCES.has(source) && (str(fl.quote) || source === "person")
      ? {
          kind,
          count: int(fl.count),
          max: int(fl.max),
          until: str(fl.until),
          months: int(fl.months),
          quote: str(fl.quote),
          url: str(fl.url),
          source,
        }
      : null;
  const via = str(ap.via);
  return {
    appliedCompany:
      ac && int(ac.count)
        ? { count: int(ac.count), lastOn: str(ac.lastOn), lastStep: str(ac.lastStep) ?? "sent", lastTitle: str(ac.lastTitle) ?? "" }
        : null,
    flag,
    apply: {
      url: str(ap.url),
      via: via === "direct" || via === "catalogue" ? via : null,
      platform: str(ap.platform),
      accountRequired: ap.accountRequired === true,
    },
    badges: {
      visaRequired: r.badges?.visaRequired === true,
      videoRequired: r.badges?.videoRequired === true,
    },
  };
}
function parseStandingMap(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out = {};
  for (const [id, value] of Object.entries(raw)) {
    const parsed = parseApplyStanding(value);
    if (parsed) out[id] = parsed;
  }
  return out;
}
var STEP_WORDS = {
  sent: "envoyée",
  followed_up: "relancée",
  replied: "réponse reçue",
  oa: "test en attente",
  oa_done: "test passé",
  phone_screen: "appel de présélection",
  tech_interview: "entretien",
  final_round: "dernier tour",
  offer: "offre reçue",
  rejected: "refus",
  ghosted: "sans nouvelles",
};
var PLATFORM_NAMES = {
  amazon: "Amazon",
  workday: "Workday",
  oracle: "Oracle",
  eightfold: "Eightfold",
  icims: "iCIMS",
  taleo: "Taleo",
};
function inboxMarkOf(s, company, today) {
  const firm = company.trim().replace(/\s+/g, " ") || "cette firme";
  const a = s.appliedCompany;
  const applied = a
    ? `Déjà candidaté chez ${firm} (${[String(a.count), a.lastOn ? numericDay(a.lastOn, today) : null, STEP_WORDS[a.lastStep] ?? null].filter(Boolean).join(", ")})`
    : null;
  let flag = null;
  const f = s.flag;
  if (f) {
    const from = f.source === "person" ? "Délai noté par toi" : f.source === "careers" ? "Page de la firme" : "Annonce de la firme";
    const quote = f.quote?.trim().replace(/^[.·•]\s+/, "") ?? null;
    const said = quote ? ` : « ${quote} »` : f.months ? ` : ${waitWords(`P${f.months}M`)} entre deux candidatures` : "";
    const detail = `${from}${said}`;
    if (f.kind === "limit") flag = { tone: "red", text: `Limite atteinte ${f.count ?? f.max}/${f.max}`, detail };
    else if (f.kind === "forbidden") flag = { tone: "red", text: "Interdit cette saison", detail };
    else if (f.until) flag = { tone: "wait", text: `Attendre jusqu'au ${numericDay(f.until, today)}`, detail };
  }
  const account = s.apply.accountRequired
    ? `Compte requis${s.apply.platform && PLATFORM_NAMES[s.apply.platform] ? ` (${PLATFORM_NAMES[s.apply.platform]})` : ""}`
    : null;
  return {
    applied,
    flag,
    account,
    visa: s.badges?.visaRequired ? "Visa à obtenir" : null,
    video: s.badges?.videoRequired ? "Vidéo requise" : null,
  };
}

export { inboxMarkOf, parseApplyStanding, parseStandingMap, STEP_WORDS };
