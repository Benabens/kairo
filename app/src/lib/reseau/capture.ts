/**
 * Capture — contrat d'extraction et brouillon de validation (logique pure).
 *
 * Chemin : note en vrac → LLM (route /api/reseau/extract, Gemini) → JSON →
 * `parseExtraction` (tolérant, coercitif, citations VÉRIFIÉES) →
 * `draftFromExtraction` (contact reconnu, organisations rapprochées par nom
 * exact normalisé, changements de liens proposés) → écran de validation →
 * Ben valide → `saveCapture` (actions serveur). Rien n'est écrit sans lui.
 *
 * Règles (éprouvées avant la fusion) : le LLM reçoit
 * les vrais contacts ; un contact existant est enrichi, jamais dupliqué ; les
 * événements datés deviennent des faits + un rappel ; le poste est séparé de
 * l'organisation et de la ville ; jamais de nom inventé.
 *
 * Nouveau (brief fusion) : chaque organisation porte un TYPE de lien
 * (current / past / intern / knows_someone) justifié par une citation exacte
 * de la note — citation introuvable → type « à préciser », jamais deviné.
 *
 * Gemini saturé (13/10/2026) : la note part en file (`capture-read.ts`), le worker
 * lit le MÊME prompt (`systemPrompt`, miroir `scraper/capture_extract.py`), et sa
 * réponse repasse ici : `groundExtraction` (un champ n'est rempli que s'il est
 * dans la note), puis `mergeDraft` (ce que la personne a tapé entre-temps reste).
 */
import { foldText } from "../search";
import { periodToISO, toISODate } from "./dates";
import { normalizePhone } from "./phone";
import type { Affiliation, Contact, FactKind, Organization, OrgKind, RelationKind } from "./types";
import { FACT_KINDS, ORG_KINDS, RELATION_KINDS } from "./types";

/* ------------------------------------------------------------------ */
/* Contrat                                                            */
/* ------------------------------------------------------------------ */

export interface ExtractedOrg {
  name: string;
  kind: OrgKind;
  /** null = à préciser (citation absente ou introuvable dans la note). */
  relation: RelationKind | null;
  role: string | null;
  /** ISO (premier jour de la période) */
  start: string | null;
  end: string | null;
  /** La note annonce un NOUVEAU poste (« a commencé un nouveau poste », « vient de rejoindre »). */
  newPosition: boolean;
  /** Extrait exact de la note, vérifié ; null sinon. */
  quote: string | null;
}

export interface Extraction {
  isExisting: boolean;
  matchedSlug: string | null;
  /** Vrai si la note décrit un échange avec la personne (pas une info lue ailleurs). */
  isInteraction: boolean;
  summary: string;
  firstName: string | null;
  lastName: string | null;
  descriptor: string | null;
  /** Poste actuel seul (sans organisation ni ville). */
  title: string | null;
  phone: string | null;
  phoneCountry: string | null;
  email: string | null;
  metContext: string | null;
  birthday: { iso: string; hasYear: boolean } | null;
  city: string | null;
  organizations: ExtractedOrg[];
  facts: { kind: FactKind; content: string }[];
  events: { content: string; date: string | null; reminder: string | null }[];
  tags: string[];
}

/** Schéma JSON demandé au LLM (collé dans le prompt ; sortie validée par `parseExtraction`). */
export const EXTRACTION_SCHEMA = {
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
    "is_existing_contact", "matched_slug", "is_interaction", "summary_clean", "first_name", "last_name",
    "descriptor", "title", "phone", "phone_country_hint", "email", "met_context", "birthday", "city",
    "organizations", "facts", "events", "suggested_tags",
  ],
} as const;

/* ------------------------------------------------------------------ */
/* Prompt                                                             */
/* ------------------------------------------------------------------ */

const REL_SHORT: Record<RelationKind, string> = {
  current: "actuel",
  past: "ancien",
  intern: "stage",
  knows_someone: "connaît quelqu'un",
};

