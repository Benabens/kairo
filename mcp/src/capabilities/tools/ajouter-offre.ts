import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import type { Ctx } from "../../core/context.js";
import { fromDbError, KairoError } from "../../core/errors.js";
import { annulationRef, annulationTexte, enregistrer, Journal, type UniteJournal } from "../../kairo/annulation.js";
import { OPPORTUNITY_VIEW } from "../../kairo/columns.js";
import {
  addActivity,
  assertWriteAccess,
  candidatureForOffer,
  createCandidature,
  offerBrief,
  stableUuid,
  writeError,
} from "../../kairo/ecritures.js";
import { inline } from "../../kairo/tiers.js";
import { candidatureRef, confirmer, offerLabel, refuseExpired, stepLabel } from "./_ecriture.js";

/**
 * « Ajouter » du kanban de l'app (`persistManualOpportunity`, app/src/lib/data.ts), depuis une
 * ADRESSE : Kairo ne lit JAMAIS l'adresse (ni LinkedIn, ni aucune autre). La base dit si le compte
 * connaît déjà l'annonce (`kairo_find_offer_by_url`, 096 : même annonce, autre adresse) ; sinon
 * l'offre est créée PRIVÉE (visible du seul compte, `added_by` et l'empreinte `manual:<compte>:`
 * forcés par la base) avec le titre et l'entreprise donnés par la personne. Sa description vient
 * plus tard de la passe `registry_jobs.py enrich` du worker, seulement si l'adresse est celle d'un
 * site du registre ou d'une annonce Greenhouse / Lever (API du fournisseur) — jamais l'adresse lue.
 */

const ESPACES = { stage: ["internship", "internship"], emploi: ["job", "job"], programme: ["program", "excellence_program"] } as const;
type Espace = keyof typeof ESPACES;
const ESPACE_LABEL: Record<Espace, string> = { stage: "Stages", emploi: "Jobs", programme: "Programmes" };

// Même normalisation que `scraper/dedupe.py::norm` et `normForHash` de l'app.
const NON_WORD = /[^\p{L}\p{N}_\s]+/gu;
function norm(s: string): string {
  return s.toLowerCase().trim().replace(NON_WORD, " ").replace(/\s+/g, " ").trim();
}

/** Empreinte de contenu (titre + société + lieu), identique à `contentHash` de l'app. */
function contentHash(title: string, company: string, location: string): string {
  return createHash("sha256")
    .update(`${norm(title)}|${norm(company)}|${norm(location)}`)
    .digest("hex");
}

function normalizeUrl(raw: string): string {
  const u = raw.trim();
  return /^https?:\/\//i.test(u) ? u : `https://${u}`;
}

/** Espace par défaut : le titre dit stage (comme `mail_is_internship`, 176) ; sinon emploi. */
function espaceDuTitre(title: string): Espace {
  return /\b(intern|internship|internships|stage|stagiaire|praktikum|praktikant|werkstudent|placement|co-?op|alternance|apprenti)/i.test(
    title,
  )
    ? "stage"
    : "emploi";
}

/** Préfère l'offre du catalogue (`added_by` vide) à celle du compte, comme `findOpportunity` de l'app. */
function pick(rows: { id: string; added_by: string | null }[]): string | null {
  const sorted = [...rows].sort((a, b) => (a.added_by === null ? 0 : 1) - (b.added_by === null ? 0 : 1) || a.id.localeCompare(b.id));
  return sorted[0]?.id ?? null;
}

async function byColumn(sb: SupabaseClient, column: "dedupe_hash" | "url", values: string[]): Promise<string | null> {
  const { data, error } = await sb.from(OPPORTUNITY_VIEW).select("id,added_by").in(column, values).limit(20);
  if (error) throw fromDbError(error);
  return pick((data ?? []) as { id: string; added_by: string | null }[]);
}

/** L'annonce que le compte voit déjà pour cette adresse (096) ; sans la 096 : l'adresse exacte. */
async function byUrl(sb: SupabaseClient, url: string): Promise<string | null> {
  const { data, error } = await sb.rpc("kairo_find_offer_by_url", { p_url: url });
  if (error) return byColumn(sb, "url", [url]);
  return typeof data === "string" && data ? data : null;
}

/** Mêmes titre, société et lieu (annonce de page carrière, sans empreinte de contenu), comme `findOpportunityByContent`. */
async function byContent(sb: SupabaseClient, title: string, company: string, location: string): Promise<string | null> {
  const like = (v: string) =>
    `%${norm(v)
      .split(" ")
      .filter(Boolean)
      .map((w) => w.replace(/[\\%_]/g, "\\$&"))
      .join("%")}%`;
  const { data, error } = await sb
    .from(OPPORTUNITY_VIEW)
    .select("id,title,company,location,added_by")
    .ilike("title", like(title))
    .ilike("company", like(company))
    .limit(1000);
  if (error) throw fromDbError(error);
  type Row = { id: string; title: string; company: string; location: string | null; added_by: string | null };
  const [t, c, l] = [title, company, location].map(norm);
  return pick(((data ?? []) as Row[]).filter((r) => norm(r.title) === t && norm(r.company) === c && norm(r.location ?? "") === l));
}

