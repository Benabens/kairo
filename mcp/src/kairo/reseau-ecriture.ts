/**
 * Écrire dans le Réseau (schéma `reseau`, migrations 013-024, 117, 145) par le MCP — sous le jeton du
 * compte (RLS `owner_id = (select auth.uid())` + verrou du paywall), jamais en service_role.
 *
 * UNE règle, celle de l'app :
 * - la lecture d'une demande est la chaîne de la Capture, copiée de l'app (`npm run sync:reseau` →
 *   `generated/reseau-rules.ts`) : `parseExtraction` (citation vérifiée mot pour mot, sinon lien « à
 *   préciser »), `groundExtraction` (un champ n'entre dans la fiche que s'il est ÉCRIT dans les mots de
 *   la personne), `draftFromExtraction` (organisations rapprochées par nom exact, changements de liens
 *   proposés), `draftBlocker`. Le modèle du client joue le rôle de l'IA de la Capture : il propose, la
 *   note décide ;
 * - les écritures reprennent À L'IDENTIQUE les actions serveur de l'app (`reseau/actions.ts` :
 *   `saveCapture`, `updateContact`, `setContactTie`, `addInteraction`) — même nettoyage, mêmes bornes,
 *   même journal d'annulation (tout ou rien). Le témoin `reseau-ecriture.test.mts` exécute les VRAIES
 *   actions de l'app contre le faux Supabase et compare les lignes.
 *
 * Ce qui est lu sans jamais ressortir : e-mail, téléphone, profil LinkedIn (rapprochement d'un
 * doublon, « seulement si vide »), résumé (« seulement si vide »). Aucun envoi, aucun appel à LinkedIn,
 * rien vers un modèle.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { KairoError } from "../core/errors.js";
import { ENFANTS_CONTACT, ENFANTS_ORGANISATION, RESEAU_DATEES, type UniteJournal } from "./annulation.js";
import { writeError } from "./ecritures.js";
import * as rules from "./generated/reseau-rules.js";
import { lireOuAbsent } from "./lecture.js";
import { RELATION_FR } from "./reseau.js";
import { personText } from "./ressources.js";
import { inline } from "./tiers.js";

// ------------------------------------------------------------ valeurs et règles de l'app (façade typée)

export type RelationKind = "current" | "intern" | "past" | "knows_someone";
export type OrgKind = "entreprise" | "école" | "club" | "event";
export type InteractionKind = "rencontre" | "message" | "call" | "note";
export type TieKind = "famille" | "ami" | "camarade" | "collegue" | "connaissance" | "de_nom";

export const RELATION_KINDS = rules.RELATION_KINDS as readonly RelationKind[] as [RelationKind, ...RelationKind[]];
export const ORG_KINDS = rules.ORG_KINDS as readonly OrgKind[] as [OrgKind, ...OrgKind[]];
export const INTERACTION_KINDS = rules.INTERACTION_KINDS as readonly InteractionKind[] as [InteractionKind, ...InteractionKind[]];
export const TIE_KINDS = rules.TIE_KINDS as readonly TieKind[] as [TieKind, ...TieKind[]];

/**
 * Libellés de la fiche (`reseau/labels.ts`). Ce fichier n'entre pas dans la copie (il importe la
 * configuration de l'app) : recopiés ici, prouvés égaux par le témoin de parité.
 */
export const INTERACTION_LABELS: Record<InteractionKind, string> = {
  rencontre: "Rencontre",
  message: "Message",
  call: "Appel",
  note: "Note",
};
export const TIE_LABELS: Record<TieKind, string> = {
  famille: "famille",
  ami: "ami·e proche",
  camarade: "camarade de promo",
  collegue: "collègue",
  connaissance: "connaissance",
  de_nom: "connu·e de nom",
};

export interface Affiliation {
  linkId: string;
  orgId: string;
  orgName: string;
  orgKind: OrgKind;
  relation: RelationKind | null;
  role: string | null;
  startDate: string | null;
  endDate: string | null;
  isPrimary: boolean;
  evidence: string | null;
}

/** Ce que les fonctions de la Capture lisent d'un contact (`reseau/types.ts` `Contact`). */
export interface CaptureContact {
  id: string;
  slug: string;
  firstName: string | null;
  lastName: string | null;
  descriptor: string | null;
  name: string;
  nameKnown: boolean;
  affiliations: Affiliation[];
}

export interface ExtractedOrg {
  name: string;
  kind: OrgKind;
  relation: RelationKind | null;
  role: string | null;
  start: string | null;
  end: string | null;
  newPosition: boolean;
  quote: string | null;
}

export interface Extraction {
  isExisting: boolean;
  matchedSlug: string | null;
  isInteraction: boolean;
  summary: string;
  firstName: string | null;
  lastName: string | null;
  descriptor: string | null;
  title: string | null;
  phone: string | null;
  phoneCountry: string | null;
  email: string | null;
  metContext: string | null;
  birthday: { iso: string; hasYear: boolean } | null;
  city: string | null;
  organizations: ExtractedOrg[];
  facts: { kind: string; content: string }[];
  events: { content: string; date: string | null; reminder: string | null }[];
  tags: string[];
}

export type AffiliationChange =
  | {
      key: string;
      type: "add";
      name: string;
      kind: OrgKind;
      orgId: string | null;
      relation: RelationKind | null;
      role: string | null;
      start: string | null;
      end: string | null;
      evidence: string | null;
      newPosition: boolean;
      include: boolean;
    }
  | {
      key: string;
      type: "retype";
      linkId: string;
      orgName: string;
      from: RelationKind | null;
      to: RelationKind;
      endDate: string | null;
      evidence: string | null;
      include: boolean;
    }
  | { key: string; type: "end"; linkId: string; orgName: string; endDate: string; because: string; include: boolean };

