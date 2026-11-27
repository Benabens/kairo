/**
 * Lectures serveur du Réseau (schéma Postgres `reseau`, exposé au Data API).
 *
 * Tolérant par construction : le Réseau ne doit JAMAIS faire tomber le shell.
 * Les groupes (021) et le rapprochement offres (023) sont lus à part ; s'ils
 * manquent, leur drapeau passe à false et l'UI se tait. Les colonnes de la 023
 * (`relation_kind`, `evidence`) sont lues via `*` : absentes, le type du lien
 * se déduit de `end_date` (terminé = ancien, sinon actuel).
 */
import "server-only";
import { headers } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isClockSkewError } from "../auth-guard";
import { withClockSkewRetry } from "../auth-retry";
import { supabaseOpportunitiesByIds, toOpportunity, type OpportunityRow } from "../data";
import { devAuthEnabled } from "../dev-auth";
import { MOCK_OPPORTUNITIES } from "../mock-data";
import { supabaseConfigured } from "../supabase-env";
import { createDevOwnerSupabase } from "../supabase-dev";
import { createServerSupabase } from "../supabase-server";
import type { Opportunity } from "../types";
import { displayName } from "./contacts";
import { mockNetworkSnapshot } from "./mock";
import { relationFromDb } from "./relations";
import type {
  Affiliation,
  Contact,
  ContactDetail,
  ContactTie,
  FactKind,
  Group,
  GroupTone,
  InteractionKind,
  NetworkLink,
  NetworkSnapshot,
  Organization,
  OrgKind,
  RelationKind,
  ReminderKind,
  ReminderStatus,
  StoredReminder,
} from "./types";
import { GROUP_TONES, LINK_KINDS, ORG_KINDS, TIE_KINDS } from "./types";

/** Client du contexte : bypass dev → session du propriétaire ; sinon session ; sans config → null (démo). */
export async function reseauClient(): Promise<SupabaseClient | null> {
  if (!supabaseConfigured) return null;
  if (devAuthEnabled((await headers()).get("host"))) {
    const dev = await createDevOwnerSupabase();
    if (dev) return dev;
  }
  return createServerSupabase();
}

export const reseauSchema = (sb: SupabaseClient) => sb.schema("reseau");

/* ------------------------------------------------------------------ */
/* Correspondance lignes → domaine                                    */
/* ------------------------------------------------------------------ */

interface OrgRow {
  id: string;
  name: string;
  kind: string;
}

interface LinkRow {
  id: string;
  person_id: string;
  org_id: string;
  role: string | null;
  start_date: string | null;
  end_date: string | null;
  is_primary: boolean;
  relation_kind?: string | null;
  evidence?: string | null;
  organization: OrgRow | null;
}

interface PersonRow {
  id: string;
  slug: string;
  first_name: string | null;
  last_name: string | null;
  descriptor: string | null;
  title: string | null;
  location: string | null;
  tags: string[] | null;
  phone: string | null;
  email: string | null;
  linkedin_url: string | null;
  birthday: string | null;
  birthday_has_year: boolean | null;
  met_at: string | null;
  met_on: string | null;
  met_context: string | null;
  summary: string | null;
  last_contact_at: string | null;
  follow_up_every_months: number | null;
  created_at: string;
  person_organization: LinkRow[] | null;
}

const PERSON_SELECT =
  "id, slug, first_name, last_name, descriptor, title, location, tags, phone, email, linkedin_url, birthday, birthday_has_year, met_at, met_on, met_context, summary, last_contact_at, follow_up_every_months, created_at, person_organization(*, organization(id, name, kind))";

export const orgKindOf = (k: string): OrgKind => (ORG_KINDS.includes(k as OrgKind) ? (k as OrgKind) : "entreprise");

function relationOf(r: LinkRow): RelationKind | null {
  // Colonne absente (schéma d'avant la 023) : le type se déduit de la date de fin. Colonne
  // présente et vide : lien « à préciser » (migration 117), jamais « y travaille » par défaut.
  if (r.relation_kind === undefined) return r.end_date ? "past" : "current";
  return relationFromDb(r.relation_kind);
}

export function toAffiliation(r: LinkRow): Affiliation | null {
  if (!r.organization) return null;
  return {
    linkId: r.id,
    orgId: r.organization.id,
    orgName: r.organization.name,
    orgKind: orgKindOf(r.organization.kind),
    relation: relationOf(r),
    role: r.role,
    startDate: r.start_date,
    endDate: r.end_date,
    isPrimary: r.is_primary,
    evidence: r.evidence ?? null,
  };
}

