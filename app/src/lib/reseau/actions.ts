"use server";

/**
 * Écritures du Réseau (schéma `reseau`), exécutées côté serveur comme celles de
 * `data-actions.ts`. La RLS `owner_id = (select auth.uid())` fait l'autorisation ;
 * `owner_id` est posé explicitement (le bypass dev local lit en service-role,
 * sans auth.uid()).
 *
 * Chaque action RENVOIE son échec (jamais levé : Next masque le message en
 * prod) et, en cas de succès, la photo fraîche du Réseau et/ou le détail de la
 * fiche : le store client remplace son état par la vérité de la base.
 *
 * Rien n'est jamais supprimé d'autre que ce que Ben retire lui-même (un fait,
 * une interaction, un lien, un groupe) ; aucun contact n'est effacé.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { withClockSkewRetry } from "../auth-retry";
import {
  CAPTURE_TITLES,
  draftBlocker,
  orgNameKey,
  reminderDueFor,
  type AffiliationChange,
  type CaptureDraft,
  type CaptureHistoryItem,
} from "./capture";
import { primaryToSet } from "./relations";
import { slugFor } from "./contacts";
import { mockCaptureHistory, mockContactDetail } from "./mock";
import { normalizePhone } from "./phone";
import { snoozeDate } from "./reminders";
import { readContactDetail, readNetwork, reseauClient, reseauSchema, type NetworkLoad } from "./server";
import type {
  ContactDetail,
  FactKind,
  InteractionKind,
  LinkKind,
  OrgKind,
  RelationKind,
  ReminderKind,
  ReminderStatus,
  TieKind,
} from "./types";
import { FACT_KINDS, GROUP_TONES, INTERACTION_KINDS, LINK_KINDS, ORG_KINDS, RELATION_KINDS, TIE_KINDS } from "./types";

export type ReseauResult =
  | { ok: true; network?: NetworkLoad; detail?: ContactDetail; id?: string; slug?: string }
  | { ok: false; error: string };

const DEMO: ReseauResult = { ok: false, error: "Mode démo (sans Supabase) : rien n'est enregistré." };

const PARIS_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" });
const today = () => PARIS_DAY.format(new Date());

interface Ctx {
  sb: SupabaseClient;
  ownerId: string;
}

async function ctx(): Promise<Ctx | null> {
  const sb = await reseauClient();
  if (!sb) return null;
  const { data } = await sb.auth.getClaims().catch(() => ({ data: null }));
  const sub = (data?.claims as { sub?: unknown } | undefined)?.sub;
  // (Bypass dev local compris : il porte une vraie session du propriétaire.)
  if (typeof sub === "string" && sub) return { sb, ownerId: sub };
  throw new Error("Session introuvable : reconnecte-toi.");
}

async function run(op: (c: Ctx) => Promise<ReseauResult>): Promise<ReseauResult> {
  try {
    const c = await ctx();
    if (!c) return DEMO;
    return await op(c);
  } catch (err) {
    return { ok: false, error: friendly(err) };
  }
}

function friendly(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/person_group_owner_name_idx|23505.*person_group/i.test(msg)) return "Un groupe porte déjà ce nom.";
  if (/organization_owner_name_idx/i.test(msg)) return "Une organisation porte déjà ce nom.";
  if (/person_link_pair_idx/i.test(msg)) return "Ces deux contacts sont déjà liés.";
  // Base d'avant la migration 117 : elle refuse un lien sans type. Rien n'est enregistré
  // (tout ou rien) ; la personne peut choisir le lien et réessayer.
  if (/relation_kind/i.test(msg) && /not-null|null value/i.test(msg)) {
    return "Cette base n'accepte pas encore un lien « à préciser » (migration 117) : choisis le lien de chaque organisation, puis réessaie.";
  }
  if (/relation_kind/i.test(msg) && /column|colonne/i.test(msg)) return "La migration 023 n'est pas encore appliquée.";
  // Colonnes de la 145 seulement (ce que l'on sait de toi, type d'une Personne liée) — après 117 et 023 : « relation_kind » contient « kind ».
  if (/\b(tie_kind|tie_label|source_kind)\b|"kind" of relation "person_link"|'kind' column of 'person_link'/i.test(msg) && /column|colonne|schema cache/i.test(msg)) {
    return "La migration 145 n'est pas encore appliquée.";
  }
  return msg;
}

const clean = (v: unknown, max = 400): string | null => {
  if (typeof v !== "string") return null;
  const s = v.trim().replace(/\s+/g, " ");
  return s ? s.slice(0, max) : null;
};
const cleanText = (v: unknown, max = 4000): string | null => {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return s ? s.slice(0, max) : null;
};
const isoDay = (v: unknown): string | null =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`)) ? v : null;

/**
 * Une requête PostgREST : erreur → exception lisible ; « JWT issued at future »
 * (décalage d'horloge Auth ↔ PostgREST, PGRST303, rejeté AVANT exécution) →
 * réessai borné, sans risque de double écriture.
 */