/** Le brouillon que l'écran de la Capture fait valider (`CaptureDraft`). */
export interface CaptureDraft {
  mode: "new" | "existing";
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
  facts: { key: string; kind: string; content: string; include: boolean }[];
  events: { key: string; content: string; date: string | null; reminder: string | null; include: boolean }[];
}

export const normalizePhone = rules.normalizePhone as (raw: string, hint?: string | null) => { e164: string; display: string };
export const displayName = rules.displayName as (p: { firstName: string | null; lastName: string | null; descriptor: string | null }) => {
  name: string;
  nameKnown: boolean;
};
export const slugFor = rules.slugFor as (base: string, taken: Set<string>) => string;
export const orgNameKey = rules.orgNameKey as (name: string) => string;
export const quoteFound = rules.quoteFound as (note: string, quote: string | null | undefined, organization?: string | null) => boolean;
export const relationFromDb = rules.relationFromDb as (value: string | null | undefined) => RelationKind | null;
export const relationLabel = rules.relationLabel as (r: RelationKind | null, orgKind?: OrgKind) => string;
const primaryToSet = rules.primaryToSet as (
  links: { id: string; relation_kind: string | null | undefined; is_primary: boolean }[],
) => string | null;
const linkedinProfileUrl = rules.linkedinProfileUrl as (raw: unknown) => string | null;
const cleanEmail = rules.cleanEmail as (raw: unknown) => string | null;
const parseExtraction = rules.parseExtraction as (raw: unknown, note: string) => Extraction;
const groundExtraction = rules.groundExtraction as (
  ex: Extraction,
  note: string,
  contacts: CaptureContact[],
  organizations: { id: string; name: string; kind: OrgKind }[],
) => Extraction;
const draftFromExtraction = rules.draftFromExtraction as (
  ex: Extraction,
  note: string,
  contacts: CaptureContact[],
  organizations: { id: string; name: string; kind: OrgKind }[],
  todayIso: string,
) => CaptureDraft;
export const draftBlocker = rules.draftBlocker as (d: CaptureDraft) => string | null;

// ------------------------------------------------------------ nettoyage (copie de `reseau/actions.ts`, prouvée par le témoin)

export const clean = (v: unknown, max = 400): string | null => {
  if (typeof v !== "string") return null;
  const s = v.trim().replace(/\s+/g, " ");
  return s ? s.slice(0, max) : null;
};
export const cleanText = (v: unknown, max = 4000): string | null => {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return s ? s.slice(0, max) : null;
};
export const isoDay = (v: unknown): string | null =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`)) ? v : null;

/** `updateContact` : une adresse sans schéma reçoit `https://`. */
export function linkedinUrlOf(raw: unknown): string | null {
  const u = clean(raw, 300);
  return u && /^https?:\/\//i.test(u) ? u : u ? `https://${u}` : null;
}

const PARIS_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" });
/** « Aujourd'hui » des actions du Réseau (date de Paris), lu sur l'horloge du MCP. */
export const parisDay = (now: Date): string => PARIS_DAY.format(now);

// ------------------------------------------------------------ lectures (RLS du compte)

const PERSON_COLUMNS =
  "id,slug,first_name,last_name,descriptor,title,location,phone,email,linkedin_url,met_context,summary,tags,birthday,birthday_has_year,last_contact_at,tie_kind,tie_label";
const LINK_COLUMNS = "id,person_id,org_id,role,relation_kind,start_date,end_date,is_primary,evidence,created_at";

export interface PersonRow {
  id: string;
  slug: string;
  first_name: string | null;
  last_name: string | null;
  descriptor: string | null;
  title: string | null;
  location: string | null;
  phone: string | null;
  email: string | null;
  linkedin_url: string | null;
  met_context: string | null;
  summary: string | null;
  tags: string[] | null;
  birthday: string | null;
  birthday_has_year: boolean | null;
  last_contact_at: string | null;
  tie_kind: string | null;
  tie_label: string | null;
}
export interface OrgRow {
  id: string;
  name: string;
  kind: string | null;
}
export interface LinkRow {
  id: string;
  person_id: string;
  org_id: string;
  role: string | null;
  relation_kind: string | null;
  start_date: string | null;
  end_date: string | null;
  is_primary: boolean | null;
  evidence: string | null;
  created_at: string | null;
}
export interface Reseau {
  people: PersonRow[];
  orgs: OrgRow[];
  aliases: { organization_id: string; match_key: string }[];
  links: LinkRow[];
}

const orgKindOf = (k: unknown): OrgKind => (ORG_KINDS.includes(k as OrgKind) ? (k as OrgKind) : "entreprise");

/** Le Réseau du compte (fiches, organisations, alias explicites, liens) ; null = pas lisible sur ce compte. */
export async function readReseau(sb: SupabaseClient): Promise<Reseau | null> {
  const t = sb.schema("reseau");
  const [people, orgs, aliases, links] = await Promise.all([
    lireOuAbsent<PersonRow>(() => t.from("person").select(PERSON_COLUMNS).limit(5000)),
    lireOuAbsent<OrgRow>(() => t.from("organization").select("id,name,kind").limit(5000)),
    lireOuAbsent<{ organization_id: string; match_key: string }>(() =>
      t.from("organization_alias").select("organization_id,match_key").limit(10000),
    ),
    lireOuAbsent<LinkRow>(() => t.from("person_organization").select(LINK_COLUMNS).order("created_at").limit(10000)),
  ]);
  if (!people.disponible || !orgs.disponible || !links.disponible) return null;
  return { people: people.rows, orgs: orgs.rows, aliases: aliases.rows, links: links.rows };
}