export function toContact(r: PersonRow, groupIds: string[] = []): Contact {
  const { name, nameKnown } = displayName({ firstName: r.first_name, lastName: r.last_name, descriptor: r.descriptor });
  return {
    id: r.id,
    slug: r.slug,
    firstName: r.first_name,
    lastName: r.last_name,
    descriptor: r.descriptor,
    name,
    nameKnown,
    title: r.title,
    location: r.location,
    tags: r.tags ?? [],
    phone: r.phone,
    email: r.email,
    linkedinUrl: r.linkedin_url,
    birthday: r.birthday,
    birthdayHasYear: Boolean(r.birthday_has_year),
    metAt: r.met_at,
    metOn: r.met_on,
    metContext: r.met_context,
    summary: r.summary,
    lastContactAt: r.last_contact_at,
    followUpEveryMonths: r.follow_up_every_months,
    createdAt: r.created_at,
    affiliations: (r.person_organization ?? []).map(toAffiliation).filter((a): a is Affiliation => a !== null),
    groupIds,
  };
}

interface ReminderRow {
  id: string;
  person_id: string;
  kind: string;
  due_date: string | null;
  suggested_angle: string | null;
  fact_id: string | null;
  status: string;
}

export function toReminder(r: ReminderRow): StoredReminder {
  return {
    id: r.id,
    personId: r.person_id,
    kind: r.kind as ReminderKind,
    dueDate: r.due_date,
    angle: r.suggested_angle,
    factId: r.fact_id,
    status: r.status as ReminderStatus,
  };
}

const toneOf = (t: string): GroupTone => (GROUP_TONES.includes(t as GroupTone) ? (t as GroupTone) : "cyan");

/* ------------------------------------------------------------------ */
/* Photo du Réseau                                                    */
/* ------------------------------------------------------------------ */

export interface NetworkLoad {
  snapshot: NetworkSnapshot;
  /** Offres des liens réseau, à verser dans le store des offres (certaines sont hors snapshot). */
  opportunities: Opportunity[];
  /** false : liens réseau ↔ offres non relus (action sans effet sur eux) — le client garde les siens. */
  linksIncluded: boolean;
}

type NetworkLinkRow = {
  opportunity_id: string;
  person_id: string;
  organization_id: string;
  organization_name: string;
  relation_kind: string | null;
};

/** Page de PostgREST (`max_rows`, 1 000 par défaut) : la RPC est lue page par page, jamais tronquée. */
const LINK_PAGE = 1000;

async function readLinks(sb: SupabaseClient): Promise<{ data: NetworkLinkRow[] | null; error: { message: string } | null }> {
  const all: NetworkLinkRow[] = [];
  for (let from = 0; ; from += LINK_PAGE) {
    const r = await sb.rpc("reseau_network_opportunities").range(from, from + LINK_PAGE - 1);
    if (r.error) return { data: null, error: r.error };
    const page = (r.data ?? []) as NetworkLinkRow[];
    all.push(...page);
    if (page.length < LINK_PAGE) return { data: all, error: null };
  }
}

/**
 * Lit tout le Réseau. Lève si les contacts sont illisibles ; le reste est
 * tolérant. `links: false` saute le rapprochement offres (RPC + offres) quand
 * l'action ne peut pas le changer (fait, interaction, rappel, groupe…).
 */
type Read<T> = { data: T[] | null; error: { code?: string; message: string } | null };

/** Ce que lit le Réseau, avant mise en forme (ancien chemin ou lecture groupée de la 190). */
interface NetworkReads {
  persons: Read<unknown>;
  orgs: Read<OrgRow>;
  reminders: Read<ReminderRow>;
  groups: Read<{ id: string; name: string; tone: string; position: number }>;
  members: Read<{ group_id: string; person_id: string }>;
  links: Read<NetworkLinkRow>;
  /** Offres des liens déjà lues (lecture groupée) ; absentes : relues par identifiants. */
  offers?: Opportunity[];
}

/**
 * Le Réseau en deux lectures (190) : les fiches, comme avant, et le reste (`reseau_bundle` :
 * organisations, rappels, groupes, liens et leurs offres). `null` : la fonction manque ou a
 * échoué — l'ancien chemin relit tout. Un jeton refusé lève, comme l'ancien chemin.
 */
/** `reseau_bundle` absente (190 pas encore appliquée) : jusqu'à quand ne pas la redemander. */
let bundleMissingUntil = 0;

