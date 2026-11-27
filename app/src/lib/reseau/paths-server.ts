/**
 * Réseau › Chemins — lectures serveur (20/10/2026). Tout passe par la session de la
 * personne : la RLS du schéma `reseau` (propriétaire `(select auth.uid())`) fait
 * l'autorisation ; aucune lecture en service-role.
 *
 * Tolérant par construction, comme `server.ts` : une migration absente (145 à 148) éteint
 * sa partie — sans 148, pas de recherche (« indisponible ») ; sans 147, pas de carnet ; sans
 * 146, pas de parcours ; sans 145, ni « ce qu'il est pour toi » ni type des Personnes liées.
 * La clé d'une entreprise vient de la base (`reseau_company_keys`), jamais de l'app.
 */
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { withClockSkewRetry } from "../auth-retry";
import { orgNameKey } from "./capture";
import { mockNetworkSnapshot } from "./mock";
import type { CarnetRow, CarnetSource, PathInput, PersonLinkRow, SelfTie } from "./paths";
import { readNetwork, reseauSchema } from "./server";
import type { Contact, ContactTie, Group, LinkKind, Organization, RelationKind, SourceKind, TieKind } from "./types";
import { LINK_KINDS, SOURCE_KINDS, TIE_KINDS } from "./types";

export interface SelfTieView {
  id: string;
  tie: SelfTie;
  /** Organisation ou groupe tel qu'affiché (la ville est dans `tie`). */
  label: string;
}

export interface CarnetSummary {
  source: CarnetSource;
  entries: number;
  dismissed: number;
  linked: number;
  lastImport: string | null;
}

/** Ce que la page Chemins sait faire, migration par migration. */
export interface ChemFeatures {
  search: boolean;
  carnet: boolean;
  self: boolean;
  ties: boolean;
}

const SOURCES: CarnetSource[] = ["linkedin", "google", "vcard"];
const RELATIONS: RelationKind[] = ["current", "past", "intern"];

const sourceOf = (v: unknown): SourceKind => (SOURCE_KINDS.includes(v as SourceKind) ? (v as SourceKind) : "saisie");
const linkKindOf = (v: unknown): LinkKind | null => LINK_KINDS.find((k) => k === v) ?? null;
export const tieKindOf = (v: unknown): TieKind | null => TIE_KINDS.find((k) => k === v) ?? null;