export function personOf(r: Reseau, id: string): PersonRow {
  const p = r.people.find((x) => x.id === id);
  if (!p) throw new KairoError("introuvable", "Contact introuvable dans ton Réseau.");
  return p;
}

export function affiliationsOf(r: Reseau, personId: string): Affiliation[] {
  const orgs = new Map(r.orgs.map((o) => [o.id, o]));
  return r.links
    .filter((l) => l.person_id === personId && orgs.has(l.org_id))
    .map((l) => {
      const o = orgs.get(l.org_id) as OrgRow;
      return {
        linkId: l.id,
        orgId: o.id,
        orgName: o.name,
        orgKind: orgKindOf(o.kind),
        relation: relationFromDb(l.relation_kind),
        role: l.role,
        startDate: l.start_date,
        endDate: l.end_date,
        isPrimary: l.is_primary === true,
        evidence: l.evidence,
      };
    });
}

function captureContacts(r: Reseau): CaptureContact[] {
  return r.people.map((p) => ({
    id: p.id,
    slug: p.slug,
    firstName: p.first_name,
    lastName: p.last_name,
    descriptor: p.descriptor,
    ...displayName({ firstName: p.first_name, lastName: p.last_name, descriptor: p.descriptor }),
    affiliations: affiliationsOf(r, p.id),
  }));
}

const captureOrgs = (r: Reseau) => r.orgs.map((o) => ({ id: o.id, name: o.name, kind: orgKindOf(o.kind) }));

export const nameOf = (p: Pick<PersonRow, "first_name" | "last_name" | "descriptor">): string =>
  inline(displayName({ firstName: p.first_name, lastName: p.last_name, descriptor: p.descriptor }).name, 120) || "Contact sans nom";

/** Le lien tel que le dit l'outil de lecture `contacts` (« y travaille », « lien à préciser »…). */
export const lienFr = (r: RelationKind | null): string => (r ? (RELATION_FR[r] ?? "lien à préciser") : "lien à préciser");

/** Ce qu'un outil rend d'un contact : jamais une coordonnée, une note ni un résumé. */
export interface ContactRef {
  id: string;
  nom: string;
  intitule: string | null;
  organisations: { nom: string; lien: string; role: string | null; principale: boolean }[];
}

export function contactRef(r: Reseau, personId: string): ContactRef {
  const p = personOf(r, personId);
  return {
    id: p.id,
    nom: nameOf(p),
    intitule: personText(p.title, 160),
    organisations: affiliationsOf(r, personId)
      .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary))
      .map((a) => ({ nom: inline(a.orgName, 120), lien: lienFr(a.relation), role: personText(a.role, 120), principale: a.isPrimary })),
  };
}

/** « Paul Martin (Trader · Optiver) » : de quoi reconnaître une fiche, sans coordonnée. */
export function contactLabel(r: Reseau, p: PersonRow): string {
  const head = affiliationsOf(r, p.id).find((a) => a.relation === "current") ?? null;
  const bits = [personText(p.title, 80), head ? inline(head.orgName, 80) : null].filter(Boolean).join(" · ");
  return `${nameOf(p)}${bits ? ` (${bits})` : ""}`;
}

// ------------------------------------------------------------ organisations : nom exact ou alias explicite, jamais de ressemblance

/** Toutes les clés d'une organisation : son nom et ses alias explicites (`organization_alias`). */
function orgKeys(r: Reseau, orgId: string): Set<string> {
  const o = r.orgs.find((x) => x.id === orgId);
  return new Set([...(o ? [orgNameKey(o.name)] : []), ...r.aliases.filter((a) => a.organization_id === orgId).map((a) => a.match_key)]);
}

/**
 * L'organisation existante que désigne un nom : nom normalisé égal (`ensureOrg` de l'app), sinon
 * alias EXPLICITE posé par la personne (« QRT » → « Qube Research & Technologies », si elle les a liés).
 * Jamais par ressemblance. null = nouvelle organisation.
 */
export function existingOrg(r: Reseau, name: string): OrgRow | null {
  const key = orgNameKey(name);
  if (!key) return null;
  const byName = r.orgs.find((o) => orgNameKey(o.name) === key);
  if (byName) return byName;
  const ids = [...new Set(r.aliases.filter((a) => a.match_key === key).map((a) => a.organization_id))];
  return ids.length === 1 ? (r.orgs.find((o) => o.id === ids[0]) ?? null) : null;
}

// ------------------------------------------------------------ doublons : l'identité stricte du carnet (147)

export type Raison = "linkedin" | "email" | "nom_et_organisation" | "meme_nom";
export const RAISON_FR: Record<Raison, string> = {
  linkedin: "même profil LinkedIn",
  email: "même e-mail",
  nom_et_organisation: "même nom et même organisation",
  meme_nom: "même nom",
};

/**
 * Une fiche du Réseau est-elle déjà cette personne ? Règle de l'app pour reconnaître quelqu'un sans le
 * deviner (`reseau_carnet_import`, 147) : même profil LinkedIn, même e-mail, ou même nom ET même
 * organisation (nom ou alias explicite). Un seul candidat : c'est elle (`strict`). Sinon — plusieurs
 * candidats, ou seulement le même nom (`homonymes`) — c'est à la personne de dire, jamais à Kairo.
 */
