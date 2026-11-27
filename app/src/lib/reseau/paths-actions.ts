"use server";

/**
 * Réseau › Chemins — actions serveur (20/10/2026). Sous la session de la personne : la RLS
 * du schéma `reseau` fait l'autorisation, `owner_id` est posé par la base (`auth.uid()`).
 * Chaque action RENVOIE son échec (Next masque le message d'une exception en prod).
 *
 * Rien n'est envoyé à personne : la recherche dit à qui écrire, la personne écrit. Rien ne
 * part vers un modèle : tout est calculé par règles (`paths.ts`, `path-draft.ts`). Journal :
 * des nombres, jamais un nom, une entreprise ou un e-mail.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { withClockSkewRetry } from "../auth-retry";
import { cleanProfile, type ApplyProfileData } from "../apply-profile";
import { errorSummary, logEvent } from "../log";
import { isOwner } from "../owner";
import { rateLimit, retryDelayLabel } from "../rate-limit";
import { orgNameKey } from "./capture";
import { CARNET_CHUNK, cleanCarnetRows } from "./carnet-import";
import { todayIso } from "./labels";
import { findPaths, type CarnetSource, type PathResult } from "./paths";
import {
  mockPathInput,
  readCarnetSummary,
  readPathInput,
  labelSelfTies,
  readSelfTieRows,
  type CarnetSummary,
  type ChemFeatures,
  type SelfTieView,
} from "./paths-server";
import { readNetwork, reseauClient, reseauSchema } from "./server";
import type { OrgKind, RelationKind } from "./types";
import { ORG_KINDS } from "./types";

type Fail = { ok: false; error: string };
export type ChemDone<T = object> = ({ ok: true } & T) | Fail;

const DEMO: Fail = { ok: false, error: "Mode démo (sans Supabase) : rien n'est enregistré." };

interface Me {
  sb: SupabaseClient;
  userId: string;
}

async function me(): Promise<Me | null> {
  const sb = await reseauClient();
  if (!sb) return null;
  const { data } = await sb.auth.getClaims().catch(() => ({ data: null }));
  const sub = (data?.claims as { sub?: unknown } | undefined)?.sub;
  if (typeof sub === "string" && sub) return { sb, userId: sub };
  throw new Error("Session introuvable : reconnecte-toi.");
}

function friendly(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/carnet_entry|reseau_carnet/i.test(msg) && /does not exist|n'existe pas|schema cache/i.test(msg)) return "Le carnet n'est pas encore disponible (migration 147).";
  if (/self_tie/i.test(msg) && /does not exist|n'existe pas|schema cache/i.test(msg)) return "Ton parcours n'est pas encore disponible (migration 146).";
  if (/self_tie_(org|group|city)_idx/i.test(msg)) return "C'est déjà dans ton parcours.";
  if (/déjà lié/i.test(msg)) return msg.replace(/^.*?«/, "«");
  return msg;
}

async function guarded<T>(op: (m: Me) => Promise<ChemDone<T>>): Promise<ChemDone<T>> {
  try {
    const m = await me();
    if (!m) return DEMO;
    return await op(m);
  } catch (err) {
    return { ok: false, error: friendly(err) };
  }
}

async function exec<T = unknown>(label: string, fn: () => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T> {
  return withClockSkewRetry(async () => {
    const r = await fn();
    if (r.error) throw new Error(`${label} : ${r.error.message}`);
    return r.data as T;
  });
}

const clean = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const s = v.trim().replace(/\s+/g, " ");
  return s ? s.slice(0, max) : null;
};
const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/* ------------------------------------------------------------------ */
/* Recherche                                                          */
/* ------------------------------------------------------------------ */

type Found = { result: PathResult; features: ChemFeatures; organization: { id: string; name: string } | null };