async function readNetworkBundled(sb: SupabaseClient): Promise<NetworkReads | null> {
  if (Date.now() < bundleMissingUntil) return null;
  const t = reseauSchema(sb);
  const [persons, bundle] = await Promise.all([
    t.from("person").select(PERSON_SELECT).order("last_contact_at", { ascending: false, nullsFirst: false }),
    sb.rpc("reseau_bundle"),
  ]);
  if (bundle.error) {
    if (/^PGRST30/.test(bundle.error.code ?? "") || /jwt/i.test(bundle.error.message)) throw new Error(bundle.error.message);
    if (bundle.error.code === "PGRST202" || bundle.error.code === "42883") bundleMissingUntil = Date.now() + 10 * 60_000;
    else console.warn("[reseau] lecture groupée illisible, une lecture par table :", bundle.error.message);
    return null;
  }
  const b = (bundle.data ?? {}) as Record<string, unknown>;
  const list = <T,>(v: unknown): Read<T> => ({ data: (Array.isArray(v) ? v : []) as T[], error: null });
  return {
    persons: persons as Read<unknown>,
    orgs: list<OrgRow>(b.organizations),
    reminders: list<ReminderRow>(b.reminders),
    groups: list(b.groups),
    members: list(b.members),
    links: list<NetworkLinkRow>(b.links),
    offers: (Array.isArray(b.offers) ? (b.offers as OpportunityRow[]) : []).map(toOpportunity),
  };
}

/**
 * Lit tout le Réseau. Lève si les contacts sont illisibles ; le reste est
 * tolérant. `links: false` saute le rapprochement offres (RPC + offres) quand
 * l'action ne peut pas le changer (fait, interaction, rappel, groupe…).
 */
export async function readNetwork(sb: SupabaseClient, opts: { links?: boolean; bundled?: boolean } = {}): Promise<NetworkLoad> {
  const withLinks = opts.links ?? true;
  // `bundled: false` : l'ancien chemin seul (le témoin compare les deux).
  const bundled = withLinks && opts.bundled !== false ? await readNetworkBundled(sb) : null;
  if (bundled) return networkLoad(sb, bundled, true);
  const t = reseauSchema(sb);
  const [persons, orgs, reminders, groups, members, links] = await Promise.all([
    t.from("person").select(PERSON_SELECT).order("last_contact_at", { ascending: false, nullsFirst: false }),
    t.from("organization").select("id, name, kind").order("name"),
    t.from("reminder").select("id, person_id, kind, due_date, suggested_angle, fact_id, status").eq("status", "pending"),
    t.from("person_group").select("id, name, tone, position").order("position").order("created_at"),
    t.from("person_group_member").select("group_id, person_id"),
    withLinks ? readLinks(sb) : Promise.resolve({ data: [] as NetworkLinkRow[], error: null }),
  ]);
  return networkLoad(
    sb,
    {
      persons: persons as Read<unknown>,
      orgs: orgs as Read<OrgRow>,
      reminders: reminders as Read<ReminderRow>,
      groups: groups as NetworkReads["groups"],
      members: members as NetworkReads["members"],
      links,
    },
    withLinks,
  );
}

async function networkLoad(sb: SupabaseClient, r: NetworkReads, withLinks: boolean): Promise<NetworkLoad> {
  const { persons, orgs, reminders, groups, members, links } = r;
  if (persons.error) throw new Error(`réseau · contacts : ${persons.error.message}`);
  if (orgs.error) throw new Error(`réseau · organisations : ${orgs.error.message}`);
  if (reminders.error) console.warn("[reseau] rappels illisibles :", reminders.error.message);
  const groupsAvailable = !groups.error && !members.error;
  if (!groupsAvailable) console.warn("[reseau] groupes indisponibles (021) :", groups.error?.message ?? members.error?.message);
  const linksAvailable = !links.error;
  if (!linksAvailable) console.warn("[reseau] rapprochement offres indisponible (023) :", links.error?.message);

  const memberRows = (groupsAvailable ? members.data ?? [] : []) as { group_id: string; person_id: string }[];
  const groupIdsOf = new Map<string, string[]>();
  for (const m of memberRows) groupIdsOf.set(m.person_id, [...(groupIdsOf.get(m.person_id) ?? []), m.group_id]);

  const groupList: Group[] = groupsAvailable
    ? ((groups.data ?? []) as { id: string; name: string; tone: string; position: number }[]).map((g) => ({
        id: g.id,
        name: g.name,
        tone: toneOf(g.tone),
        position: g.position,
        memberIds: memberRows.filter((m) => m.group_id === g.id).map((m) => m.person_id),
      }))
    : [];

  const linkList: NetworkLink[] = linksAvailable
    ? (links.data ?? []).map((l) => ({
        opportunityId: l.opportunity_id,
        personId: l.person_id,
        organizationId: l.organization_id,
        organizationName: l.organization_name,
        relation: relationFromDb(l.relation_kind),
      }))
    : [];

  let opportunities: Opportunity[] = r.offers ?? [];
  try {
    if (withLinks && !r.offers) opportunities = await supabaseOpportunitiesByIds(sb, linkList.map((l) => l.opportunityId));
  } catch (err) {
    console.warn("[reseau] offres des liens illisibles :", err instanceof Error ? err.message : err);
  }

  return {
    snapshot: {
      contacts: ((persons.data ?? []) as unknown as PersonRow[]).map((p) => toContact(p, groupIdsOf.get(p.id) ?? [])),
      groups: groupList,
      organizations: ((orgs.data ?? []) as OrgRow[]).map((o) => ({ id: o.id, name: o.name, kind: orgKindOf(o.kind) })),
      reminders: reminders.error ? [] : ((reminders.data ?? []) as ReminderRow[]).map(toReminder),
      links: linkList,
      linksAvailable,
      groupsAvailable,
    },
    opportunities,
    linksIncluded: withLinks,
  };
}

