// Généré par `npm run sync:reseau` depuis app/src/lib/reseau/ (phone, contacts, capture, relations, carnet-import, types). Ne pas éditer.
// biome-ignore-all lint: code de l'app regroupé par esbuild, relu et testé à la source (app/src/lib/).
// Empreinte du regroupement : eabbe7491c23907d57218270c6d71adb278d9542e5bc2614b08e1cfb90a6c4ec
// @ts-nocheck — typé par la façade src/kairo/reseau-ecriture.ts.

// ../app/src/lib/reseau/phone.ts
var DIAL = { CH: "41", FR: "33", GB: "44", DE: "49", IT: "39", US: "1" };
var DIAL_ENTRIES = Object.entries(DIAL).sort((a, b) => b[1].length - a[1].length);
var HINT_MAP = {
  CH: "CH",
  SUISSE: "CH",
  SWITZERLAND: "CH",
  SWISS: "CH",
  FR: "FR",
  FRANCE: "FR",
  FRANCAIS: "FR",
  FRANÇAIS: "FR",
  FRENCH: "FR",
  PARIS: "FR",
  GB: "GB",
  UK: "GB",
  "ROYAUME-UNI": "GB",
  ANGLETERRE: "GB",
  ENGLAND: "GB",
  LONDON: "GB",
  LONDRES: "GB",
  BRITISH: "GB",
  DE: "DE",
  ALLEMAGNE: "DE",
  GERMANY: "DE",
  DEUTSCHLAND: "DE",
  GERMAN: "DE",
  BERLIN: "DE",
  IT: "IT",
  ITALIE: "IT",
  ITALY: "IT",
  ITALIA: "IT",
  ROME: "IT",
  MILAN: "IT",
  US: "US",
  USA: "US",
  "ÉTATS-UNIS": "US",
  "ETATS-UNIS": "US",
  AMERICAIN: "US",
  AMÉRICAIN: "US",
};
function toCountry(hint) {
  if (!hint) return "CH";
  const key = hint.trim().toUpperCase().normalize("NFC");
  if (key in HINT_MAP) return HINT_MAP[key];
  for (const [word, c] of Object.entries(HINT_MAP)) {
    if (key.includes(word)) return c;
  }
  return "CH";
}
function group(country, nat) {
  if (country === "CH" && nat.length === 9) return `${nat.slice(0, 2)} ${nat.slice(2, 5)} ${nat.slice(5, 7)} ${nat.slice(7)}`;
  if (country === "FR" && nat.length === 9)
    return `${nat.slice(0, 1)} ${nat.slice(1, 3)} ${nat.slice(3, 5)} ${nat.slice(5, 7)} ${nat.slice(7)}`;
  if (country === "US" && nat.length === 10) return `${nat.slice(0, 3)} ${nat.slice(3, 6)} ${nat.slice(6)}`;
  const out = [];
  let i = nat.length % 2;
  if (i) out.push(nat.slice(0, i));
  for (; i < nat.length; i += 2) out.push(nat.slice(i, i + 2));
  return out.join(" ");
}
function splitE164(e164) {
  const digits = e164.replace(/[^\d]/g, "");
  const match = DIAL_ENTRIES.find(([, d]) => digits.startsWith(d));
  const country = match ? match[0] : "CH";
  const cc = match ? match[1] : DIAL.CH;
  return { country, cc, nat: digits.slice(cc.length) };
}
function displayPhone(e164) {
  const digits = e164.replace(/[^\d]/g, "");
  if (!DIAL_ENTRIES.some(([, d]) => digits.startsWith(d))) return `+${digits}`;
  const { country, cc, nat } = splitE164(e164);
  return `+${cc} ${group(country, nat)}`;
}
function normalizePhone(raw, hint) {
  const s = raw.replace(/[^\d+]/g, "");
  let cc;
  let nat;
  if (s.startsWith("+") || s.startsWith("00")) {
    const digits = s.replace(/^\+/, "").replace(/^00/, "");
    const match = DIAL_ENTRIES.find(([, d]) => digits.startsWith(d));
    if (match) {
      cc = match[1];
      nat = digits.slice(cc.length);
    } else {
      return { e164: `+${digits}`, display: `+${digits}` };
    }
  } else {
    cc = DIAL[toCountry(hint)];
    nat = s.replace(/^0+/, "");
  }
  const e164 = `+${cc}${nat}`;
  return { e164, display: displayPhone(e164) };
}

// ../app/src/lib/search.ts
function foldText(s) {
  return s
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase();
}