export async function findCompanyPaths(company: string): Promise<ChemDone<Found>> {
  const name = clean(company, 200);
  if (!name) return { ok: false, error: "Indique une entreprise." };
  const sb = await reseauClient();
  if (!sb) {
    const load = mockPathInput(name, todayIso());
    return { ok: true, result: findPaths(load.input), features: load.features, organization: load.organization };
  }
  return guarded<Found>(async (m) => {
    const gate = await rateLimit(m.sb, "chemins");
    if (!gate.allowed) return { ok: false, error: `Beaucoup de recherches d'affilée : réessaie dans ${retryDelayLabel(gate.retryAfter)}.` };
    const load = await readPathInput(m.sb, name, todayIso());
    if (!load) return { ok: false, error: "La recherche de chemins n'est pas encore disponible sur cette base (migration 148)." };
    const result = findPaths(load.input);
    logEvent("info", "chemins.search", {
      paths: result.paths.length,
      first: result.paths.filter((p) => p.degree === 1).length,
      others: result.others.length,
      to_confirm: result.toConfirm.length,
      matched: result.target.matched,
    });
    return { ok: true, result, features: load.features, organization: load.organization };
  });
}

/* ------------------------------------------------------------------ */
/* Ton parcours                                                       */
/* ------------------------------------------------------------------ */

/** Une ligne de ton profil candidat que tu peux reprendre d'un clic (jamais reprise seule). */
export interface SelfSuggestion {
  kind: "organization" | "city";
  name: string;
  orgKind?: OrgKind;
  relation?: RelationKind;
  /** « Ton école (profil candidat) ». */
  why: string;
}

function suggestionsFrom(p: ApplyProfileData, year: number): SelfSuggestion[] {
  const out: SelfSuggestion[] = [];
  const school = p.education.school.trim();
  if (school) {
    const done = p.education.graduation_year !== null && p.education.graduation_year < year;
    out.push({ kind: "organization", name: school, orgKind: "école", relation: done ? "past" : "current", why: "ton école (profil candidat)" });
  }
  if (p.education.high_school.trim()) out.push({ kind: "organization", name: p.education.high_school.trim(), orgKind: "école", relation: "past", why: "ton lycée (profil candidat)" });
  if (p.employment.current.trim()) out.push({ kind: "organization", name: p.employment.current.trim(), orgKind: "entreprise", relation: "current", why: "ton employeur (profil candidat)" });
  if (p.identity.city.trim()) out.push({ kind: "city", name: p.identity.city.trim(), why: "ta ville (profil candidat)" });
  return out;
}

export async function loadChemins(): Promise<
  ChemDone<{ self: SelfTieView[] | null; carnet: CarnetSummary[] | null; suggestions: SelfSuggestion[] }>
> {
  const sb = await reseauClient();
  if (!sb) {
    // Fixtures : le parcours de démonstration (ses écoles), le même que la recherche utilise.
    const demo = mockPathInput("", todayIso());
    const name = new Map(demo.organizations.map((o) => [o.id, o.name]));
    const self = demo.input.self.map((tie, i) => ({ id: `demo-self-${i}`, tie, label: tie.kind === "organization" ? name.get(tie.organizationId) ?? "" : "" }));
    return { ok: true, self, carnet: [], suggestions: [] };
  }
  return guarded(async (m) => {
    // Tout part ensemble, les liens à soi sont nommés après coup (chantier perf-donnees, 27/11) : une vague
    // au lieu de deux (propriétaire) ou trois (un compte, profil candidat lu en dernier).
    const [network, selfRows, carnet, owner, profile] = await Promise.all([
      readNetwork(m.sb, { links: false }),
      readSelfTieRows(m.sb),
      readCarnetSummary(m.sb),
      isOwner(m.sb),
      m.sb.from("apply_profile").select("data").eq("user_id", m.userId).maybeSingle(),
    ]);
    const self = labelSelfTies(selfRows, network.snapshot.organizations, network.snapshot.groups);
    let suggestions: SelfSuggestion[] = [];
    // Le profil candidat du propriétaire vit sur son Mac : rien à reprendre ici.
    if (!owner && !profile.error && profile.data) suggestions = suggestionsFrom(cleanProfile(profile.data.data), Number(todayIso().slice(0, 4)));
    const orgName = new Map(network.snapshot.organizations.map((o) => [o.id, orgNameKey(o.name)]));
    const have = new Set(
      (self ?? []).map((s) => (s.tie.kind === "organization" ? orgName.get(s.tie.organizationId) : s.tie.kind === "city" ? `ville:${orgNameKey(s.tie.city)}` : "")),
    );
    suggestions = suggestions.filter((s) => !have.has(s.kind === "city" ? `ville:${orgNameKey(s.name)}` : orgNameKey(s.name)));
    return { ok: true, self, carnet, suggestions };
  });
}