export function sameContact(
  r: Reseau,
  who: { name: string; nameKnown: boolean; email: string | null; linkedin: string | null; orgs: string[] },
): { strict: { person: PersonRow; raison: Raison }[]; homonymes: PersonRow[] } {
  const email = cleanEmail(who.email);
  const linkedin = linkedinProfileUrl(linkedinUrlOf(who.linkedin));
  const nameKey = orgNameKey(who.name);
  const wanted = new Set<string>();
  for (const n of who.orgs) {
    const k = orgNameKey(n);
    if (!k) continue;
    wanted.add(k);
    const o = existingOrg(r, n);
    if (o) for (const x of orgKeys(r, o.id)) wanted.add(x);
  }
  const strict: { person: PersonRow; raison: Raison }[] = [];
  const homonymes: PersonRow[] = [];
  for (const p of r.people) {
    const shown = displayName({ firstName: p.first_name, lastName: p.last_name, descriptor: p.descriptor });
    const sameName = nameKey !== "" && orgNameKey(shown.name) === nameKey;
    let raison: Raison | null = null;
    if (linkedin && linkedinProfileUrl(linkedinUrlOf(p.linkedin_url)) === linkedin) raison = "linkedin";
    else if (email && cleanEmail(p.email) === email) raison = "email";
    else if (sameName && who.nameKnown && shown.nameKnown && wanted.size > 0) {
      const theirs = r.links.filter((l) => l.person_id === p.id).flatMap((l) => [...orgKeys(r, l.org_id)]);
      if (theirs.some((k) => wanted.has(k))) raison = "nom_et_organisation";
    }
    if (raison) strict.push({ person: p, raison });
    else if (sameName) homonymes.push(p);
  }
  return { strict, homonymes };
}

// ------------------------------------------------------------ lecture d'une demande : la chaîne de la Capture

/** Une organisation telle que l'assistant la transmet (les mots de la personne, jamais complétés). */
export interface OrgSaisie {
  nom: string;
  type?: OrgKind;
  lien?: RelationKind;
  citation?: string;
  role?: string;
  debut?: string;
  fin?: string;
  nouveau_poste?: boolean;
}

/** Ce que l'assistant transmet d'un contact. `note` = les mots de la personne, recopiés : ils décident. */
export interface Saisie {
  note: string;
  resume?: string;
  prenom?: string;
  nom?: string;
  descripteur?: string;
  poste?: string;
  ville?: string;
  rencontre?: string;
  email?: string;
  telephone?: string;
  telephone_pays?: string;
  echange?: boolean;
  organisations?: OrgSaisie[];
}

/** La saisie, sous la forme exacte de la réponse attendue de l'IA de la Capture (`EXTRACTION_SCHEMA`). */
function rawOf(s: Saisie, matchedSlug: string | null): Record<string, unknown> {
  return {
    is_existing_contact: matchedSlug !== null,
    matched_slug: matchedSlug,
    is_interaction: s.echange === true,
    summary_clean: s.resume ?? null,
    first_name: s.prenom ?? null,
    last_name: s.nom ?? null,
    descriptor: s.descripteur ?? null,
    title: s.poste ?? null,
    phone: s.telephone ?? null,
    phone_country_hint: s.telephone_pays ?? null,
    email: s.email ?? null,
    met_context: s.rencontre ?? null,
    birthday: null,
    city: s.ville ?? null,
    organizations: (s.organisations ?? []).map((o) => ({
      name: o.nom,
      kind: o.type ?? "entreprise",
      relation: o.lien ?? null,
      role: o.role ?? null,
      start: o.debut ?? null,
      end: o.fin ?? null,
      new_position: o.nouveau_poste === true,
      quote: o.citation ?? null,
    })),
    facts: [],
    events: [],
    suggested_tags: [],
  };
}

export interface Lecture {
  ex: Extraction;
  /** Ce qui a été transmis mais n'est pas repris, et pourquoi (dit à la personne avant d'écrire). */
  ecartes: string[];
}

/**
 * La demande lue comme une note de la Capture. `existing` = la fiche désignée (par la personne ou
 * par l'identité stricte) : la lecture la complète, elle n'en crée pas une seconde. `fromKairo` =
 * noms d'organisation que Kairo fournit lui-même (l'entreprise d'une candidature) : gardés comme une
 * organisation déjà connue du compte, même absents de la note — le type du lien, lui, reste prouvé
 * par la citation.
 */