// ../app/src/lib/reseau/dates.ts
var ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})/;
function toISODate(raw) {
  if (!raw) return null;
  const m = raw.trim().match(ISO_DAY);
  if (!m) return null;
  const [, y, mo, d] = m;
  const t = Date.UTC(Number(y), Number(mo) - 1, Number(d));
  const back = new Date(t);
  if (back.getUTCMonth() !== Number(mo) - 1 || back.getUTCDate() !== Number(d)) return null;
  return `${y}-${mo}-${d}`;
}
function periodToISO(raw) {
  if (!raw) return null;
  const s = raw.trim();
  if (/^\d{4}$/.test(s)) return toISODate(`${s}-01-01`);
  const ym = s.match(/^(\d{4})-(\d{2})$/);
  if (ym) return toISODate(`${ym[1]}-${ym[2]}-01`);
  return toISODate(s);
}

// ../app/src/lib/reseau/types.ts
var RELATION_KINDS = ["current", "intern", "past", "knows_someone"];
var TIE_KINDS = ["famille", "ami", "camarade", "collegue", "connaissance", "de_nom"];
var ORG_KINDS = ["entreprise", "école", "club", "event"];
var FACT_KINDS = ["topic", "info", "preference", "family", "joke", "event_mentioned"];
var INTERACTION_KINDS = ["rencontre", "message", "call", "note"];

// ../app/src/lib/reseau/relations.ts
var RELATION_LABELS = {
  current: "Y travaille",
  intern: "Stage",
  past: "Y a travaillé",
  knows_someone: "Connaît quelqu'un",
};
var RELATION_UNSET_LABEL = "À préciser";
function relationLabel(r, orgKind = "entreprise") {
  if (r === null) return RELATION_UNSET_LABEL;
  if (orgKind === "école" && (r === "current" || r === "past")) return r === "current" ? "Y étudie" : "Y a étudié";
  if ((orgKind === "club" || orgKind === "event") && (r === "current" || r === "past")) return r === "current" ? "Membre" : "Ancien membre";
  return RELATION_LABELS[r];
}
function primaryToSet(links) {
  const current = links.filter((l) => relationFromDb(l.relation_kind) === "current");
  return current.length > 0 && !current.some((l) => l.is_primary) ? current[0].id : null;
}
function relationFromDb(value) {
  return RELATION_KINDS.find((k) => k === value) ?? null;
}