export type SelfTieInput =
  | { kind: "organization"; orgId?: string | null; orgName?: string | null; orgKind?: OrgKind; relation: RelationKind }
  | { kind: "group"; groupId: string }
  | { kind: "city"; city: string };

export async function addSelfTie(input: SelfTieInput, source: "saisie" | "profil" = "saisie"): Promise<ChemDone<{ self: SelfTieView[] }>> {
  return guarded(async (m) => {
    const t = reseauSchema(m.sb);
    const row: Record<string, unknown> = { owner_id: m.userId, source_kind: source === "profil" ? "profil" : "saisie" };
    if (input.kind === "organization") {
      if (!["current", "past", "intern"].includes(input.relation)) return { ok: false, error: "Lien invalide." };
      let orgId = isUuid(input.orgId) ? input.orgId : null;
      if (!orgId) {
        const name = clean(input.orgName, 120);
        if (!name) return { ok: false, error: "Indique l'organisation." };
        // L'organisation que ce nom désigne, par ses alias explicites (la clé est posée par la base) :
        // « EPFL » trouve « École polytechnique fédérale de Lausanne » si l'alias existe, sinon on la crée.
        const keys = (await exec("organisation", () => m.sb.rpc("reseau_company_keys", { p_company: name }))) as { organization_id: string | null }[];
        orgId = keys.find((k) => k.organization_id)?.organization_id ?? null;
        if (!orgId) {
          const kind = input.orgKind && ORG_KINDS.includes(input.orgKind) ? input.orgKind : "entreprise";
          const created = (await exec("organisation", () => t.from("organization").insert({ owner_id: m.userId, name, kind }).select("id").single())) as { id: string };
          orgId = created.id;
        }
      }
      row.organization_id = orgId;
      row.relation = input.relation;
    } else if (input.kind === "group") {
      if (!isUuid(input.groupId)) return { ok: false, error: "Groupe inconnu." };
      row.group_id = input.groupId;
    } else {
      const city = clean(input.city, 80);
      if (!city) return { ok: false, error: "Indique la ville." };
      row.city = city;
    }
    await exec("parcours", () => t.from("self_tie").insert(row));
    return selfTiesOf(m);
  });
}

export async function removeSelfTie(id: string): Promise<ChemDone<{ self: SelfTieView[] }>> {
  return guarded(async (m) => {
    if (!isUuid(id)) return { ok: false, error: "Élément inconnu." };
    await exec("parcours", () => reseauSchema(m.sb).from("self_tie").delete().eq("id", id));
    return selfTiesOf(m);
  });
}

async function selfTiesOf(m: Me): Promise<ChemDone<{ self: SelfTieView[] }>> {
  const [network, rows] = await Promise.all([readNetwork(m.sb, { links: false }), readSelfTieRows(m.sb)]);
  const self = labelSelfTies(rows, network.snapshot.organizations, network.snapshot.groups);
  return { ok: true, self: self ?? [] };
}

/* ------------------------------------------------------------------ */
/* Le carnet                                                          */
/* ------------------------------------------------------------------ */

const SOURCES: CarnetSource[] = ["linkedin", "google", "vcard"];