export function lire(r: Reseau, s: Saisie, existing: PersonRow | null = null, fromKairo: string[] = []): Lecture {
  const note = s.note;
  const parsed = parseExtraction(rawOf(s, existing?.slug ?? null), note);
  const known = [...captureOrgs(r), ...fromKairo.map((name, i) => ({ id: `kairo:${i}`, name, kind: "entreprise" as OrgKind }))];
  let ex = groundExtraction(parsed, note, captureContacts(r), known);
  if (existing) ex = { ...ex, isExisting: true, matchedSlug: existing.slug };
  // Organisation désignée par un alias explicite : c'est elle (son nom de fiche), pas une nouvelle.
  ex = {
    ...ex,
    organizations: ex.organizations.map((o) => {
      const known = existingOrg(r, o.name);
      return known ? { ...o, name: known.name, kind: orgKindOf(known.kind) } : o;
    }),
  };
  const ecartes: string[] = [];
  if (s.prenom && !ex.firstName && !existing) ecartes.push("prénom et nom (absents de tes mots : la fiche prend un descripteur)");
  else if (s.nom && !ex.lastName && !existing) ecartes.push("nom de famille (absent de tes mots)");
  if (s.poste && !ex.title) ecartes.push("poste (absent de tes mots)");
  if (s.telephone && !ex.phone) ecartes.push("téléphone (absent de tes mots)");
  if (s.email && !ex.email) ecartes.push("e-mail (absent de tes mots)");
  if (s.ville && !ex.city) ecartes.push("ville (absente de tes mots)");
  for (const o of s.organisations ?? []) {
    const kept = parsed.organizations.find((x) => orgNameKey(x.name) === orgNameKey(o.nom));
    const grounded = ex.organizations.find(
      (x) => kept && (orgNameKey(x.name) === orgNameKey(kept.name) || existingOrg(r, kept.name)?.name === x.name),
    );
    if (!kept || !grounded) {
      ecartes.push(`organisation « ${inline(o.nom, 80)} » (absente de tes mots)`);
      continue;
    }
    if (o.lien && kept.relation === null) {
      ecartes.push(`type du lien avec ${inline(o.nom, 80)} : ta citation n'est pas dans tes mots, le lien reste « à préciser »`);
    }
    if (o.role && !grounded.role) ecartes.push(`rôle chez ${inline(o.nom, 80)} (absent de tes mots)`);
    if ((o.debut && !grounded.start) || (o.fin && !grounded.end))
      ecartes.push(`dates chez ${inline(o.nom, 80)} (année absente de tes mots)`);
  }
  return { ex, ecartes };
}

/** Le brouillon de la Capture pour cette lecture (contact nouveau ou fiche existante). */
export function brouillon(r: Reseau, l: Lecture, note: string, today: string): CaptureDraft {
  return draftFromExtraction(l.ex, note, captureContacts(r), captureOrgs(r), today);
}

/** Le profil LinkedIn ne vaut que s'il est écrit dans les mots de la personne (son identifiant au moins). */
export function linkedinSaid(note: string, raw: string | undefined): string | null {
  if (!raw) return null;
  const url = linkedinUrlOf(raw);
  const key = linkedinProfileUrl(url);
  const slug = key ? decodeURIComponent(key.slice("https://www.linkedin.com/in/".length)) : null;
  if (!url || !slug) return null;
  return note.toLowerCase().includes(slug) ? url : null;
}

// ------------------------------------------------------------ écritures (copie de `reseau/actions.ts`)

type DbErr = { message: string; code?: string };

/** Erreur PostgREST d'une écriture du Réseau, dans les mots de l'écran (`friendly` de l'app). */
export function reseauError(error: DbErr): KairoError {
  const msg = error.message ?? "";
  const logDetail = `${error.code ?? ""} ${msg}`;
  if (/organization_owner_name_idx/i.test(msg))
    return new KairoError("conflit", "Une organisation porte déjà ce nom : réessaie.", { logDetail });
  if (/relation_kind/i.test(msg) && /not-null|null value/i.test(msg)) {
    return new KairoError(
      "indisponible",
      "Cette base n'accepte pas encore un lien « à préciser » (migration 117) : rien n'a été enregistré.",
      { logDetail },
    );
  }
  if (/\b(tie_kind|tie_label|source_kind)\b/i.test(msg) && /column|colonne|schema cache/i.test(msg)) {
    return new KairoError("indisponible", "La migration 145 n'est pas encore appliquée sur ce compte : rien n'a été enregistré.", {
      logDetail,
    });
  }
  if (error.code === "23505") {
    return new KairoError("conflit", "Ton Réseau vient d'être modifié ailleurs : relance la demande.", { logDetail });
  }
  return writeError(error);
}

async function exec<T = unknown>(fn: () => PromiseLike<{ data: unknown; error: DbErr | null }>): Promise<T> {
  const r = await fn();
  if (r.error) throw reseauError(r.error);
  return r.data as T;
}

type Undo = () => PromiseLike<unknown>;

/** Ce que le MCP ajoute à la fiche en plus de la Capture : ce que la fiche de l'app saisit (seulement si vide). */
export interface Extras {
  linkedin: string | null;
  tie: { kind: TieKind; label: string | null } | null;
}

async function ensureOrg(
  sb: SupabaseClient,
  ownerId: string,
  name: string,
  kind: OrgKind,
  cache: Map<string, string>,
  undo: Undo[],
  journal?: UniteJournal,
) {
  const key = orgNameKey(name);
  if (!key) throw new KairoError("entree_invalide", "Nom d'organisation vide.");
  const found = cache.get(key);
  if (found) return found;
  const t = sb.schema("reseau");
  const row = { name: clean(name, 120), kind: ORG_KINDS.includes(kind) ? kind : "entreprise" };
  const created = await exec<{ id: string }>(() =>
    t
      .from("organization")
      .insert({ owner_id: ownerId, ...row })
      .select("id")
      .single(),
  );
  undo.push(() => t.from("organization").delete().eq("id", created.id));
  journal?.ajout("reseau.organization", created.id, { ecrit: row, sans_enfants: ENFANTS_ORGANISATION });
  cache.set(key, created.id);
  return created.id;
}

interface AffiliationInput {
  orgId: string | null;
  orgName: string | null;
  orgKind: OrgKind;
  relation: RelationKind | null;
  role: string | null;
  startDate: string | null;
  endDate: string | null;
  evidence: string | null;
}