export default defineTool({
  name: "ajouter_offre",
  title: "Ajouter une offre par son adresse",
  description:
    "Ajoute à la Wishlist (colonne Repéré) une annonce donnée par son ADRESSE, comme « Ajouter » du kanban de l'app. " +
    "Kairo ne lit JAMAIS l'adresse (ni LinkedIn, ni aucun site) : s'il connaît déjà l'annonce (même annonce, autre adresse), " +
    "il la rattache ; sinon il crée une offre PRIVÉE (visible de toi seul) avec le titre et l'entreprise donnés — " +
    "obligatoires dans ce cas, tels qu'écrits sur l'annonce que la personne a sous les yeux, jamais devinés. " +
    "Demande d'abord la confirmation de la personne. N'envoie aucune candidature. Rend un jeton `annuler`.",
  input: z.object({
    url: z
      .string()
      .trim()
      .min(4)
      .max(2048)
      .regex(/^(https?:\/\/)?[^\s/]+\.[^\s]+$/i, "url : adresse web invalide")
      .describe("Adresse de l'annonce (https://…). Jamais ouverte par Kairo."),
    titre: z.string().trim().min(1).max(300).optional().describe("Intitulé du poste, tel qu'écrit sur l'annonce."),
    entreprise: z.string().trim().min(1).max(200).optional().describe("Entreprise, telle qu'écrite sur l'annonce."),
    lieu: z.string().trim().max(200).optional().describe("Lieu, tel qu'écrit sur l'annonce (facultatif)."),
    espace: z
      .enum(["stage", "emploi", "programme"])
      .optional()
      .describe("Espace de l'app : stage, emploi ou programme. Défaut : stage si l'intitulé le dit, sinon emploi."),
  }),
  output: z.object({
    statut: z
      .enum(["ajoutee", "rattachee", "deja_suivie", "refusee"])
      .describe(
        "ajoutee = offre privée créée + Wishlist ; rattachee = annonce déjà connue de Kairo, ajoutée à la Wishlist ; " +
          "refusee = la personne n'a pas confirmé : rien n'a été écrit.",
      ),
    offre: z.object({ id: z.string(), titre: z.string(), entreprise: z.string(), privee: z.boolean() }).nullable(),
    candidature: candidatureRef.nullable(),
    message: z.string(),
    annulation: annulationRef,
  }),
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },

  async run(ctx, { url: raw, titre, entreprise, lieu, espace }) {
    const url = normalizeUrl(raw);
    const location = lieu ?? "";
    const hash = titre && entreprise ? contentHash(titre, entreprise, location) : null;
    const mine = hash ? `manual:${ctx.user.userId}:${hash}` : null;

    // Lectures seulement jusqu'à la confirmation : l'annonce que le compte voit déjà ?
    let knownId = hash && mine ? await byColumn(ctx.db, "dedupe_hash", [hash, mine]) : null;
    knownId ??= await byUrl(ctx.db, url);
    if (!knownId && titre && entreprise) knownId = await byContent(ctx.db, titre, entreprise, location);

    const journal = new Journal();
    if (knownId) {
      const offer = await offerBrief(ctx.db, knownId);
      if (!offer) throw new KairoError("introuvable", "Offre introuvable pour ce compte.");
      const offre = { id: offer.id, titre: offer.title, entreprise: offer.company, privee: false };
      const existing = await candidatureForOffer(ctx.db, offer.id);
      if (existing) {
        return {
          statut: "deja_suivie" as const,
          offre,
          candidature: { id: existing.id, etape: stepLabel(existing.status), offre },
          message: `Kairo connaît déjà cette annonce : elle est dans ton Pipeline (${stepLabel(existing.status)}).`,
          annulation: null,
        };
      }
      refuseExpired(offer);
      await assertWriteAccess(ctx.db);
      const label = offerLabel(offer);
      const decision = await confirmer(ctx, `Kairo connaît déjà cette annonce : ajouter « ${label} » à ta Wishlist (colonne Repéré) ?`, [
        { objet: label, avant: "pas dans ton Pipeline", apres: "Repéré (Wishlist) — annonce déjà connue de Kairo" },
      ]);
      if (decision === "refuse") {
        return { statut: "refusee" as const, offre, candidature: null, message: "Rien n'a été ajouté.", annulation: null };
      }
      const saved = await wishlist(ctx, journal.unite(label, "Repéré (Wishlist)", "pas dans ton Pipeline"), offer.id, true);
      const annulation = await enregistrer(ctx, "ajouter_offre", journal);
      ctx.log.info("écriture", { action: "ajouter_offre", known: true, created: saved.created });
      return {
        statut: saved.created ? ("rattachee" as const) : ("deja_suivie" as const),
        offre,
        candidature: { id: saved.id, etape: stepLabel(saved.status), offre: { ...offre } },
        message: saved.created
          ? "Annonce déjà connue de Kairo : ajoutée à ta Wishlist."
          : `Déjà dans ton Pipeline (${stepLabel(saved.status)}).`,
        annulation,
      };
    }

    if (!titre || !entreprise || !mine) {
      throw new KairoError(
        "entree_invalide",
        "Kairo ne connaît pas encore cette annonce et ne lit jamais l'adresse elle-même : donne le titre du poste et " +
          "l'entreprise tels qu'ils sont écrits sur l'annonce (et le lieu si tu l'as), sans les deviner.",
      );
    }
    await assertWriteAccess(ctx.db);
    const space = espace ?? espaceDuTitre(titre);
    const label = offerLabel({ company: entreprise, title: titre });
    const decision = await confirmer(
      ctx,
      `Créer l'offre privée « ${label} »${location ? ` (${location})` : ""} dans ${ESPACE_LABEL[space]} et l'ajouter à ta ` +
        "Wishlist (colonne Repéré) ? Kairo n'ouvre pas l'annonce : sa description arrivera plus tard seulement si son site " +
        "est connu de Kairo.",
      [
        { objet: label, avant: null, apres: `offre privée (${ESPACE_LABEL[space]}${location ? `, ${location}` : ""}) — ${url}` },
        { objet: label, avant: "pas dans ton Pipeline", apres: "Repéré (Wishlist)" },
      ],
    );
    if (decision === "refuse") {
      return { statut: "refusee" as const, offre: null, candidature: null, message: "Rien n'a été ajouté.", annulation: null };
    }

    const [dbSpace, kind] = ESPACES[space];
    const opportunityId = stableUuid(ctx.user.userId, "ajouter_offre", mine);
    const now = ctx.clock.now().toISOString();
    const { error } = await ctx.db.from("opportunity").insert({
      id: opportunityId,
      dedupe_hash: mine,
      space: dbSpace,
      kind,
      title: titre,
      company: entreprise,
      location,
      remote: /remote|télétravail|à distance/i.test(location),
      url,
      salary_min: null,
      salary_max: null,
      currency: null,
      source: "custom:manual",
      posted_at: ctx.clock.today(),
      deadline: null,
      starts_at: null,
      ends_at: null,
      scraped_at: now,
      added_by: ctx.user.userId,
    });
    if (error) throw writeError(error);
    // Une seule unité : l'annulation retire la timeline, la carte, puis l'offre — celle-ci seulement si plus
    // rien ne s'y rattache (une autre candidature, un CV adapté…).
    const unite = journal.unite(label, "offre privée + Repéré (Wishlist)", "supprimées").ajout("opportunity", opportunityId);
    const saved = await wishlist(ctx, unite, opportunityId, false);
    const annulation = await enregistrer(ctx, "ajouter_offre", journal);
    ctx.log.info("écriture", { action: "ajouter_offre", known: false, created: saved.created });
    const offre = { id: opportunityId, titre, entreprise, privee: true };
    return {
      statut: "ajoutee" as const,
      offre,
      candidature: { id: saved.id, etape: stepLabel(saved.status), offre: { id: opportunityId, titre, entreprise } },
      message: "Offre privée créée et ajoutée à ta Wishlist.",
      annulation,
    };
  },

  render(out) {
    const o = out.offre;
    const id = out.candidature ? ` · candidature ${out.candidature.id}` : "";
    return `${o ? `${out.message} — ${inline(o.entreprise)} — ${inline(o.titre)}` : out.message}${id}${annulationTexte(out.annulation)}`;
  },
});

/** La carte Wishlist et sa ligne de timeline (comme `manualApplication` + `manualActivity` de l'app), notées au journal. */
async function wishlist(ctx: Ctx, unite: UniteJournal, opportunityId: string, known: boolean) {
  const saved = await createCandidature(ctx.db, {
    id: stableUuid(ctx.user.userId, "ajouter_offre:app", opportunityId),
    opportunityId,
    status: "saved",
  });
  if (!saved.created) return saved;
  unite.ajout("application", saved.id, { depuis: saved.updated_at, intacte: true });
  const content = `Ajouté par son adresse depuis un assistant (MCP) dans Repéré${known ? " — annonce déjà connue de Kairo" : ""}.`;
  const activityId = stableUuid(ctx.user.userId, "ajouter_offre:activity", saved.id);
  if (await addActivity(ctx.db, { id: activityId, applicationId: saved.id, type: "status_change", content })) {
    unite.ajout("activity", activityId, { ecrit: { type: "status_change", content } });
  }
  return saved;
}
