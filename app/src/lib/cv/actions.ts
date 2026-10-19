"use server";

/**
 * « Mon CV » — actions serveur : lire le CV découpé, lien court vers le PDF pour que le
 * navigateur le lise, enregistrer un découpage, une fiche, demander des propositions, la
 * Préparation d'un entretien et les réponses préparées.
 *
 * Toujours sous la session du compte (la RLS et les droits de la 165 font la garde). Sans
 * compte ici (démonstration, accès local sans connexion) : le CV fictif, et rien n'est écrit.
 * Rien de ce que contient le CV n'entre dans un journal.
 */
import { headers } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DOCUMENT_BUCKET, DOCUMENT_LINK_SECONDS, DOCUMENTS, documentPath } from "../copilot-documents";
import { devAuthEnabled } from "../dev-auth";
import { logEvent } from "../log";
import { supabaseConfigured } from "../supabase";
import { createServerSupabase } from "../supabase-server";
import { deleteLine, readAnswers, readCv, readPrep, requestSheets, saveAnswer, savePrep, saveSheet, saveSplit, savedLines, updateLineText, type CvRow } from "./db";
import { demoCv } from "./demo";
import { parsePrep, type Prep } from "./interview";
import { planSplit } from "./plan";
import { parseSheet, type Sheet } from "./sheet";
import type { DraftKind, DraftLine } from "./split";

export type CvMode = "db" | "demo" | "closed";
export type CvLoad =
  | { ok: true; mode: CvMode; lines: CvRow[]; hasPdf: boolean }
  | { ok: false; error: string };
export type Done = { ok: true } | { ok: false; error: string };

async function account(): Promise<{ sb: SupabaseClient; userId: string } | null> {
  if (!supabaseConfigured || devAuthEnabled((await headers()).get("host"))) return null;
  const sb = await createServerSupabase();
  const { data } = await sb.auth.getClaims();
  const userId = (data?.claims as { sub?: string } | undefined)?.sub;
  return userId ? { sb, userId } : null;
}

const failed = (err: unknown, fallback: string): { ok: false; error: string } => {
  // Le message d'une erreur de la base peut citer une valeur : seul son type va au journal.
  logEvent("warn", "cv.action.failed", { error: err instanceof Error ? err.name : typeof err });
  return { ok: false, error: err instanceof Error && /^[A-ZÀ-Ü1-9]/.test(err.message) && err.message.length < 140 ? err.message : fallback };
};

export async function loadCv(): Promise<CvLoad> {
  try {
    const me = await account();
    if (!me) return { ok: true, mode: "demo", lines: demoCv(), hasPdf: false };
    const [read, files] = await Promise.all([readCv(me.sb), me.sb.storage.from(DOCUMENT_BUCKET).list(me.userId, { limit: 20 })]);
    const hasPdf = (files.data ?? []).some((f) => f.name === DOCUMENTS.cv.stored);
    if (!read.available) return { ok: true, mode: "closed", lines: [], hasPdf };
    return { ok: true, mode: "db", lines: read.lines, hasPdf };
  } catch (err) {
    return failed(err, "Ton CV n'a pas pu être lu. Recharge la page.");
  }
}

/** Un lien de 60 secondes vers le PDF du compte, pour que le navigateur le lise. Jamais journalisé. */
export async function cvPdfLink(): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  try {
    const me = await account();
    if (!me) return { ok: false, error: "Pas de CV déposé ici." };
    const { data, error } = await me.sb.storage.from(DOCUMENT_BUCKET).createSignedUrl(documentPath(me.userId, "cv"), DOCUMENT_LINK_SECONDS);
    if (error || !data?.signedUrl) return { ok: false, error: "Ton CV n'a pas pu être ouvert. Dépose-le à nouveau dans Réglages › Copilote." };
    return { ok: true, url: data.signedUrl };
  } catch (err) {
    return failed(err, "Ton CV n'a pas pu être ouvert.");
  }
}