/** Une ligne par contact : le LLM reconnaît un contact existant et réutilise ses tags. */
export function rosterLines(contacts: Contact[], limit = 150): string {
  return contacts
    .slice(0, limit)
    .map((c) => {
      const orgs = c.affiliations.map((a) => `${a.orgName} (${REL_SHORT[a.relation]}${a.role ? `, ${a.role}` : ""})`);
      const bits = [c.title, orgs.join(" ; ")].filter(Boolean).join(" — ");
      return `- ${c.name}${bits ? ` — ${bits}` : ""} (slug: ${c.slug})`;
    })
    .join("\n");
}

/**
 * Ce qui varie d'une lecture à l'autre. C'est aussi tout ce qui part en file avec la
 * note quand Gemini ne répond pas (`capture_job_enqueue`, migration 115) : les règles
 * et le schéma, eux, sont écrits des deux côtés et jamais transmis.
 */
export interface PromptContext {
  today_iso: string;
  today_label: string;
  roster: string;
  tags: string;
}

export function promptContext(contacts: Contact[], todayLabel: string, todayIso: string): PromptContext {
  return {
    today_iso: todayIso,
    today_label: todayLabel,
    roster: rosterLines(contacts),
    tags: [...new Set(contacts.flatMap((c) => c.tags))].sort().join(", "),
  };
}

/**
 * Le prompt système. Miroir exact : `scraper/capture_extract.py` — toute règle changée
 * ici se reporte là-bas et se prouve par le fichier témoin
 * `scraper/tests/fixtures/capture/prompt.json` (`capture-fallback.test.mts`, `test_capture_extract.py`).
 */
export function systemPrompt(ctx: PromptContext): string {
  return [
    "Tu es le moteur d'extraction de l'espace Réseau d'un CRM personnel (Kairo).",
    `Nous sommes le ${ctx.today_label} (${ctx.today_iso}). Résous les dates relatives (« hier », « vendredi », « en mars ») à partir de cette date.`,
    "À partir d'une note en vrac (rencontre, message, profil collé, notification LinkedIn), tu produis une fiche structurée.",
    "",
    "Règles :",
    "- N'INVENTE JAMAIS rien. first_name / last_name UNIQUEMENT si un vrai prénom / nom de personne est écrit. Sinon null.",
    "- Sans nom, remplis TOUJOURS descriptor : titre court et identifiant (« Maire de Bougy-Villars », « Trader croisé au ski »). Jamais dans first_name. Avec un nom, descriptor = null.",
    "- summary_clean = reformulation propre (1 à 3 phrases) en français correct, fautes corrigées. PAS une copie du texte brut.",
    "- title = le poste ACTUEL seul (« Analyste quant »), sans l'organisation ni la ville.",
    "- organizations = une entrée par organisation citée (entreprise, école, club, événement), avec kind et le TYPE du lien de la personne :",
    "    current = y travaille / y étudie aujourd'hui ; past = y a travaillé ou étudié ; intern = y fait ou y a fait un STAGE ;",
    "    knows_someone = n'y est pas mais y connaît quelqu'un.",
    "  name = le nom tel qu'il est écrit dans la note (« QRT » reste « QRT » : ne développe pas un sigle, ne complète pas une raison sociale) ; pour une organisation d'un contact existant, son nom dans la liste.",
    "  quote = l'extrait EXACT de la note, copié mot pour mot, qui justifie ce type (« a fait son stage chez Pictet en 2025 »). Si rien dans la note ne justifie le type : relation = null et quote = null.",
    "  start / end = « AAAA », « AAAA-MM » ou « AAAA-MM-JJ » seulement si la note les donne, sinon null. role = le poste dans CETTE organisation si connu.",
    "  new_position = true seulement si la note annonce un NOUVEAU poste (« a commencé un nouveau poste », « vient de rejoindre », « started a new position »).",
    "- is_interaction = true si la note raconte un échange réel avec la personne (rencontre, appel, message) ; false pour une information lue ou rapportée (notification LinkedIn, profil collé).",
    "- phone, email, city : UNIQUEMENT s'ils sont écrits dans la note, sinon null. phone = le numéro tel qu'écrit. phone_country_hint = code pays à 2 lettres : mention explicite, sinon contexte géographique, sinon CH.",
    "- birthday = « AAAA-MM-JJ » si l'année est connue, « --MM-JJ » sinon, null si absent.",
    "- facts = les faits typés (joke, topic, preference, family, info) : ce qu'il faut garder en tête pour la relation.",
    "- events = les événements datés à venir (date ISO AAAA-MM-JJ résolue depuis aujourd'hui, null si inconnue), avec un angle de rappel (reminder) si pertinent.",
    "- suggested_tags = 3 à 5 tags CONCRETS en minuscules (affiliations, domaine : ubs, epfl, quant…). Interdit : « réseau », « contact », « important », « networking ». Réutilise en priorité les tags existants.",
    "- Si la personne est un contact existant de la liste, is_existing_contact = true et matched_slug = son slug exact.",
    "",
    `Tags existants : ${ctx.tags || "(aucun)"}`,
    "",
    "Contacts existants :",
    ctx.roster || "(aucun)",
    "",
    "Réponds UNIQUEMENT avec un objet JSON conforme à ce schéma (aucun texte autour, pas de bloc markdown) :",
    JSON.stringify(EXTRACTION_SCHEMA),
  ].join("\n");
}