/** Un lot d'un import (≤ 1 000 personnes) ; tous les lots d'un fichier portent le même `importId`. */
export async function importCarnetChunk(
  source: CarnetSource,
  importId: string,
  rows: unknown,
): Promise<ChemDone<{ inserted: number; updated: number; linked: number }>> {
  return guarded<{ inserted: number; updated: number; linked: number }>(async (m) => {
    if (!SOURCES.includes(source)) return { ok: false, error: "Source inconnue." };
    if (!isUuid(importId)) return { ok: false, error: "Import invalide." };
    const clean = cleanCarnetRows(Array.isArray(rows) ? rows.slice(0, CARNET_CHUNK) : []);
    if (clean.length === 0) return { ok: true, inserted: 0, updated: 0, linked: 0 };
    const gate = await rateLimit(m.sb, "carnet_import");
    if (!gate.allowed) return { ok: false, error: `Beaucoup d'imports d'affilée : réessaie dans ${retryDelayLabel(gate.retryAfter)}.` };
    const payload = clean.map((r) => ({
      first_name: r.firstName,
      last_name: r.lastName,
      full_name: r.name,
      email: r.email,
      linkedin_url: r.linkedinUrl,
      company: r.company,
      position: r.position,
      connected_on: r.connectedOn,
    }));
    try {
      const out = (await exec("carnet", () => m.sb.rpc("reseau_carnet_import", { p_source: source, p_import_id: importId, p_rows: payload }))) as {
        inserted: number;
        updated: number;
        linked: number;
      };
      logEvent("info", "carnet.import", { source, rows: payload.length, inserted: out.inserted, updated: out.updated, linked: out.linked });
      return { ok: true, inserted: Number(out.inserted) || 0, updated: Number(out.updated) || 0, linked: Number(out.linked) || 0 };
    } catch (err) {
      logEvent("error", "carnet.import_failed", { source, rows: payload.length, error: errorSummary(err) });
      throw err;
    }
  });
}

export async function readCarnet(): Promise<ChemDone<{ carnet: CarnetSummary[] | null }>> {
  return guarded(async (m) => ({ ok: true, carnet: await readCarnetSummary(m.sb) }));
}

/** Efface tout un carnet (une source) : le droit d'effacement des personnes importées. */
export async function deleteCarnet(source: CarnetSource): Promise<ChemDone<{ carnet: CarnetSummary[] | null; deleted: number }>> {
  return guarded<{ carnet: CarnetSummary[] | null; deleted: number }>(async (m) => {
    if (!SOURCES.includes(source)) return { ok: false, error: "Source inconnue." };
    const gone = (await exec("carnet", () => reseauSchema(m.sb).from("carnet_entry").delete().eq("source", source).select("id"))) as { id: string }[];
    logEvent("info", "carnet.deleted", { source, rows: gone.length });
    return { ok: true, carnet: await readCarnetSummary(m.sb), deleted: gone.length };
  });
}

/** « Ignorer » : cette personne du carnet ne revient dans aucun chemin, même après un nouvel import. */
export async function dismissCarnetEntry(id: string): Promise<ChemDone> {
  return guarded(async (m) => {
    if (!isUuid(id)) return { ok: false, error: "Personne inconnue." };
    await exec("carnet", () => reseauSchema(m.sb).from("carnet_entry").update({ dismissed: true }).eq("id", id));
    return { ok: true };
  });
}

/** « Garder la fiche » : cette entreprise de l'export ne sera plus proposée pour ce contact, d'aucune source. */
export async function keepFicheOverCarnet(id: string): Promise<ChemDone> {
  return guarded(async (m) => {
    if (!isUuid(id)) return { ok: false, error: "Personne inconnue." };
    await exec("carnet", () => m.sb.rpc("reseau_carnet_keep_fiche", { p_entry: id }));
    return { ok: true };
  });
}

/** Relier l'entreprise à une organisation du Réseau : un alias explicite, posé par la personne. */
export async function linkCompanyToOrganization(company: string, organizationId: string): Promise<ChemDone> {
  return guarded(async (m) => {
    const name = clean(company, 200);
    if (!name || !isUuid(organizationId)) return { ok: false, error: "Entreprise ou organisation manquante." };
    await exec("alias", () => m.sb.rpc("reseau_link_company", { p_company: name, p_organization_id: organizationId }));
    return { ok: true };
  });
}