/**
 * Photo du Réseau pour le layout du shell — JAMAIS bloquante : null si le
 * schéma `reseau` est illisible (le shell s'affiche sans Réseau).
 */
export async function getServerNetwork(): Promise<NetworkLoad | null> {
  try {
    const sb = await reseauClient();
    if (!sb) {
      const snapshot = mockNetworkSnapshot();
      const ids = new Set(snapshot.links.map((l) => l.opportunityId));
      return { snapshot, opportunities: MOCK_OPPORTUNITIES.filter((o) => ids.has(o.id)), linksIncluded: true };
    }
    return await withClockSkewRetry(() => readNetwork(sb));
  } catch (err) {
    if (!isClockSkewError(err)) console.warn("[reseau] photo indisponible :", err instanceof Error ? err.message : err);
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Détail d'une fiche                                                 */
/* ------------------------------------------------------------------ */

interface LinkPersonRow {
  id: string;
  how: string | null;
  person_a: string;
  person_b: string;
  /** 145 : absent avant elle (lu par `*`). */
  kind?: string | null;
}

interface TieRow {
  tie_kind: string | null;
  tie_label: string | null;
}

export async function readContactDetail(sb: SupabaseClient, personId: string, contacts?: Contact[]): Promise<ContactDetail> {
  const t = reseauSchema(sb);
  const [facts, interactions, reminders, related, tie] = await Promise.all([
    t.from("fact").select("id, kind, content, resurface_on, created_at").eq("person_id", personId).order("created_at"),
    t
      .from("interaction")
      .select("id, kind, title, content, happened_at, created_at")
      .eq("person_id", personId)
      .order("happened_at", { ascending: false })
      .order("created_at", { ascending: false }),
    t
      .from("reminder")
      .select("id, person_id, kind, due_date, suggested_angle, fact_id, status")
      .eq("person_id", personId)
      .order("due_date", { ascending: true, nullsFirst: false }),
    t.from("person_link").select("*").or(`person_a.eq.${personId},person_b.eq.${personId}`),
    // Colonnes de la 145 lues à part : absentes, la fiche s'ouvre sans le sélecteur.
    t.from("person").select("tie_kind, tie_label").eq("id", personId).maybeSingle(),
  ]);
  if (facts.error) throw new Error(facts.error.message);
  if (interactions.error) throw new Error(interactions.error.message);
  if (reminders.error) throw new Error(reminders.error.message);
  // Personnes liées : un lien cassé ne fait jamais tomber la fiche.
  const relatedRows = related.error ? [] : ((related.data ?? []) as LinkPersonRow[]);
  const names = new Map((contacts ?? []).map((c) => [c.id, c.name]));
  return {
    personId,
    facts: ((facts.data ?? []) as { id: string; kind: string; content: string; resurface_on: string | null; created_at: string }[]).map(
      (f) => ({ id: f.id, kind: f.kind as FactKind, content: f.content, resurfaceOn: f.resurface_on, createdAt: f.created_at }),
    ),
    interactions: (
      (interactions.data ?? []) as {
        id: string;
        kind: string;
        title: string | null;
        content: string | null;
        happened_at: string;
        created_at: string;
      }[]
    ).map((i) => ({
      id: i.id,
      kind: i.kind as InteractionKind,
      title: i.title,
      content: i.content,
      happenedAt: i.happened_at,
      createdAt: i.created_at,
    })),
    reminders: ((reminders.data ?? []) as ReminderRow[]).map(toReminder),
    related: relatedRows
      .map((l) => {
        const other = l.person_a === personId ? l.person_b : l.person_a;
        return { linkId: l.id, personId: other, name: names.get(other) ?? "Contact", how: l.how, kind: LINK_KINDS.find((k) => k === l.kind) ?? null };
      })
      .filter((r) => names.size === 0 || names.has(r.personId)),
    tie: tieOf(tie.error ? null : (tie.data as TieRow | null)),
    tieAvailable: !tie.error,
  };
}

function tieOf(row: TieRow | null): ContactTie | null {
  const kind = TIE_KINDS.find((k) => k === row?.tie_kind);
  return kind ? { kind, label: row?.tie_label?.trim() || null } : null;
}

export { PERSON_SELECT };
export type { PersonRow, LinkRow, OrgRow, Organization };