// ../app/src/lib/reseau/contacts.ts
function displayName(p) {
  const full = [p.firstName, p.lastName]
    .map((s) => s?.trim())
    .filter(Boolean)
    .join(" ");
  if (p.firstName?.trim()) return { name: full, nameKnown: true };
  return { name: p.descriptor?.trim() || full || "Contact sans nom", nameKnown: false };
}
function slugFor(base, taken) {
  const root =
    base
      .normalize("NFD")
      .replace(/\p{M}+/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "contact";
  if (!taken.has(root)) return root;
  for (let i = 2; ; i++) {
    const s = `${root}-${i}`;
    if (!taken.has(s)) return s;
  }
}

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
var EMPTY_WORDS = /* @__PURE__ */ new Set(["l", "le", "la", "les", "d", "de", "du", "des", "un", "une", "the"]);
function quoteFound(note, quote, organization) {
  if (!quote) return false;
  const parts = quote
    .split(/\s*(?:\.\.\.|…)\s*/)
    .map(wordsKey)
    .filter(Boolean);
  if (parts.length === 0) return false;
  const said = ` ${parts.join(" ")} `;
  const name = organization ? wordsKey(organization) : "";
  const names = name !== "" && said.includes(` ${name} `);
  const others = (names ? said.replace(` ${name} `, " ") : said).split(" ").filter((w) => w && !EMPTY_WORDS.has(w));
  if (others.length === 0) return false;
  const long = said.replace(/ /g, "").length >= 8 && said.trim().split(" ").length >= 2;
  if (!long && !names) return false;
  const hay = ` ${wordsKey(note)} `;
  let from = 0;
  for (const p of parts) {
    const at = hay.indexOf(` ${p} `, from);
    if (at < 0) return false;
    from = at + p.length + 1;
  }
  return true;
}
var TAG_BLACKLIST = /* @__PURE__ */ new Set([
  "réseau",
  "reseau",
  "conseil",
  "contact",
  "contacts",
  "important",
  "networking",
  "divers",
  "autre",
  "autres",
  "pro",
  "professionnel",
  "relation",
  "relations",
  "perso",
  "personne",
  "gens",
  "connaissance",
  "connaissances",
]);
function normalizeTags(tags, max = 5) {
  if (!Array.isArray(tags)) return [];
  const out = [];
  for (const t of tags) {
    if (typeof t !== "string") continue;
    const v = t.trim().toLocaleLowerCase("fr").replace(/\s+/g, " ");
    if (v && v.length <= 32 && !TAG_BLACKLIST.has(v) && !out.includes(v)) out.push(v);
  }
  return out.slice(0, max);
}
var str = (v) => {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return s && s.toLowerCase() !== "null" ? s : null;
};
var bool = (v) => v === true || v === "true";
var arr = (v) => (Array.isArray(v) ? v : []);
var obj = (v) => (v && typeof v === "object" ? v : {});
function parseBirthday(raw) {
  const s = str(raw);
  if (!s) return null;
  const full = toISODate(s);
  if (full) return { iso: full, hasYear: true };
  const md = s.match(/^-{0,2}(\d{2})-(\d{2})$/);
  if (md) {
    const iso = toISODate(`2000-${md[1]}-${md[2]}`);
    return iso ? { iso, hasYear: false } : null;
  }
  return null;
}
function unwrapSchemaEcho(r) {
  const inner = r.properties;
  const flat = "organizations" in r || "first_name" in r || "summary_clean" in r;
  return !flat && inner && typeof inner === "object" && !Array.isArray(inner) ? inner : r;
}
function parseExtraction(raw, note) {
  const r = unwrapSchemaEcho(obj(raw));
  const firstName = str(r.first_name);
  const organizations = [];
  const seen = /* @__PURE__ */ new Set();
  for (const item of arr(r.organizations)) {
    const o = obj(item);
    const name = str(o.name);
    if (!name) continue;
    const kind = ORG_KINDS.includes(o.kind) ? o.kind : "entreprise";
    const quote = str(o.quote);
    const verified = quoteFound(note, quote, name);
    const claimed = RELATION_KINDS.includes(o.relation) ? o.relation : null;
    const key = `${orgNameKey(name)}|${verified ? claimed : "?"}`;
    if (seen.has(key)) continue;
    seen.add(key);
    organizations.push({
      name,
      kind,
      relation: verified ? claimed : null,
      role: str(o.role),
      start: periodToISO(str(o.start)),
      end: periodToISO(str(o.end)),
      newPosition: bool(o.new_position),
      quote: verified ? quote : null,
    });
  }
  const facts = arr(r.facts)
    .map(obj)
    .map((f) => ({
      kind: FACT_KINDS.includes(f.kind) ? f.kind : "info",
      content: str(f.content) ?? "",
    }))
    .filter((f) => f.content);
  const events = arr(r.events)
    .map(obj)
    .map((e) => ({ content: str(e.content) ?? "", date: toISODate(str(e.date)), reminder: str(e.reminder) }))
    .filter((e) => e.content);
  return {
    isExisting: bool(r.is_existing_contact) && Boolean(str(r.matched_slug)),
    matchedSlug: bool(r.is_existing_contact) ? str(r.matched_slug) : null,
    isInteraction: r.is_interaction === void 0 ? true : bool(r.is_interaction),
    summary: str(r.summary_clean) ?? note.trim(),
    firstName,
    lastName: firstName ? str(r.last_name) : null,
    descriptor: firstName ? null : str(r.descriptor),
    title: str(r.title) ?? str(r.role),
    phone: str(r.phone),
    phoneCountry: str(r.phone_country_hint),
    email: str(r.email),
    metContext: str(r.met_context),
    birthday: parseBirthday(r.birthday),
    city: str(r.city),
    organizations,
    facts,
    events,
    tags: normalizeTags(r.suggested_tags),
  };
}
function orgNameKey(name) {
  return foldText(name)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}
function wordsKey(text) {
  return orgNameKey(text.replace(/(?<![\p{L}\p{N}])(?:\p{L}\.){2,}/gu, (m) => m.replace(/\./g, "")));
}
var digitsOf = (text) => text.replace(/\D/g, "");
function groundExtraction(ex, note, contacts, organizations) {
  const key = wordsKey(note);
  const hay = ` ${key} `;
  const words = new Set(key.split(" "));
  const said = (value) => {
    const k = value ? wordsKey(value) : "";
    return k !== "" && hay.includes(` ${k} `);
  };
  const allWords = (value) => {
    const k = value ? wordsKey(value) : "";
    return k !== "" && k.split(" ").every((w) => words.has(w));
  };
  const numberSaid = (n) => new RegExp(`(?<!\\d)0*${Number(n)}(?!\\d)`).test(note);
  const yearSaid = (iso) => (iso && numberSaid(iso.slice(0, 4)) ? iso : null);
  const mentions = (c) => {
    const names = wordsKey(`${c.firstName ?? ""} ${c.lastName ?? ""}`)
      .split(" ")
      .filter((w) => w.length >= 3);
    return [...words].some((w) => w.length >= 3 && names.some((n) => n.startsWith(w) || w.startsWith(n)));
  };
  const known = /* @__PURE__ */ new Set([
    ...organizations.map((o) => orgNameKey(o.name)),
    ...contacts.flatMap((c) => c.affiliations.map((a) => orgNameKey(a.orgName))),
  ]);
  const candidate = ex.isExisting ? contacts.find((c) => c.slug === ex.matchedSlug) : void 0;
  const matched = candidate !== void 0 && (!candidate.nameKnown || mentions(candidate));
  const named = matched || said(ex.firstName);
  const phoneTail = ex.phone ? digitsOf(ex.phone).slice(-8) : "";
  const birthdaySaid =
    ex.birthday !== null &&
    /anniv|birthday|bday|born|\bnee?\b/.test(foldText(note)) &&
    numberSaid(ex.birthday.iso.slice(8, 10)) &&
    (!ex.birthday.hasYear || numberSaid(ex.birthday.iso.slice(0, 4)));
  return {
    ...ex,
    isExisting: matched,
    matchedSlug: matched ? ex.matchedSlug : null,
    firstName: named ? ex.firstName : null,
    lastName: named && (matched || said(ex.lastName)) ? ex.lastName : null,
    descriptor: named ? ex.descriptor : (ex.descriptor ?? (firstClause(note.trim()) || null)),
    title: allWords(ex.title) ? ex.title : null,
    phone: phoneTail.length >= 7 && digitsOf(note).includes(phoneTail) ? ex.phone : null,
    email: ex.email && foldText(note).includes(foldText(ex.email)) ? ex.email : null,
    city: said(ex.city) ? ex.city : null,
    birthday: birthdaySaid ? ex.birthday : null,
    organizations: ex.organizations
      .filter((o) => said(o.name) || known.has(orgNameKey(o.name)))
      .map((o) => ({ ...o, role: allWords(o.role) ? o.role : null, start: yearSaid(o.start), end: yearSaid(o.end) })),
  };
}
function planAffiliationChanges(existing, orgs, todayIso) {
  const changes = [];
  const retyped = /* @__PURE__ */ new Set();
  orgs.forEach((o, i) => {
    const linked = o.orgId ? existing.filter((a) => a.orgId === o.orgId) : [];
    const add = () => ({
      key: `add-${i}`,
      type: "add",
      name: o.name,
      kind: o.kind,
      orgId: o.orgId,
      relation: o.relation,
      role: o.role,
      start: o.start,
      end: o.end,
      evidence: o.quote,
      newPosition: o.newPosition,
      include: true,
    });
    if (linked.length === 0) {
      changes.push(add());
      return;
    }
    if (o.relation === null || linked.some((a) => a.relation === o.relation)) return;
    const unset = linked.find((a) => a.relation === null && !retyped.has(a.linkId));
    if (unset) {
      retyped.add(unset.linkId);
      changes.push({
        key: `retype-${i}`,
        type: "retype",
        linkId: unset.linkId,
        orgName: unset.orgName,
        from: null,
        to: o.relation,
        endDate: o.relation === "current" ? null : o.end,
        evidence: o.quote,
        include: true,
      });
      return;
    }
    const current = linked.find((a) => a.relation === "current" && !retyped.has(a.linkId));
    const sameOrg = (x) => (o.orgId !== null && x.orgId === o.orgId) || orgNameKey(x.name) === orgNameKey(o.name);
    const alsoCurrent = orgs.some((x) => x !== o && x.relation === "current" && sameOrg(x));
    if (current && o.relation === "past" && !alsoCurrent) {
      retyped.add(current.linkId);
      changes.push({
        key: `retype-${i}`,
        type: "retype",
        linkId: current.linkId,
        orgName: current.orgName,
        from: "current",
        to: o.relation,
        endDate: o.end ?? todayIso,
        evidence: o.quote,
        include: true,
      });
      return;
    }
    changes.push(add());
  });
  const fresh = orgs.find((o) => o.newPosition && o.relation === "current");
  if (fresh) {
    const endDate = fresh.start ?? todayIso;
    for (const a of existing) {
      if (a.relation !== "current" || a.orgKind !== "entreprise" || retyped.has(a.linkId)) continue;
      if (fresh.orgId && a.orgId === fresh.orgId) continue;
      if (orgNameKey(a.orgName) === orgNameKey(fresh.name)) continue;
      changes.push({
        key: `end-${a.linkId}`,
        type: "end",
        linkId: a.linkId,
        orgName: a.orgName,
        endDate,
        because: `nouveau poste chez ${fresh.name}`,
        include: true,
      });
    }
  }
  return changes;
}
function draftFromExtraction(ex, note, contacts, organizations, todayIso) {
  const match = ex.isExisting && ex.matchedSlug ? (contacts.find((c) => c.slug === ex.matchedSlug) ?? null) : null;
  const byKey = new Map(organizations.map((o) => [orgNameKey(o.name), o.id]));
  const resolved = ex.organizations.map((o) => ({ ...o, orgId: byKey.get(orgNameKey(o.name)) ?? null }));
  const phone = ex.phone ? normalizePhone(ex.phone, ex.phoneCountry).display : "";
  const name = [ex.firstName, ex.lastName].filter(Boolean).join(" ");
  return {
    mode: match ? "existing" : "new",
    personId: match?.id ?? null,
    personName: match?.name ?? (name || ex.descriptor || "Contact sans nom"),
    note,
    summary: ex.summary,
    isInteraction: ex.isInteraction,
    firstName: match ? (match.firstName ?? "") : (ex.firstName ?? ""),
    lastName: match ? (match.lastName ?? "") : (ex.lastName ?? ""),
    descriptor: match ? (match.descriptor ?? "") : (ex.descriptor ?? ""),
    title: ex.title ?? "",
    phone,
    email: ex.email ?? "",
    metContext: ex.metContext ?? "",
    city: ex.city ?? "",
    birthday: ex.birthday,
    tags: ex.tags,
    changes: planAffiliationChanges(match?.affiliations ?? [], resolved, todayIso),
    facts: ex.facts.map((f, i) => ({ key: `fact-${i}`, ...f, include: true })),
    events: ex.events.map((e, i) => ({ key: `event-${i}`, ...e, include: true })),
  };
}
function draftBlocker(d) {
  if (d.mode === "new" && !d.firstName.trim() && !d.descriptor.trim()) {
    return "Donne un prénom ou un descripteur (« Recruteuse du forum ») au contact.";
  }
  return null;
}
var ORG_RE = new RegExp(
  String.raw`(stage\s+)?chez\s+(\p{Lu}[\p{L}\p{N}&'’. -]{1,40}?)(?=[,.;!\n]|\s+(?:en|depuis|pendant|il|elle|et)\b|$)`,
  "u",
);
function firstClause(text) {
  const first = (text.split(/[.\n]/)[0] ?? text).trim();
  if (first.length <= 60) return first;
  const cut = first.slice(0, 60);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 20)).replace(/[,;:\s]+$/, "")}…`;
}

// ../app/src/lib/reseau/carnet-import.ts
var CARNET_MAX_BYTES = 8 * 1024 * 1024;
var LIMITS = { name: 120, full: 200, company: 200, position: 200, email: 254 };
var clip = (v, max) => {
  if (typeof v !== "string") return null;
  const s = v.replace(/\s+/g, " ").trim();
  return s ? s.slice(0, max) : null;
};
function linkedinProfileUrl(raw) {
  if (typeof raw !== "string") return null;
  let u;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (!/^([a-z]{2,3}\.)?linkedin\.com$/i.test(u.hostname) && !/^www\.linkedin\.com$/i.test(u.hostname)) return null;
  const m = u.pathname.match(/^\/in\/([^/]+)\/?$/);
  if (!m) return null;
  const slug = decodeURIComponent(m[1]).toLowerCase();
  if (!/^[\p{L}\p{N}_-]{2,100}$/u.test(slug)) return null;
  return `https://www.linkedin.com/in/${encodeURIComponent(slug)}`;
}
function cleanEmail(raw) {
  const s = clip(raw, LIMITS.email)?.toLowerCase() ?? null;
  return s && /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[a-z]{2,}$/i.test(s) ? s : null;
}

export {
  cleanEmail,
  displayName,
  draftBlocker,
  draftFromExtraction,
  groundExtraction,
  INTERACTION_KINDS,
  linkedinProfileUrl,
  normalizePhone,
  ORG_KINDS,
  orgNameKey,
  parseExtraction,
  planAffiliationChanges,
  primaryToSet,
  quoteFound,
  RELATION_KINDS,
  RELATION_LABELS,
  RELATION_UNSET_LABEL,
  relationFromDb,
  relationLabel,
  slugFor,
  TIE_KINDS,
};