/* ------------------------------------------------------------------ */
/* Vérification des citations                                         */
/* ------------------------------------------------------------------ */

function foldQuote(s: string): string {
  return foldText(s)
    .replace(/[’‘`´]/g, "'")
    .replace(/[«»“”"]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * La citation figure-t-elle dans la note (casse, accents, apostrophes et
 * espaces près) ? Une ellipse (« … », « ... ») sépare des morceaux qui doivent
 * apparaître dans l'ordre. Moins de 3 caractères utiles : refusée.
 */
export function quoteFound(note: string, quote: string | null | undefined): boolean {
  if (!quote) return false;
  const hay = foldQuote(note);
  const parts = foldQuote(quote)
    .replace(/^[\s.,;:!?'-]+|[\s.,;:!?'-]+$/g, "")
    .split(/\s*(?:\.\.\.|…)\s*/)
    .map((p) => p.replace(/^[\s.,;:!?'-]+|[\s.,;:!?'-]+$/g, ""))
    .filter(Boolean);
  // Un nom seul (« Pictet », « UBS ») ne justifie aucun type de lien : au moins deux mots, 8 caractères.
  const joined = parts.join(" ");
  if (parts.length === 0 || joined.replace(/\s/g, "").length < 8 || joined.split(/\s+/).length < 2) return false;
  let from = 0;
  for (const p of parts) {
    const at = hay.indexOf(p, from);
    if (at < 0) return false;
    from = at + p.length;
  }
  return true;
}

/* ------------------------------------------------------------------ */
/* Lecture tolérante de la sortie du LLM                              */
/* ------------------------------------------------------------------ */

/** Tags vides de sens refusés (garde-fou côté code, en plus du prompt). */
export const TAG_BLACKLIST = new Set([
  "réseau", "reseau", "conseil", "contact", "contacts", "important", "networking", "divers", "autre",
  "autres", "pro", "professionnel", "relation", "relations", "perso", "personne", "gens",
  "connaissance", "connaissances",
]);

export function normalizeTags(tags: unknown, max = 5): string[] {
  if (!Array.isArray(tags)) return [];
  const out: string[] = [];
  for (const t of tags) {
    if (typeof t !== "string") continue;
    const v = t.trim().toLocaleLowerCase("fr").replace(/\s+/g, " ");
    if (v && v.length <= 32 && !TAG_BLACKLIST.has(v) && !out.includes(v)) out.push(v);
  }
  return out.slice(0, max);
}

const str = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return s && s.toLowerCase() !== "null" ? s : null;
};
const bool = (v: unknown): boolean => v === true || v === "true";
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/** « 1994-02-02 » → avec année ; « --02-02 » ou « 02-02 » → sans année (stockée en 2000). */
export function parseBirthday(raw: unknown): { iso: string; hasYear: boolean } | null {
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

/** JSON (déjà parsé) du LLM → extraction propre. Ne lève jamais : un champ illisible devient vide. */
export function parseExtraction(raw: unknown, note: string): Extraction {
  const r = obj(raw);
  const firstName = str(r.first_name);
  const organizations: ExtractedOrg[] = [];
  const seen = new Set<string>();
  for (const item of arr(r.organizations)) {
    const o = obj(item);
    const name = str(o.name);
    if (!name) continue;
    const kind = ORG_KINDS.includes(o.kind as OrgKind) ? (o.kind as OrgKind) : "entreprise";
    const quote = str(o.quote);
    const verified = quoteFound(note, quote);
    const claimed = RELATION_KINDS.includes(o.relation as RelationKind) ? (o.relation as RelationKind) : null;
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
      kind: FACT_KINDS.includes(f.kind as FactKind) ? (f.kind as FactKind) : ("info" as FactKind),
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
    isInteraction: r.is_interaction === undefined ? true : bool(r.is_interaction),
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

/** Texte brut de la réponse (bloc ```json toléré) → objet, ou null. */
export function jsonFromText(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(t.slice(start, end + 1));
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Brouillon de validation                                            */
/* ------------------------------------------------------------------ */

/** Clé de rapprochement d'un NOM d'organisation : même normalisation que reseau.organization_match_key. */
export function orgNameKey(name: string): string {
  return foldText(name)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/* ------------------------------------------------------------------ */
/* Rien qui ne soit dans la note                                      */
/* ------------------------------------------------------------------ */

/** Mots d'un texte, sans casse, accents ni ponctuation ; un sigle à points (« É.N.S. ») devient un mot. */
function wordsKey(text: string): string {
  return orgNameKey(text.replace(/(?<![\p{L}\p{N}])(?:\p{L}\.){2,}/gu, (m) => m.replace(/\./g, "")));
}

const digitsOf = (text: string): string => text.replace(/\D/g, "");

/**
 * Le modèle propose, la note décide : un nom, un numéro, une adresse, une ville, un poste,
 * une année ou une organisation n'entrent dans la fiche que s'ils sont ÉCRITS dans la note
 * (à la casse, aux accents et à la mise en forme près). Vaut pour Gemini comme pour le worker.
 *
 * - prénom absent de la note → ni prénom ni nom ; la fiche prend un descripteur ;
 * - téléphone : ses 8 derniers chiffres doivent se suivre dans la note ;
 * - poste, rôle dans une organisation : tous leurs mots sont dans la note (l'ordre est libre) ;
 * - dates d'un lien : leur année est écrite dans la note ; anniversaire : la note parle d'un
 *   anniversaire ou d'une naissance, et donne ce jour (et cette année) ;
 * - organisation : dans la note, OU déjà connue du compte (le modèle la nomme alors
 *   comme dans sa base : « la SG » → « Société Générale ») ;
 * - contact existant : reconnu seulement si la note le nomme (prénom ou nom, diminutif
 *   compris) — sinon la note irait sur la fiche d'un autre ; son nom vient alors de sa fiche.
 * Résumé, contexte de rencontre, faits, événements et tags sont des reformulations : la
 * personne les relit, les corrige et les coche un par un.
 */
export function groundExtraction(ex: Extraction, note: string, contacts: Contact[], organizations: Organization[]): Extraction {
  const key = wordsKey(note);
  const hay = ` ${key} `;
  const words = new Set(key.split(" "));
  const said = (value: string | null): boolean => {
    const k = value ? wordsKey(value) : "";
    return k !== "" && hay.includes(` ${k} `);
  };
  const allWords = (value: string | null): boolean => {
    const k = value ? wordsKey(value) : "";
    return k !== "" && k.split(" ").every((w) => words.has(w));
  };
  const numberSaid = (n: string): boolean => new RegExp(`(?<!\\d)0*${Number(n)}(?!\\d)`).test(note);
  const yearSaid = (iso: string | null): string | null => (iso && numberSaid(iso.slice(0, 4)) ? iso : null);
  /** Un mot de la note commence un de ses noms, ou l'inverse (« paulo », « seb ») — trois lettres au moins. */
  const mentions = (c: Contact): boolean => {
    const names = wordsKey(`${c.firstName ?? ""} ${c.lastName ?? ""}`).split(" ").filter((w) => w.length >= 3);
    return [...words].some((w) => w.length >= 3 && names.some((n) => n.startsWith(w) || w.startsWith(n)));
  };
  const known = new Set([
    ...organizations.map((o) => orgNameKey(o.name)),
    ...contacts.flatMap((c) => c.affiliations.map((a) => orgNameKey(a.orgName))),
  ]);
  const candidate = ex.isExisting ? contacts.find((c) => c.slug === ex.matchedSlug) : undefined;
  const matched = candidate !== undefined && (!candidate.nameKnown || mentions(candidate));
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

export interface AddChange {
  key: string;
  type: "add";
  name: string;
  kind: OrgKind;
  /** organisation existante de même nom (normalisé), sinon créée à l'enregistrement */
  orgId: string | null;
  relation: RelationKind | null;
  role: string | null;
  start: string | null;
  end: string | null;
  evidence: string | null;
  /** La note annonce un NOUVEAU poste ici (le poste de la fiche sera remplacé). */
  newPosition: boolean;
  include: boolean;
}

export interface RetypeChange {
  key: string;
  type: "retype";
  linkId: string;
  orgName: string;
  from: RelationKind;
  to: RelationKind;
  endDate: string | null;
  evidence: string | null;
  include: boolean;
}

export interface EndChange {
  key: string;
  type: "end";
  linkId: string;
  orgName: string;
  endDate: string;
  /** « nouveau poste chez Goldman Sachs » */
  because: string;
  include: boolean;
}

export type AffiliationChange = AddChange | RetypeChange | EndChange;

type ResolvedOrg = ExtractedOrg & { orgId: string | null };

/**
 * Liens à proposer pour un contact EXISTANT, d'après les organisations de la
 * note. Rien n'est appliqué ici : Ben coche, puis valide.
 *   - organisation inconnue du contact → ajout ;
 *   - même organisation, même type → rien (capture rejouée = idempotente) ;
 *   - « past » sur une organisation où il est « actuel » (et que la note ne
 *     dit pas actuel aussi) → requalification (actuel → ancien, date de fin) ;
 *   - autre type sur une organisation déjà liée → un lien de plus (stage puis
 *     embauche = deux périodes : un stage ne remplace JAMAIS un poste actuel) ;
 *   - NOUVEAU poste annoncé → ses postes actuels en ENTREPRISE ailleurs sont
 *     proposés « terminés » (fin = début du nouveau poste, sinon aujourd'hui).
 */
export function planAffiliationChanges(
  existing: Affiliation[],
  orgs: ResolvedOrg[],
  todayIso: string,
): AffiliationChange[] {
  const changes: AffiliationChange[] = [];
  const retyped = new Set<string>();
  orgs.forEach((o, i) => {
    const linked = o.orgId ? existing.filter((a) => a.orgId === o.orgId) : [];
    const add = (): AddChange => ({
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
    const current = linked.find((a) => a.relation === "current" && !retyped.has(a.linkId));
    const sameOrg = (x: ResolvedOrg) => (o.orgId !== null && x.orgId === o.orgId) || orgNameKey(x.name) === orgNameKey(o.name);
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

export interface DraftFact {
  key: string;
  kind: FactKind;
  content: string;
  include: boolean;
}

export interface DraftEvent {
  key: string;
  content: string;
  date: string | null;
  reminder: string | null;
  include: boolean;
}

/** Ce que Ben relit, corrige et valide — puis envoie tel quel à `saveCapture`. */
export interface CaptureDraft {
  mode: "new" | "existing";
  /** contact enrichi (mode existing) */
  personId: string | null;
  personName: string;
  note: string;
  summary: string;
  isInteraction: boolean;
  firstName: string;
  lastName: string;
  descriptor: string;
  title: string;
  phone: string;
  email: string;
  metContext: string;
  city: string;
  birthday: { iso: string; hasYear: boolean } | null;
  tags: string[];
  changes: AffiliationChange[];
  facts: DraftFact[];
  events: DraftEvent[];
}

/**
 * Extraction → brouillon. Le contact est reconnu sur le slug proposé par le
 * LLM ET présent dans la base (sinon : nouveau contact, jamais un faux match).
 */
export function draftFromExtraction(
  ex: Extraction,
  note: string,
  contacts: Contact[],
  organizations: Organization[],
  todayIso: string,
): CaptureDraft {
  const match = ex.isExisting && ex.matchedSlug ? contacts.find((c) => c.slug === ex.matchedSlug) ?? null : null;
  const byKey = new Map(organizations.map((o) => [orgNameKey(o.name), o.id]));
  const resolved: ResolvedOrg[] = ex.organizations.map((o) => ({ ...o, orgId: byKey.get(orgNameKey(o.name)) ?? null }));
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

/* ------------------------------------------------------------------ */
/* La lecture arrive après coup : compléter sans rien reprendre       */
/* ------------------------------------------------------------------ */

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Ce par quoi on reconnaît qu'une ligne proposée est déjà dans la liste de la personne. */
const changeIdentity = (c: AffiliationChange): string => (c.type === "add" ? `add:${orgNameKey(c.name)}` : `${c.type}:${c.linkId}`);

/** Liste intacte → celle de la lecture ; liste retouchée → la sienne, plus ce qui lui manque (clés refaites). */
function mergeList<T extends { key: string }>(current: T[], baseline: T[], incoming: T[], identity: (item: T) => string, prefix: string): T[] {
  if (same(current, baseline)) return incoming;
  const have = new Set(current.map(identity));
  const missing = incoming.filter((item) => !have.has(identity(item)));
  return [...current, ...missing.map((item, i) => ({ ...item, key: `${prefix}-plus-${i}` }))];
}

/**
 * La lecture reconnaît un contact existant alors que la personne remplissait un « nouveau
 * contact » : basculer la fiche sur lui écarterait-il ce qu'elle a tapé ? Le nom et le
 * descripteur d'une fiche existante viennent de cette fiche, ses liens repartent des siens.
 */
export function switchWouldDropTyping(current: CaptureDraft, baseline: CaptureDraft, incoming: CaptureDraft): boolean {
  if (incoming.mode === current.mode) return false;
  return (["firstName", "lastName", "descriptor", "changes"] as const).some((k) => !same(current[k], baseline[k]));
}

/**
 * La fiche minimale est déjà à l'écran, la personne a pu la remplir ; la lecture de
 * l'IA arrive (job `capture_extract`). Règle : un champ que la personne n'a PAS touché
 * (égal à `baseline`, la fiche minimale telle qu'affichée) prend la valeur lue ; un
 * champ qu'elle a touché — même pour le vider — garde la sienne. Une liste retouchée
 * est gardée et reçoit seulement les lignes qu'elle n'a pas.
 *
 * Contact existant reconnu par la lecture : la fiche bascule sur lui si rien de tapé n'y
 * perd (`switchWouldDropTyping`). Sinon elle RESTE celle de la personne — complétée quand
 * même, avec ses propres liens (ceux d'un contact existant ne s'y transposent pas) — et
 * c'est elle qui décide de basculer (`switchContact`).
 */
export function mergeDraft(current: CaptureDraft, baseline: CaptureDraft, incoming: CaptureDraft, opts: { switchContact?: boolean } = {}): CaptureDraft {
  const keep = <K extends keyof CaptureDraft>(k: K): CaptureDraft[K] => (same(current[k], baseline[k]) ? incoming[k] : current[k]);
  const fold = (text: string) => foldText(text).trim();
  const stays = !opts.switchContact && switchWouldDropTyping(current, baseline, incoming);
  const who = stays ? current : incoming;
  const changes = stays
    ? current.changes
    : incoming.mode === current.mode
      ? mergeList(current.changes, baseline.changes, incoming.changes, changeIdentity, "change")
      : incoming.changes;
  return {
    mode: who.mode,
    personId: who.personId,
    personName: who.personName,
    note: current.note,
    summary: keep("summary"),
    isInteraction: keep("isInteraction"),
    firstName: keep("firstName"),
    lastName: keep("lastName"),
    descriptor: keep("descriptor"),
    title: keep("title"),
    phone: keep("phone"),
    email: keep("email"),
    metContext: keep("metContext"),
    city: keep("city"),
    birthday: keep("birthday"),
    tags: same(current.tags, baseline.tags) ? incoming.tags : [...current.tags, ...incoming.tags.filter((t) => !current.tags.includes(t))],
    changes,
    facts: mergeList(current.facts, baseline.facts, incoming.facts, (f) => fold(f.content), "fact"),
    events: mergeList(current.events, baseline.events, incoming.events, (e) => fold(e.content), "event"),
  };
}

/** Ce qui manque avant d'enregistrer (bouton désactivé + message). null = prêt. */
export function draftBlocker(d: CaptureDraft): string | null {
  if (d.mode === "new" && !d.firstName.trim() && !d.descriptor.trim()) {
    return "Donne un prénom ou un descripteur (« Recruteuse du forum ») au contact.";
  }
  const vague = d.changes.find((c) => c.type === "add" && c.include && c.relation === null);
  if (vague && vague.type === "add") return `Précise le lien avec ${vague.name}.`;
  return null;
}

/** Rappel d'un événement daté : 3 jours avant, ou aujourd'hui s'il est trop proche ; rien s'il est passé. */
export function reminderDueFor(eventIso: string, todayIso: string): string | null {
  if (eventIso < todayIso) return null;
  const lead = new Date(Date.parse(`${eventIso}T12:00:00Z`) - 3 * 86_400_000).toISOString().slice(0, 10);
  return lead >= todayIso ? lead : todayIso;
}

/* ------------------------------------------------------------------ */
/* Historique : l'interaction datée que chaque capture laisse           */
/* ------------------------------------------------------------------ */

/**
 * Titre de l'interaction posée par une capture → ce que la capture a fait.
 * « Première rencontre » et « Capture » viennent aussi des captures d'avant la fusion ;
 * une interaction ajoutée à la main porte le nom de son type (« Note »…), jamais ceux-ci.
 */
export const CAPTURE_TITLES: Record<string, string> = {
  "Première rencontre": "Nouveau contact",
  "Ajouté depuis une note": "Nouveau contact",
  Capture: "Fiche complétée",
  "Capture · info": "Info ajoutée",
  "Changement de poste": "Changement de poste",
};

export interface CaptureHistoryItem {
  id: string;
  personId: string;
  /** « Nouveau contact », « Fiche complétée », « Changement de poste »… */
  label: string;
  summary: string;
  happenedAt: string;
  createdAt: string;
}

/* ------------------------------------------------------------------ */
/* Extraction de secours, sans LLM (dev local, panne)                 */
/* ------------------------------------------------------------------ */

const ORG_RE = new RegExp(
  String.raw`(stage\s+)?chez\s+(\p{Lu}[\p{L}\p{N}&'’. -]{1,40}?)(?=[,.;!\n]|\s+(?:en|depuis|pendant|il|elle|et)\b|$)`,
  "u",
);

const PHONE_RE = /(?:\+\d{2,3}|00\d{2,3}|0)\s?\d{1,3}(?:[\s.-]?\d{2,3}){3,4}/;
const EMAIL_RE = /[\w.+-]+@[\w-]+\.[\w.-]+/;

/** Première proposition, coupée à un mot entier (≤ 60 caractères), jamais au milieu d'un mot. */
function firstClause(text: string): string {
  const first = (text.split(/[.\n]/)[0] ?? text).trim();
  if (first.length <= 60) return first;
  const cut = first.slice(0, 60);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 20)).replace(/[,;:\s]+$/, "")}…`;
}

/**
 * Heuristique minimale et honnête (IA absente ou saturée) : première phrase
 * comme descripteur, téléphone et e-mail lus tels quels, « chez X » comme
 * organisation (typée « stage » seulement sur « stage chez X », sinon à
 * préciser). AUCUN nom deviné.
 */
export function fallbackExtraction(note: string): Extraction {
  const text = note.trim();
  const m = text.match(ORG_RE);
  const org = m?.[2]?.trim().replace(/[.,]$/, "") ?? null;
  return {
    isExisting: false,
    matchedSlug: null,
    isInteraction: true,
    summary: text,
    firstName: null,
    lastName: null,
    descriptor: firstClause(text) || "Contact sans nom",
    title: null,
    phone: text.match(PHONE_RE)?.[0]?.trim() ?? null,
    phoneCountry: null,
    email: text.match(EMAIL_RE)?.[0] ?? null,
    metContext: null,
    birthday: null,
    city: null,
    organizations: org
      ? [
          {
            name: org,
            kind: "entreprise",
            // « stage chez X » dit le lien ; un simple « chez X » (déjeuner chez X ?) non : à préciser.
            relation: m?.[1] ? "intern" : null,
            role: null,
            start: null,
            end: null,
            newPosition: false,
            quote: m?.[1] ? m[0].trim() : null,
          },
        ]
      : [],
    facts: [],
    events: [],
    tags: [],
  };
}