async function insertLink(
  sb: SupabaseClient,
  ownerId: string,
  personId: string,
  a: AffiliationInput,
  cache: Map<string, string>,
  undo: Undo[],
  journal?: UniteJournal,
) {
  if (a.relation !== null && !RELATION_KINDS.includes(a.relation)) throw new KairoError("entree_invalide", "Type de lien invalide.");
  const orgId = a.orgId ?? (a.orgName ? await ensureOrg(sb, ownerId, a.orgName, a.orgKind, cache, undo, journal) : null);
  if (!orgId) throw new KairoError("entree_invalide", "Organisation manquante.");
  const t = sb.schema("reseau");
  let isPrimary = false;
  if (a.relation === "current") {
    const cur = await exec<{ id: string }[]>(() =>
      t.from("person_organization").select("id").eq("person_id", personId).eq("is_primary", true),
    );
    isPrimary = cur.length === 0;
  }
  const row = await exec<{ id: string }>(() =>
    t
      .from("person_organization")
      .insert({
        owner_id: ownerId,
        person_id: personId,
        org_id: orgId,
        relation_kind: a.relation,
        role: clean(a.role, 120),
        start_date: isoDay(a.startDate),
        end_date: a.relation === "current" ? null : isoDay(a.endDate),
        evidence: clean(a.evidence, 400),
        is_primary: isPrimary,
      })
      .select("id")
      .single(),
  );
  undo.push(() => t.from("person_organization").delete().eq("id", row.id));
  // Garde : son `updated_at` final (`relire`, en fin d'écriture).
  journal?.ajout("reseau.person_organization", row.id);
  return row.id;
}

async function ensurePrimary(sb: SupabaseClient, personId: string, journal?: UniteJournal) {
  const t = sb.schema("reseau");
  const links = await exec<{ id: string; relation_kind: string | null; is_primary: boolean }[]>(() =>
    t.from("person_organization").select("id, relation_kind, is_primary").eq("person_id", personId).order("created_at"),
  );
  const promote = primaryToSet(links);
  if (promote) {
    await exec(() => t.from("person_organization").update({ is_primary: true }).eq("id", promote));
    journal?.modification("reseau.person_organization", promote, { is_primary: false }, { is_primary: true });
  }
}

/** Changements de liens VALIDÉS par la personne (`applyChanges`), chacun annulable. */
async function applyChanges(
  sb: SupabaseClient,
  ownerId: string,
  personId: string,
  changes: AffiliationChange[],
  day: string,
  undo: Undo[],
  journal?: UniteJournal,
) {
  const t = sb.schema("reseau");
  const rows = await exec<{ id: string; name: string }[]>(() => t.from("organization").select("id, name"));
  const cache = new Map(rows.map((o) => [orgNameKey(o.name), o.id]));
  /** Lit l'état d'avant du lien (inverse en cas d'échec), écrit `patch`, le note au journal. */
  const rewrite = async (linkId: string, patch: Record<string, unknown>) => {
    const before = await restore(linkId);
    await exec(() => t.from("person_organization").update(patch).eq("id", linkId).eq("person_id", personId));
    journal?.modification(
      "reseau.person_organization",
      linkId,
      Object.fromEntries(Object.keys(patch).map((k) => [k, before[k as keyof typeof before] ?? null])),
      patch,
    );
  };
  const restore = async (linkId: string) => {
    const prev = await exec<Record<string, unknown> | null>(() =>
      t
        .from("person_organization")
        .select("relation_kind, end_date, is_primary, evidence")
        .eq("id", linkId)
        .eq("person_id", personId)
        .maybeSingle(),
    );
    if (!prev) throw new KairoError("conflit", "Lien introuvable : la fiche a changé, relance la demande.");
    const before = {
      relation_kind: prev.relation_kind ?? null,
      end_date: prev.end_date ?? null,
      is_primary: prev.is_primary ?? false,
      evidence: prev.evidence ?? null,
    };
    undo.push(() => t.from("person_organization").update(before).eq("id", linkId));
    return before;
  };
  for (const ch of changes) {
    if (!ch.include) continue;
    if (ch.type === "end") {
      await rewrite(ch.linkId, { relation_kind: "past", end_date: isoDay(ch.endDate) ?? day, is_primary: false });
    } else if (ch.type === "retype") {
      if (!RELATION_KINDS.includes(ch.to)) throw new KairoError("entree_invalide", "Type de lien invalide.");
      await rewrite(ch.linkId, {
        relation_kind: ch.to,
        end_date: isoDay(ch.endDate),
        is_primary: false,
        ...(ch.evidence ? { evidence: clean(ch.evidence, 400) } : {}),
      });
    }
  }
  for (const ch of changes) {
    if (!ch.include || ch.type !== "add") continue;
    await insertLink(
      sb,
      ownerId,
      personId,
      {
        orgId: ch.orgId,
        orgName: ch.name,
        orgKind: ch.kind,
        relation: ch.relation,
        role: ch.role,
        startDate: ch.start,
        endDate: ch.end,
        evidence: ch.evidence,
      },
      cache,
      undo,
      journal,
    );
  }
  await ensurePrimary(sb, personId, journal);
}

/**
 * Enregistre un brouillon VALIDÉ par la personne — `saveCapture` de l'app, ligne pour ligne. Nouveau
 * contact : fiche, liens typés, première trace datée. Fiche existante : champs VIDES complétés, jamais
 * écrasés (sauf le poste d'un nouveau poste), liens cochés, note datée. Tout ou rien : chaque écriture
 * pose son inverse ; au premier échec, tout ce qui a été écrit est défait.
 *
 * `extras` : ce que la fiche de l'app saisit à part (`updateContact` pour le profil LinkedIn,
 * `setContactTie` pour « Pour toi ») — posé dans la même écriture, seulement si la fiche ne l'a pas.
 */