async function read<T>(fn: () => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<{ data: T | null; error: string | null }> {
  return withClockSkewRetry(async () => {
    const r = await fn();
    return r.error ? { data: null, error: r.error.message } : { data: r.data as T, error: null };
  });
}

/** Ce que chaque contact est pour toi (145) ; absent : `null` (colonne pas encore là). */
export async function readTies(sb: SupabaseClient): Promise<Record<string, ContactTie> | null> {
  const r = await read<{ id: string; tie_kind: string | null; tie_label: string | null }[]>(() =>
    reseauSchema(sb).from("person").select("id, tie_kind, tie_label").not("tie_kind", "is", null),
  );
  if (r.error) return null;
  const out: Record<string, ContactTie> = {};
  for (const row of r.data ?? []) {
    const kind = tieKindOf(row.tie_kind);
    if (kind) out[row.id] = { kind, label: row.tie_label };
  }
  return out;
}

/** Personnes liées, avec leur type quand la 145 est là (lues par `*`). */
export async function readPersonLinks(sb: SupabaseClient): Promise<PersonLinkRow[]> {
  const r = await read<Record<string, unknown>[]>(() => reseauSchema(sb).from("person_link").select("*"));
  return (r.data ?? []).map((l) => ({
    id: String(l.id),
    personA: String(l.person_a),
    personB: String(l.person_b),
    kind: linkKindOf(l.kind),
    how: typeof l.how === "string" ? l.how : null,
    evidence: typeof l.evidence === "string" ? l.evidence : null,
    source: sourceOf(l.source_kind),
  }));
}

type SelfTieRows = Awaited<ReturnType<typeof readSelfTieRows>>;

/** Les lignes de `self_tie`, sans les noms : la lecture part avec le Réseau, dont elle ne dépend pas. */
export function readSelfTieRows(sb: SupabaseClient) {
  return read<{ id: string; organization_id: string | null; relation: string | null; group_id: string | null; city: string | null; source_kind: string }[]>(() =>
    reseauSchema(sb).from("self_tie").select("id, organization_id, relation, group_id, city, source_kind").order("created_at"),
  );
}

/** Les liens à soi, nommés d'après les organisations et les groupes du Réseau. null : table illisible. */
export function labelSelfTies(r: SelfTieRows, orgs: Organization[], groups: Pick<Group, "id" | "name">[]): SelfTieView[] | null {
  if (r.error) return null;
  const orgName = new Map(orgs.map((o) => [o.id, o.name]));
  const groupName = new Map(groups.map((g) => [g.id, g.name]));
  const out: SelfTieView[] = [];
  for (const row of r.data ?? []) {
    const source = sourceOf(row.source_kind);
    if (row.organization_id && RELATIONS.includes(row.relation as RelationKind)) {
      out.push({ id: row.id, label: orgName.get(row.organization_id) ?? "Organisation", tie: { kind: "organization", organizationId: row.organization_id, relation: row.relation as RelationKind, source } });
    } else if (row.group_id) {
      out.push({ id: row.id, label: groupName.get(row.group_id) ?? "Groupe", tie: { kind: "group", groupId: row.group_id, source } });
    } else if (row.city) {
      out.push({ id: row.id, label: row.city, tie: { kind: "city", city: row.city, source } });
    }
  }
  return out;
}

export async function readCarnetSummary(sb: SupabaseClient): Promise<CarnetSummary[] | null> {
  const r = await read<{ source: string; entries: number; dismissed: number; linked: number; last_import: string | null }[]>(() => sb.rpc("reseau_carnet_summary"));
  if (r.error) return null;
  return (r.data ?? [])
    .filter((s) => SOURCES.includes(s.source as CarnetSource))
    .map((s) => ({ source: s.source as CarnetSource, entries: Number(s.entries), dismissed: Number(s.dismissed), linked: Number(s.linked), lastImport: s.last_import }));
}

type CarnetDbRow = {
  id: string; source: string; full_name: string; first_name: string | null; company: string | null; company_key: string;
  position: string | null; connected_on: string | null; linkedin_url: string | null; email: string | null;
  person_id: string | null; dismissed_company_keys: string[] | null;
};

async function readCarnetAt(sb: SupabaseClient, keys: string[]): Promise<CarnetRow[] | null> {
  const r = await read<CarnetDbRow[]>(() => sb.rpc("reseau_carnet_at", { p_keys: keys }));
  if (r.error) return null;
  return (r.data ?? [])
    .filter((e) => SOURCES.includes(e.source as CarnetSource))
    .map((e) => ({
      id: e.id,
      source: e.source as CarnetSource,
      name: e.full_name,
      firstName: e.first_name,
      company: e.company,
      companyKey: e.company_key,
      position: e.position,
      connectedOn: e.connected_on,
      linkedinUrl: e.linkedin_url,
      email: e.email,
      personId: e.person_id,
      dismissed: false,
      dismissedCompanyKeys: e.dismissed_company_keys ?? [],
    }));
}

export interface PathLoad {
  input: PathInput;
  features: ChemFeatures;
  /** L'organisation du Réseau que désigne l'entreprise (par ses alias), sinon null. */
  organization: { id: string; name: string } | null;
  organizations: Organization[];
  contacts: Contact[];
}

/** Tout ce qu'il faut pour chercher les chemins vers `company`, lu sous la session. null : recherche indisponible (148). */
export async function readPathInput(sb: SupabaseClient, company: string, today: string): Promise<PathLoad | null> {
  // Les clés de l'entreprise partent avec le Réseau, dont elles ne dépendent pas (chantier perf-donnees,
  // 27/11) : en série, chaque recherche de Chemins payait un aller-retour de plus.
  const keysRead = read<{ match_key: string; organization_id: string | null; organization_name: string | null }[]>(() =>
    sb.rpc("reseau_company_keys", { p_company: company }),
  );
  const rest = Promise.all([
    readNetwork(sb, { links: false }),
    readTies(sb),
    readPersonLinks(sb),
    read<{ organization_id: string; match_key: string }[]>(() => reseauSchema(sb).from("organization_alias").select("organization_id, match_key")),
    readSelfTieRows(sb),
  ]);
  // Base sans la 148 : « indisponible », même si une autre lecture échoue (elle ne compte plus) ; et si
  // les clés lèvent, l'échec des autres n'est jamais une promesse rejetée sans suite.
  rest.catch(() => {});
  const keys = await keysRead;
  if (keys.error) return null;
  const [network, ties, links, aliases, selfRows] = await rest;
  const targetKeys = [...new Set((keys.data ?? []).map((k) => k.match_key).filter(Boolean))];
  const matched = (keys.data ?? []).find((k) => k.organization_id);
  const aliasRows = (aliases.data ?? []).map((a) => ({ organizationId: a.organization_id, matchKey: a.match_key }));
  const { contacts, groups, organizations } = network.snapshot;
  const self = labelSelfTies(selfRows, organizations, groups);
  // Le carnet des entreprises cibles, et de celles du Réseau (une organisation commune peut faire un pont).
  const carnet = await readCarnetAt(sb, [...new Set([...targetKeys, ...aliasRows.map((a) => a.matchKey)])]);

  return {
    input: {
      today,
      contacts,
      ties: ties ?? {},
      links,
      carnet: carnet ?? [],
      groups,
      self: (self ?? []).map((s) => s.tie),
      aliases: aliasRows,
      orgKinds: Object.fromEntries(organizations.map((o) => [o.id, o.kind])),
      target: { name: company.trim(), keys: targetKeys },
    },
    features: { search: true, carnet: carnet !== null, self: self !== null, ties: ties !== null },
    organization: matched?.organization_id ? { id: matched.organization_id, name: matched.organization_name ?? company } : null,
    organizations,
    contacts,
  };
}

/** Fixtures (sans Supabase) : le Réseau de démonstration, sans carnet ni parcours. */
export function mockPathInput(company: string, today: string): PathLoad {
  const snap = mockNetworkSnapshot();
  const key = orgNameKey(company);
  const aliases = snap.organizations.map((o) => ({ organizationId: o.id, matchKey: orgNameKey(o.name) }));
  const org = snap.organizations.find((o) => orgNameKey(o.name) === key) ?? null;
  return {
    input: {
      today,
      contacts: snap.contacts,
      ties: {},
      links: [],
      carnet: [],
      groups: snap.groups,
      self: snap.organizations.filter((o) => o.kind === "école").map((o) => ({ kind: "organization" as const, organizationId: o.id, relation: "current" as const, source: "saisie" as const })),
      aliases,
      orgKinds: Object.fromEntries(snap.organizations.map((o) => [o.id, o.kind])),
      target: { name: company.trim(), keys: key ? [key] : [] },
    },
    features: { search: true, carnet: false, self: true, ties: false },
    organization: org ? { id: org.id, name: org.name } : null,
    organizations: snap.organizations,
    contacts: snap.contacts,
  };
}