const KINDS = new Set<DraftKind>(["header", "education", "experience", "bullet", "project", "skills", "activity"]);

/** Ce que le navigateur envoie : on ne garde que des lignes de forme connue. */
function checkedDrafts(raw: unknown): DraftLine[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 400)
    .filter((d): d is Record<string, unknown> => typeof d === "object" && d !== null)
    .map((d) => ({
      key: String(d.key ?? "").slice(0, 80),
      kind: (KINDS.has(d.kind as DraftKind) ? d.kind : "activity") as DraftKind,
      section: typeof d.section === "string" ? d.section.slice(0, 80) : null,
      text: String(d.text ?? "").slice(0, 2000),
      parentKey: typeof d.parentKey === "string" ? d.parentKey.slice(0, 80) : null,
    }))
    .filter((d) => d.key && d.text.trim());
}

export async function saveSplitAction(drafts: DraftLine[]): Promise<CvLoad> {
  try {
    const me = await account();
    if (!me) return { ok: false, error: "La démonstration n'enregistre rien." };
    const read = await readCv(me.sb);
    if (!read.available) return { ok: false, error: "« Mon CV » n'est pas encore ouvert sur ton compte." };
    await saveSplit(me.sb, planSplit(savedLines(read.lines), checkedDrafts(drafts), () => crypto.randomUUID()));
    logEvent("info", "cv.split.saved", { lines: drafts.length });
    return loadCv();
  } catch (err) {
    return failed(err, "Le découpage n'a pas été enregistré. Réessaie.");
  }
}

async function write(op: (sb: SupabaseClient) => Promise<void>, fallback: string): Promise<Done> {
  try {
    const me = await account();
    if (!me) return { ok: true }; // démonstration : l'écran garde le geste en mémoire
    await op(me.sb);
    return { ok: true };
  } catch (err) {
    return failed(err, fallback);
  }
}

export async function saveSheetAction(id: string, sheet: Sheet): Promise<Done> {
  return write((sb) => saveSheet(sb, id, parseSheet(sheet)), "La fiche n'a pas été enregistrée. Réessaie.");
}

export async function updateLineAction(id: string, text: string): Promise<Done> {
  return write((sb) => updateLineText(sb, id, text), "La ligne n'a pas été modifiée. Réessaie.");
}

export async function deleteLineAction(id: string): Promise<Done> {
  return write((sb) => deleteLine(sb, id), "La ligne n'a pas été supprimée. Réessaie.");
}

export async function requestSheetsAction(ids: string[]): Promise<Done> {
  const me = await account().catch(() => null);
  if (!me) return { ok: false, error: "La démonstration ne demande pas de proposition au modèle." };
  try {
    await requestSheets(me.sb, Array.isArray(ids) ? ids.map(String) : []);
    logEvent("info", "cv.sheet.requested", { lines: Array.isArray(ids) ? ids.length : 0 });
    return { ok: true };
  } catch (err) {
    return failed(err, "La demande n'est pas partie. Réessaie.");
  }
}

export type PrepLoad = { ok: true; prep: Prep; answers: Record<string, string> } | { ok: false; error: string };

export async function loadPrepAction(applicationId: string): Promise<PrepLoad> {
  try {
    const me = await account();
    if (!me) return { ok: true, prep: parsePrep(null), answers: {} };
    const [prep, answers] = await Promise.all([readPrep(me.sb, String(applicationId)), readAnswers(me.sb)]);
    return { ok: true, prep, answers };
  } catch (err) {
    return failed(err, "La préparation n'a pas pu être lue. Recharge la page.");
  }
}

export async function savePrepAction(applicationId: string, prep: Prep): Promise<Done> {
  return write((sb) => savePrep(sb, String(applicationId), parsePrep(prep)), "La préparation n'a pas été enregistrée. Réessaie.");
}

export async function saveAnswerAction(key: string, answer: string): Promise<Done> {
  return write((sb) => saveAnswer(sb, String(key), String(answer ?? "")), "La réponse n'a pas été enregistrée. Réessaie.");
}