async function exec<T = unknown>(
  label: string,
  fn: () => PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<T> {
  return withClockSkewRetry(async () => {
    const r = await fn();
    if (r.error) throw new Error(`${label} : ${r.error.message}`);
    return r.data as T;
  });
}

/** Photo fraîche du Réseau ; les liens offres ne sont relus que si l'action peut les changer. */
async function withNetwork(
  c: Ctx,
  extra: Omit<Extract<ReseauResult, { ok: true }>, "ok" | "network"> = {},
  links = false,
): Promise<ReseauResult> {
  return { ok: true, network: await readNetwork(c.sb, { links }), ...extra };
}

async function withDetail(c: Ctx, personId: string, network = false): Promise<ReseauResult> {
  const [detail, net] = await Promise.all([readContactDetail(c.sb, personId), network ? readNetwork(c.sb, { links: false }) : null]);
  return { ok: true, detail, ...(net ? { network: net } : {}) };
}

/* ------------------------------------------------------------------ */
/* Lectures à la demande                                              */
/* ------------------------------------------------------------------ */

export async function refreshNetwork(): Promise<ReseauResult> {
  return run((c) => withNetwork(c, {}, true));
}

export async function fetchContactDetail(personId: string): Promise<ReseauResult> {
  if (!(await reseauClient())) return { ok: true, detail: mockContactDetail(personId) };
  return run(async (c) => ({ ok: true, detail: await readContactDetail(c.sb, personId) }));
}

/** Dernières captures (page Capture) : les interactions que la Capture a posées, plus récentes d'abord. */
export async function fetchCaptureHistory(limit = 20): Promise<{ ok: true; items: CaptureHistoryItem[] } | { ok: false; error: string }> {
  try {
    const sb = await reseauClient();
    if (!sb) return { ok: true, items: mockCaptureHistory() };
    const rows = (await exec("historique", () =>
      reseauSchema(sb)
        .from("interaction")
        .select("id, person_id, title, content, happened_at, created_at")
        .in("title", Object.keys(CAPTURE_TITLES))
        .order("created_at", { ascending: false })
        .limit(Math.min(Math.max(limit, 1), 50)),
    )) as { id: string; person_id: string; title: string; content: string | null; happened_at: string; created_at: string }[];
    return {
      ok: true,
      items: rows.map((r) => ({
        id: r.id,
        personId: r.person_id,
        label: CAPTURE_TITLES[r.title] ?? r.title,
        summary: r.content ?? "",
        happenedAt: r.happened_at,
        createdAt: r.created_at,
      })),
    };
  } catch (err) {
    return { ok: false, error: friendly(err) };
  }
}

/* ------------------------------------------------------------------ */
/* Contact                                                            */
/* ------------------------------------------------------------------ */

export interface ContactPatch {
  firstName?: string | null;
  lastName?: string | null;
  descriptor?: string | null;
  title?: string | null;
  location?: string | null;
  phone?: string | null;
  email?: string | null;
  linkedinUrl?: string | null;
  birthday?: string | null;
  birthdayHasYear?: boolean;
  metAt?: string | null;
  metContext?: string | null;
  summary?: string | null;
  followUpEveryMonths?: number | null;
  tags?: string[];
}

export async function updateContact(personId: string, patch: ContactPatch): Promise<ReseauResult> {
  return run(async (c) => {
    const row: Record<string, unknown> = {};
    if ("firstName" in patch) row.first_name = clean(patch.firstName, 80);
    if ("lastName" in patch) row.last_name = clean(patch.lastName, 80);
    if ("descriptor" in patch) row.descriptor = clean(patch.descriptor, 120);
    if ("title" in patch) row.title = clean(patch.title, 120);
    if ("location" in patch) row.location = clean(patch.location, 120);
    if ("phone" in patch) {
      const p = clean(patch.phone, 40);
      row.phone = p ? normalizePhone(p).e164 : null;
    }
    if ("email" in patch) row.email = clean(patch.email, 160);
    if ("linkedinUrl" in patch) {
      const u = clean(patch.linkedinUrl, 300);
      row.linkedin_url = u && /^https?:\/\//i.test(u) ? u : u ? `https://${u}` : null;
    }
    if ("birthday" in patch) row.birthday = isoDay(patch.birthday);
    if ("birthdayHasYear" in patch) row.birthday_has_year = Boolean(patch.birthdayHasYear);
    if ("metAt" in patch) row.met_at = clean(patch.metAt, 160);
    if ("metContext" in patch) row.met_context = clean(patch.metContext, 300);
    if ("summary" in patch) row.summary = cleanText(patch.summary, 2000);
    if ("followUpEveryMonths" in patch) {
      const m = Number(patch.followUpEveryMonths);
      row.follow_up_every_months = Number.isInteger(m) && m > 0 && m <= 24 ? m : null;
    }
    if ("tags" in patch) {
      row.tags = [...new Set((patch.tags ?? []).map((t) => t.trim().toLocaleLowerCase("fr")).filter(Boolean))].slice(0, 20);
    }
    if (Object.keys(row).length === 0) return { ok: true };
    if (!await exec("contact", () => reseauSchema(c.sb).from("person").update(row).eq("id", personId).select("id").maybeSingle())) {
      throw new Error("Contact introuvable.");
    }
    return withNetwork(c);
  });
}

/* ------------------------------------------------------------------ */
/* Ce qu'il est pour toi, Personnes liées (145)                       */
/* ------------------------------------------------------------------ */

/** Ce que ce contact est pour toi : dit par toi seul (jamais déduit) ; `kind` null efface. */
export async function setContactTie(personId: string, kind: TieKind | null, label: string | null): Promise<ReseauResult> {
  return run(async (c) => {
    if (kind !== null && !TIE_KINDS.includes(kind)) return { ok: false, error: "Type de lien invalide." };
    const row = { tie_kind: kind, tie_label: kind ? clean(label, 60) : null };
    if (!(await exec("contact", () => reseauSchema(c.sb).from("person").update(row).eq("id", personId).select("id").maybeSingle()))) {
      throw new Error("Contact introuvable.");
    }
    return withDetail(c, personId);
  });
}

/** Relier deux contacts (Personnes liées) : un lien écrit par toi, jamais déduit d'un nom. */
export async function addPersonLink(personId: string, otherId: string, kind: LinkKind | null, how: string | null): Promise<ReseauResult> {
  return run(async (c) => {
    if (personId === otherId) return { ok: false, error: "Un contact ne se lie pas à lui-même." };
    if (kind !== null && !LINK_KINDS.includes(kind)) return { ok: false, error: "Type de lien invalide." };
    await exec("lien", () =>
      reseauSchema(c.sb)
        .from("person_link")
        .insert({ owner_id: c.ownerId, person_a: personId, person_b: otherId, kind, how: clean(how, 120), source_kind: "saisie" }),
    );
    return withDetail(c, personId);
  });
}

export async function updatePersonLink(personId: string, linkId: string, kind: LinkKind | null, how: string | null): Promise<ReseauResult> {
  return run(async (c) => {
    if (kind !== null && !LINK_KINDS.includes(kind)) return { ok: false, error: "Type de lien invalide." };
    await exec("lien", () => reseauSchema(c.sb).from("person_link").update({ kind, how: clean(how, 120), source_kind: "saisie" }).eq("id", linkId));
    return withDetail(c, personId);
  });
}

/** Retire le LIEN entre deux contacts (les contacts restent). */
export async function removePersonLink(personId: string, linkId: string): Promise<ReseauResult> {
  return run(async (c) => {
    await exec("lien", () => reseauSchema(c.sb).from("person_link").delete().eq("id", linkId));
    return withDetail(c, personId);
  });
}

/* ------------------------------------------------------------------ */
/* Faits, interactions, rappels                                       */
/* ------------------------------------------------------------------ */

export async function addFact(personId: string, kind: FactKind, content: string): Promise<ReseauResult> {
  return run(async (c) => {
    const text = cleanText(content, 1000);
    if (!text) return { ok: false, error: "Fait vide." };
    await exec("fait", () => reseauSchema(c.sb)
        .from("fact")
        .insert({ owner_id: c.ownerId, person_id: personId, kind: FACT_KINDS.includes(kind) ? kind : "info", content: text }));
    return withDetail(c, personId);
  });
}

export async function deleteFact(personId: string, factId: string): Promise<ReseauResult> {
  return run(async (c) => {
    await exec("fait", () => reseauSchema(c.sb).from("fact").delete().eq("id", factId).eq("person_id", personId));
    return withDetail(c, personId);
  });
}

export async function addInteraction(
  personId: string,
  input: { kind: InteractionKind; title: string | null; content: string | null; happenedAt: string | null },
): Promise<ReseauResult> {
  return run(async (c) => {
    const kind = INTERACTION_KINDS.includes(input.kind) ? input.kind : "note";
    const happened = isoDay(input.happenedAt) ?? today();
    const title = clean(input.title, 160);
    const content = cleanText(input.content, 4000);
    if (!title && !content) return { ok: false, error: "Interaction vide." };
    await exec("interaction", () => reseauSchema(c.sb)
        .from("interaction")
        .insert({ owner_id: c.ownerId, person_id: personId, kind, title, content, happened_at: happened }));
    // Dernier contact : jamais en arrière ; une simple note n'en est pas un.
    if (kind !== "note") {
      const p = await exec("contact", () => reseauSchema(c.sb).from("person").select("last_contact_at").eq("id", personId).maybeSingle()) as {
        last_contact_at: string | null;
      } | null;
      if (p && (!p.last_contact_at || p.last_contact_at < happened)) {
        await exec("contact", () => reseauSchema(c.sb).from("person").update({ last_contact_at: happened }).eq("id", personId));
      }
    }
    return withDetail(c, personId, true);
  });
}

export async function deleteInteraction(personId: string, id: string): Promise<ReseauResult> {
  return run(async (c) => {
    await exec("interaction", () => reseauSchema(c.sb).from("interaction").delete().eq("id", id).eq("person_id", personId));
    return withDetail(c, personId);
  });
}

export async function createReminder(
  personId: string,
  input: { kind: ReminderKind; dueDate: string; angle: string | null; factId?: string | null },
): Promise<ReseauResult> {
  return run(async (c) => {
    const due = isoDay(input.dueDate);
    if (!due) return { ok: false, error: "Date du rappel invalide." };
    const kind: ReminderKind = ["birthday", "follow_up", "event"].includes(input.kind) ? input.kind : "event";
    await exec("rappel", () => reseauSchema(c.sb).from("reminder").insert({
        owner_id: c.ownerId,
        person_id: personId,
        kind,
        due_date: due,
        suggested_angle: clean(input.angle, 300),
        fact_id: input.factId ?? null,
        status: "pending",
      }));
    return withDetail(c, personId, true);
  });
}

/** Fait / ignoré. Les rappels DÉRIVÉS n'ont pas de ligne : rien à écrire. */
export async function setReminderStatus(id: string, status: ReminderStatus, personId?: string): Promise<ReseauResult> {
  return run(async (c) => {
    if (!["done", "dismissed", "pending"].includes(status)) return { ok: false, error: "Statut invalide." };
    await exec("rappel", () => reseauSchema(c.sb).from("reminder").update({ status }).eq("id", id));
    return personId ? withDetail(c, personId, true) : withNetwork(c);
  });
}

/** « Demain » : l'échéance passe à demain et le rappel reste en attente (un « snoozed » sans date disparaissait). */
export async function snoozeReminder(id: string, personId?: string): Promise<ReseauResult> {
  return run(async (c) => {
    await exec("rappel", () => reseauSchema(c.sb).from("reminder").update({ status: "pending", due_date: snoozeDate(today()) }).eq("id", id));
    return personId ? withDetail(c, personId, true) : withNetwork(c);
  });
}

/* ------------------------------------------------------------------ */
/* Groupes (021)                                                      */
/* ------------------------------------------------------------------ */

export async function createGroup(name: string, memberIds: string[] = []): Promise<ReseauResult> {
  return run(async (c) => {
    const label = clean(name, 48);
    if (!label) return { ok: false, error: "Nom de groupe vide." };
    const { count } = await reseauSchema(c.sb).from("person_group").select("id", { count: "exact", head: true });
    const n = count ?? 0;
    const g = await exec("groupe", () => reseauSchema(c.sb)
        .from("person_group")
        .insert({ owner_id: c.ownerId, name: label, tone: GROUP_TONES[n % GROUP_TONES.length], position: n })
        .select("id")
        .single()) as { id: string };
    if (memberIds.length) {
      await exec("groupe", () => reseauSchema(c.sb)
          .from("person_group_member")
          .insert(memberIds.map((person_id) => ({ owner_id: c.ownerId, group_id: g.id, person_id }))));
    }
    return withNetwork(c, { id: g.id });
  });
}

export async function renameGroup(groupId: string, name: string): Promise<ReseauResult> {
  return run(async (c) => {
    const label = clean(name, 48);
    if (!label) return { ok: false, error: "Nom de groupe vide." };
    await exec("groupe", () => reseauSchema(c.sb).from("person_group").update({ name: label }).eq("id", groupId));
    return withNetwork(c);
  });
}

/** Supprime le GROUPE (et ses appartenances) — jamais les contacts. */
export async function deleteGroup(groupId: string): Promise<ReseauResult> {
  return run(async (c) => {
    await exec("groupe", () => reseauSchema(c.sb).from("person_group").delete().eq("id", groupId));
    return withNetwork(c);
  });
}

export async function setGroupMembership(groupId: string, personId: string, member: boolean): Promise<ReseauResult> {
  return run(async (c) => {
    if (member) {
      await exec("groupe", () => reseauSchema(c.sb)
          .from("person_group_member")
          .upsert(
            { owner_id: c.ownerId, group_id: groupId, person_id: personId },
            { onConflict: "group_id,person_id", ignoreDuplicates: true },
          ));
    } else {
      await exec("groupe", () => reseauSchema(c.sb).from("person_group_member").delete().eq("group_id", groupId).eq("person_id", personId));
    }
    return withNetwork(c);
  });
}

/* ------------------------------------------------------------------ */
/* Organisations et liens (023)                                       */
/* ------------------------------------------------------------------ */

/** Journal d'annulation : chaque écriture de la Capture pose son inverse ; un échec le déroule. */
type Undo = () => PromiseLike<unknown>;

/** Organisations existantes réutilisées par nom (normalisé, exact) ; les manquantes sont créées. */
async function ensureOrg(c: Ctx, name: string, kind: OrgKind, cache?: Map<string, string>, undo?: Undo[]): Promise<string> {
  const key = orgNameKey(name);
  if (!key) throw new Error("Nom d'organisation vide.");
  let map = cache;
  if (!map) {
    const rows = (await exec("organisations", () => reseauSchema(c.sb).from("organization").select("id, name"))) as { id: string; name: string }[];
    map = new Map(rows.map((o) => [orgNameKey(o.name), o.id]));
  }
  const found = map.get(key);
  if (found) return found;
  const created = (await exec("organisation", () =>
    reseauSchema(c.sb)
      .from("organization")
      .insert({ owner_id: c.ownerId, name: clean(name, 120), kind: ORG_KINDS.includes(kind) ? kind : "entreprise" })
      .select("id")
      .single(),
  )) as { id: string };
  undo?.push(() => reseauSchema(c.sb).from("organization").delete().eq("id", created.id));
  map.set(key, created.id);
  return created.id;
}

const relationOk = (r: unknown): r is RelationKind => RELATION_KINDS.includes(r as RelationKind);

export interface AffiliationInput {
  orgId?: string | null;
  orgName?: string | null;
  orgKind?: OrgKind;
  /** null : lien « à préciser » (la note ne dit pas son type) — colonne vide, migration 117. */
  relation: RelationKind | null;
  role?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  evidence?: string | null;
}

async function insertLink(
  c: Ctx,
  personId: string,
  a: AffiliationInput,
  cache?: Map<string, string>,
  undo?: Undo[],
): Promise<string> {
  if (a.relation !== null && !relationOk(a.relation)) throw new Error("Type de lien invalide.");
  const orgId = a.orgId ?? (a.orgName ? await ensureOrg(c, a.orgName, a.orgKind ?? "entreprise", cache, undo) : null);
  if (!orgId) throw new Error("Organisation manquante.");
  let isPrimary = false;
  if (a.relation === "current") {
    const cur = (await exec("liens", () =>
      reseauSchema(c.sb).from("person_organization").select("id").eq("person_id", personId).eq("is_primary", true),
    )) as { id: string }[];
    isPrimary = cur.length === 0;
  }
  const row = (await exec("lien", () =>
    reseauSchema(c.sb)
      .from("person_organization")
      .insert({
        owner_id: c.ownerId,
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
  )) as { id: string };
  undo?.push(() => reseauSchema(c.sb).from("person_organization").delete().eq("id", row.id));
  return row.id;
}

/** Un poste principal tant qu'il reste un poste actuel : le plus ancien lien actuel reprend le rôle. */
async function ensurePrimary(c: Ctx, personId: string): Promise<void> {
  const links = (await exec("liens", () =>
    reseauSchema(c.sb)
      .from("person_organization")
      .select("id, relation_kind, is_primary")
      .eq("person_id", personId)
      .order("created_at"),
  )) as { id: string; relation_kind: string | null; is_primary: boolean }[];
  const promote = primaryToSet(links);
  if (promote) {
    await exec("lien", () => reseauSchema(c.sb).from("person_organization").update({ is_primary: true }).eq("id", promote));
  }
}

export async function addAffiliation(personId: string, input: AffiliationInput): Promise<ReseauResult> {
  return run(async (c) => {
    await insertLink(c, personId, input);
    return withNetwork(c, {}, true);
  });
}

export async function updateAffiliation(
  linkId: string,
  patch: { relation?: RelationKind; role?: string | null; startDate?: string | null; endDate?: string | null; isPrimary?: boolean },
): Promise<ReseauResult> {
  return run(async (c) => {
    const link = (await exec("lien", () =>
      reseauSchema(c.sb).from("person_organization").select("person_id").eq("id", linkId).maybeSingle(),
    )) as { person_id: string } | null;
    if (!link) return { ok: false, error: "Lien introuvable." };
    const row: Record<string, unknown> = {};
    if (patch.relation !== undefined) {
      if (!relationOk(patch.relation)) return { ok: false, error: "Type de lien invalide." };
      row.relation_kind = patch.relation;
      // Redevenu actuel : plus de date de fin (sinon exclu des postes actuels) ; sinon plus principal.
      if (patch.relation === "current") row.end_date = null;
      else row.is_primary = false;
    }
    if ("role" in patch) row.role = clean(patch.role, 120);
    if ("startDate" in patch) row.start_date = isoDay(patch.startDate);
    if ("endDate" in patch && patch.relation !== "current") row.end_date = isoDay(patch.endDate);
    if (patch.isPrimary !== undefined) row.is_primary = patch.isPrimary;
    await exec("lien", () => reseauSchema(c.sb).from("person_organization").update(row).eq("id", linkId));
    await ensurePrimary(c, link.person_id);
    return withNetwork(c, {}, true);
  });
}

/** Retire le LIEN (pas l'organisation, pas le contact). */
export async function removeAffiliation(linkId: string): Promise<ReseauResult> {
  return run(async (c) => {
    const link = (await exec("lien", () =>
      reseauSchema(c.sb).from("person_organization").select("person_id").eq("id", linkId).maybeSingle(),
    )) as { person_id: string } | null;
    await exec("lien", () => reseauSchema(c.sb).from("person_organization").delete().eq("id", linkId));
    if (link) await ensurePrimary(c, link.person_id);
    return withNetwork(c, {}, true);
  });
}

interface LinkState {
  relation_kind?: string | null;
  end_date: string | null;
  is_primary: boolean;
  evidence?: string | null;
}

/** Applique des changements de lien VALIDÉS par Ben (changement de poste), chacun annulable. */
async function applyChanges(c: Ctx, personId: string, changes: AffiliationChange[], undo: Undo[]): Promise<void> {
  const rows = (await exec("organisations", () => reseauSchema(c.sb).from("organization").select("id, name"))) as { id: string; name: string }[];
  const cache = new Map(rows.map((o) => [orgNameKey(o.name), o.id]));
  const restore = async (linkId: string) => {
    const prev = (await exec("lien", () =>
      reseauSchema(c.sb).from("person_organization").select("relation_kind, end_date, is_primary, evidence").eq("id", linkId).eq("person_id", personId).maybeSingle(),
    )) as LinkState | null;
    if (!prev) throw new Error("Lien introuvable : la fiche a changé, relis la capture.");
    undo.push(() => reseauSchema(c.sb).from("person_organization").update(prev).eq("id", linkId));
  };
  // Fins et requalifications d'abord : le nouveau poste devient principal s'il n'en reste pas.
  for (const ch of changes) {
    if (!ch.include) continue;
    if (ch.type === "end") {
      await restore(ch.linkId);
      await exec("lien", () =>
        reseauSchema(c.sb)
          .from("person_organization")
          .update({ relation_kind: "past", end_date: isoDay(ch.endDate) ?? today(), is_primary: false })
          .eq("id", ch.linkId)
          .eq("person_id", personId),
      );
    } else if (ch.type === "retype") {
      if (!relationOk(ch.to)) throw new Error("Type de lien invalide.");
      await restore(ch.linkId);
      await exec("lien", () =>
        reseauSchema(c.sb)
          .from("person_organization")
          .update({
            relation_kind: ch.to,
            end_date: isoDay(ch.endDate),
            is_primary: false,
            ...(ch.evidence ? { evidence: clean(ch.evidence, 400) } : {}),
          })
          .eq("id", ch.linkId)
          .eq("person_id", personId),
      );
    }
  }
  for (const ch of changes) {
    if (!ch.include || ch.type !== "add") continue;
    // Lien que la note ne dit pas : enregistré « à préciser », il se précise dans la fiche.
    await insertLink(
      c,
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
    );
  }
  await ensurePrimary(c, personId);
}

/* ------------------------------------------------------------------ */
/* Capture                                                            */
/* ------------------------------------------------------------------ */

type PersonState = {
  id: string;
  slug: string;
  tags: string[] | null;
  phone: string | null;
  email: string | null;
  title: string | null;
  location: string | null;
  birthday: string | null;
  birthday_has_year: boolean;
  met_context: string | null;
  summary: string | null;
  last_contact_at: string | null;
};

/**
 * Enregistre un brouillon de capture VALIDÉ par Ben. Nouveau contact : fiche,
 * faits, événements (faits + rappel J-3), organisations et liens typés,
 * première rencontre. Contact existant : enrichissement (tags fusionnés,
 * champs vides complétés, jamais écrasés — sauf le poste d'un nouveau poste),
 * faits, changements de liens cochés, note datée.
 *
 * Tout ou rien : chaque écriture pose son inverse ; au premier échec, tout
 * ce qui a été écrit est défait (un nouvel essai ne duplique rien). Une fois
 * tout écrit, une relecture qui échoue ne transforme plus le succès en erreur.
 */
export async function saveCapture(draft: CaptureDraft): Promise<ReseauResult> {
  return run(async (c) => {
    const blocker = draftBlocker(draft);
    if (blocker) return { ok: false, error: blocker };
    const day = today();
    const t = reseauSchema(c.sb);
    const undo: Undo[] = [];
    const tags = [...new Set((draft.tags ?? []).map((x) => x.trim().toLocaleLowerCase("fr")).filter(Boolean))].slice(0, 12);
    const phone = clean(draft.phone, 40);
    const e164 = phone ? normalizePhone(phone).e164 : null;
    const title = clean(draft.title, 120);
    const summary = cleanText(draft.summary, 2000);
    const bday = draft.birthday && isoDay(draft.birthday.iso) ? draft.birthday : null;
    const jobChange = draft.changes.some((ch) => ch.include && ch.type === "add" && ch.relation === "current" && ch.newPosition);

    let personId = "";
    let slug = "";
    try {
      if (draft.mode === "existing" && draft.personId) {
        const p = (await exec("contact", () =>
          t
            .from("person")
            .select("id, slug, tags, phone, email, title, location, birthday, birthday_has_year, met_context, summary, last_contact_at")
            .eq("id", draft.personId!)
            .maybeSingle(),
        )) as PersonState | null;
        if (!p) return { ok: false, error: "Contact introuvable." };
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
        const previous = Object.fromEntries(Object.keys(update).map((k) => [k, p[k as keyof PersonState]]));
        await exec("contact", () => t.from("person").update(update).eq("id", personId));
        undo.push(() => t.from("person").update(previous).eq("id", personId));
      } else {
        const first = clean(draft.firstName, 80);
        const last = clean(draft.lastName, 80);
        const taken = new Set(((await exec("contacts", () => t.from("person").select("slug"))) as { slug: string }[]).map((r) => r.slug));
        const name = [first, last].filter(Boolean).join(" ") || clean(draft.descriptor, 120) || "contact";
        const inserted = (await exec("contact", () =>
          t
            .from("person")
            .insert({
              owner_id: c.ownerId,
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
            })
            .select("id, slug")
            .single(),
        )) as { id: string; slug: string };
        personId = inserted.id;
        slug = inserted.slug;
        // Défaire la fiche défait tout ce qui y pend (faits, liens, rappels, interactions : cascade).
        undo.push(() => t.from("person").delete().eq("id", personId));
      }

      // Faits, puis événements datés → faits + rappel J-3.
      const facts = draft.facts
        .filter((f) => f.include && cleanText(f.content, 1000))
        .map((f) => ({
          owner_id: c.ownerId,
          person_id: personId,
          kind: FACT_KINDS.includes(f.kind) ? f.kind : "info",
          content: cleanText(f.content, 1000),
        }));
      if (facts.length) {
        const ids = ((await exec("faits", () => t.from("fact").insert(facts).select("id"))) as { id: string }[]).map((r) => r.id);
        undo.push(() => t.from("fact").delete().in("id", ids));
      }
      for (const e of draft.events.filter((x) => x.include && cleanText(x.content, 1000))) {
        const date = isoDay(e.date);
        const fact = (await exec("événement", () =>
          t
            .from("fact")
            .insert({ owner_id: c.ownerId, person_id: personId, kind: "event_mentioned", content: cleanText(e.content, 1000), resurface_on: date })
            .select("id")
            .single(),
        )) as { id: string };
        undo.push(() => t.from("fact").delete().eq("id", fact.id));
        const due = date ? reminderDueFor(date, day) : null;
        if (due && clean(e.reminder)) {
          const rem = (await exec("rappel", () =>
            t
              .from("reminder")
              .insert({
                owner_id: c.ownerId,
                person_id: personId,
                kind: "event",
                due_date: due,
                suggested_angle: clean(e.reminder, 300),
                fact_id: fact.id,
                status: "pending",
              })
              .select("id")
              .single(),
          )) as { id: string };
          undo.push(() => t.from("reminder").delete().eq("id", rem.id));
        }
      }

      await applyChanges(c, personId, draft.changes, undo);

      // La trace datée : une rencontre (nouveau), un échange (existant) ou une note (info lue).
      const interaction =
        draft.mode === "new"
          ? { kind: draft.isInteraction ? "rencontre" : "note", title: draft.isInteraction ? "Première rencontre" : "Ajouté depuis une note" }
          : draft.isInteraction
            ? { kind: "note", title: "Capture" }
            : { kind: "note", title: jobChange ? "Changement de poste" : "Capture · info" };
      const inter = (await exec("interaction", () =>
        t
          .from("interaction")
          .insert({
            owner_id: c.ownerId,
            person_id: personId,
            kind: interaction.kind,
            title: interaction.title,
            content: summary ?? cleanText(draft.note, 4000),
            happened_at: day,
          })
          .select("id")
          .single(),
      )) as { id: string };
      undo.push(() => t.from("interaction").delete().eq("id", inter.id));
    } catch (err) {
      for (const u of undo.reverse()) {
        try {
          await u();
        } catch (e) {
          console.error("[capture] annulation incomplète :", e instanceof Error ? e.message : e);
        }
      }
      throw err;
    }

    try {
      return { ok: true, network: await readNetwork(c.sb), id: personId, slug };
    } catch (err) {
      console.warn("[capture] enregistrée, relecture du Réseau échouée :", err instanceof Error ? err.message : err);
      return { ok: true, id: personId, slug };
    }
  });
}