export async function saveDraft(
  sb: SupabaseClient,
  ownerId: string,
  draft: CaptureDraft,
  day: string,
  extras: Extras = { linkedin: null, tie: null },
  journal?: UniteJournal,
): Promise<{ id: string; slug: string }> {
  const blocker = draftBlocker(draft);
  if (blocker) throw new KairoError("entree_invalide", blocker);
  const t = sb.schema("reseau");
  const undo: Undo[] = [];
  const tags = [...new Set((draft.tags ?? []).map((x) => x.trim().toLocaleLowerCase("fr")).filter(Boolean))].slice(0, 12);
  const phone = clean(draft.phone, 40);
  const e164 = phone ? normalizePhone(phone).e164 : null;
  const title = clean(draft.title, 120);
  const summary = cleanText(draft.summary, 2000);
  const bday = draft.birthday && isoDay(draft.birthday.iso) ? draft.birthday : null;
  const jobChange = draft.changes.some((ch) => ch.include && ch.type === "add" && ch.relation === "current" && ch.newPosition);
  const linkedin = linkedinUrlOf(extras.linkedin);
  const tie =
    extras.tie && TIE_KINDS.includes(extras.tie.kind) ? { tie_kind: extras.tie.kind, tie_label: clean(extras.tie.label, 60) } : null;

  let personId = "";
  let slug = "";
  try {
    if (draft.mode === "existing" && draft.personId) {
      const p = await exec<(PersonRow & Record<string, unknown>) | null>(() =>
        t
          .from("person")
          .select(
            "id, slug, tags, phone, email, title, location, birthday, birthday_has_year, met_context, summary, last_contact_at, linkedin_url, tie_kind, tie_label",
          )
          .eq("id", draft.personId as string)
          .maybeSingle(),
      );
      if (!p) throw new KairoError("introuvable", "Contact introuvable dans ton Réseau.");
      personId = p.id;
      slug = p.slug;
      const update: Record<string, unknown> = { tags: [...new Set([...(p.tags ?? []), ...tags])] };
      if (!p.phone && e164) update.phone = e164;
      if (!p.email && clean(draft.email)) update.email = clean(draft.email, 160);
      if (title && (!p.title || jobChange)) update.title = title;
      if (!p.location && clean(draft.city)) update.location = clean(draft.city, 120);
      if (!p.birthday && bday) {
        update.birthday = bday.iso;
        update.birthday_has_year = bday.hasYear;
      }
      if (!p.met_context && clean(draft.metContext)) update.met_context = clean(draft.metContext, 300);
      if (!p.summary && summary) update.summary = summary;
      if (draft.isInteraction && (!p.last_contact_at || p.last_contact_at < day)) update.last_contact_at = day;
      if (!p.linkedin_url && linkedin) update.linkedin_url = linkedin;
      if (!p.tie_kind && tie) Object.assign(update, tie);
      const previous = Object.fromEntries(Object.keys(update).map((k) => [k, p[k] ?? null]));
      await exec(() => t.from("person").update(update).eq("id", personId));
      undo.push(() => t.from("person").update(previous).eq("id", personId));
      journal?.modification("reseau.person", personId, previous, update);
    } else {
      const first = clean(draft.firstName, 80);
      const last = clean(draft.lastName, 80);
      const taken = new Set((await exec<{ slug: string }[]>(() => t.from("person").select("slug"))).map((x) => x.slug));
      const name = [first, last].filter(Boolean).join(" ") || clean(draft.descriptor, 120) || "contact";
      const inserted = await exec<{ id: string; slug: string }>(() =>
        t
          .from("person")
          .insert({
            owner_id: ownerId,
            slug: slugFor(name, taken),
            first_name: first,
            last_name: last,
            descriptor: first ? null : clean(draft.descriptor, 120),
            title,
            location: clean(draft.city, 120),
            phone: e164,
            email: clean(draft.email, 160),
            met_context: clean(draft.metContext, 300),
            met_on: draft.isInteraction ? day : null,
            summary,
            tags,
            birthday: bday?.iso ?? null,
            birthday_has_year: bday?.hasYear ?? false,
            last_contact_at: draft.isInteraction ? day : null,
            avatar_cluster: "slate",
            ...(linkedin ? { linkedin_url: linkedin } : {}),
            ...(tie ?? {}),
          })
          .select("id, slug")
          .single(),
      );
      personId = inserted.id;
      slug = inserted.slug;
      // Défaire la fiche défait tout ce qui y pend (liens, interactions : cascade).
      undo.push(() => t.from("person").delete().eq("id", personId));
      journal?.ajout("reseau.person", personId, { sans_enfants: ENFANTS_CONTACT });
    }

    await applyChanges(sb, ownerId, personId, draft.changes, day, undo, journal);

    // La trace datée : une rencontre (nouveau), un échange (existant) ou une note (info lue).
    const interaction =
      draft.mode === "new"
        ? { kind: draft.isInteraction ? "rencontre" : "note", title: draft.isInteraction ? "Première rencontre" : "Ajouté depuis une note" }
        : draft.isInteraction
          ? { kind: "note", title: "Capture" }
          : { kind: "note", title: jobChange ? "Changement de poste" : "Capture · info" };
    const trace = { kind: interaction.kind, title: interaction.title, content: summary ?? cleanText(draft.note, 4000), happened_at: day };
    const inter = await exec<{ id: string }>(() =>
      t
        .from("interaction")
        .insert({ owner_id: ownerId, person_id: personId, ...trace })
        .select("id")
        .single(),
    );
    undo.push(() => t.from("interaction").delete().eq("id", inter.id));
    journal?.ajout("reseau.interaction", inter.id, { ecrit: trace });
    await journal?.relire(sb, RESEAU_DATEES);
  } catch (err) {
    for (const u of undo.reverse()) {
      try {
        await u();
      } catch {
        // Annulation incomplète : l'erreur d'origine reste celle qui est dite.
      }
    }
    throw err;
  }
  return { id: personId, slug };
}

/**
 * Corrige une fiche comme le formulaire « Modifier » de l'app (`updateContact`) : seuls les champs
 * changés partent. Le MCP n'y met jamais une valeur vide (règle de Kairo : ce que la personne a écrit
 * n'est jamais remplacé par du vide) — un champ absent, ou vide après nettoyage, n'est pas touché.
 */
export interface ContactPatch {
  firstName?: string;
  lastName?: string;
  descriptor?: string;
  title?: string;
  location?: string;
  phone?: string;
  email?: string;
  linkedinUrl?: string;
  metContext?: string;
}

export function patchRow(patch: ContactPatch): Record<string, string> {
  const row: Record<string, string | null> = {};
  if (patch.firstName !== undefined) row.first_name = clean(patch.firstName, 80);
  if (patch.lastName !== undefined) row.last_name = clean(patch.lastName, 80);
  if (patch.descriptor !== undefined) row.descriptor = clean(patch.descriptor, 120);
  if (patch.title !== undefined) row.title = clean(patch.title, 120);
  if (patch.location !== undefined) row.location = clean(patch.location, 120);
  if (patch.phone !== undefined) {
    const p = clean(patch.phone, 40);
    row.phone = p ? normalizePhone(p).e164 : null;
  }
  if (patch.email !== undefined) row.email = clean(patch.email, 160);
  if (patch.linkedinUrl !== undefined) row.linkedin_url = linkedinUrlOf(patch.linkedinUrl);
  if (patch.metContext !== undefined) row.met_context = clean(patch.metContext, 300);
  return Object.fromEntries(Object.entries(row).filter((e): e is [string, string] => e[1] !== null));
}

/** `avant` : les valeurs lues avant la question (colonnes de `row`), pour le journal d'annulation. */
export async function updatePerson(
  sb: SupabaseClient,
  personId: string,
  row: Record<string, unknown>,
  journal?: { unite: UniteJournal; avant: Record<string, unknown> },
): Promise<void> {
  if (Object.keys(row).length === 0) return;
  const avant = Object.fromEntries(Object.keys(row).map((k) => [k, journal?.avant[k] ?? null]));
  const done = await exec<{ updated_at?: string } | null>(() =>
    sb.schema("reseau").from("person").update(row).eq("id", personId).select("id,updated_at").maybeSingle(),
  );
  if (!done) throw new KairoError("introuvable", "Contact introuvable dans ton Réseau.");
  journal?.unite.modification("reseau.person", personId, avant, row, done.updated_at || undefined);
}

/**
 * Une interaction datée sur un contact (`addInteraction`) : type admis, date du jour par défaut, titre
 * et contenu bornés ; le dernier contact avance (jamais en arrière), une simple note n'en est pas un.
 * `id` stable : la même demande rejouée bute sur la clé (rien en double).
 */
export async function insertInteraction(
  sb: SupabaseClient,
  ownerId: string,
  personId: string,
  input: { id: string; kind: InteractionKind; title: string | null; content: string | null; happenedAt: string | null },
  day: string,
  journal?: UniteJournal,
): Promise<{ created: boolean; happened: string; lastContactMoved: boolean }> {
  const t = sb.schema("reseau");
  const kind = INTERACTION_KINDS.includes(input.kind) ? input.kind : "note";
  const happened = isoDay(input.happenedAt) ?? day;
  const title = clean(input.title, 160);
  const content = cleanText(input.content, 4000);
  if (!title && !content) throw new KairoError("entree_invalide", "Interaction vide.");
  const ins = await t
    .from("interaction")
    .insert({ id: input.id, owner_id: ownerId, person_id: personId, kind, title, content, happened_at: happened });
  if (ins.error) {
    if (ins.error.code === "23505" && /pkey|\(id\)/i.test(ins.error.message)) return { created: false, happened, lastContactMoved: false };
    throw reseauError(ins.error);
  }
  journal?.ajout("reseau.interaction", input.id, { ecrit: { kind, title, content, happened_at: happened } });
  let moved = false;
  if (kind !== "note") {
    const p = await exec<{ last_contact_at: string | null } | null>(() =>
      t.from("person").select("last_contact_at").eq("id", personId).maybeSingle(),
    );
    if (p && (!p.last_contact_at || p.last_contact_at < happened)) {
      const avant = p.last_contact_at; // lu AVANT l'écriture
      const done = await exec<{ updated_at?: string } | null>(() =>
        t.from("person").update({ last_contact_at: happened }).eq("id", personId).select("id,updated_at").maybeSingle(),
      );
      journal?.modification(
        "reseau.person",
        personId,
        { last_contact_at: avant },
        { last_contact_at: happened },
        done?.updated_at || undefined,
      );
      moved = true;
    }
  }
  return { created: true, happened, lastContactMoved: moved };
}
