"use server";

/**
 * Réglages › Profil candidat › « Documents » : ce que le compte a déposé (CV, relevé de notes), et la
 * suite d'un dépôt fait par le navigateur. Le fichier va du navigateur au stockage privé du
 * compte, sous sa session (`apply-documents/<compte>/…`, migration 050) : le serveur de l'app ne
 * le voit pas, et rien n'en est écrit dans un journal.
 */
import { headers } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import { registerCv } from "./apply-cloud-actions";
import { DOCUMENT_BUCKET, DOCUMENT_KINDS, DOCUMENTS, documentKind, documentPath, documentsIn, type DocumentKind } from "./account-documents";
import { devAuthEnabled } from "./dev-auth";
import { isOwner } from "./owner";
import { supabaseConfigured } from "./supabase-env";
import { createServerSupabase } from "./supabase-server";

export type DocumentsLoad =
  /** `userId` null : pas de session ici (démonstration, fixtures) — le dépôt reste en mémoire. */
  | { ok: true; userId: string | null; documents: Record<DocumentKind, boolean> }
  | { ok: false; error: string };
export type DocumentDone = { ok: true } | { ok: false; error: string };

const NONE = Object.fromEntries(DOCUMENT_KINDS.map((kind) => [kind, false])) as Record<DocumentKind, boolean>;

/** La session du compte, ou null sans compte (fixtures, démonstration, accès local sans connexion). */
async function account(): Promise<{ sb: SupabaseClient; userId: string } | null> {
  if (!supabaseConfigured || devAuthEnabled((await headers()).get("host"))) return null;
  const sb = await createServerSupabase();
  const { data } = await sb.auth.getClaims();
  const userId = (data?.claims as { sub?: string } | undefined)?.sub;
  return userId ? { sb, userId } : null;
}

export async function loadDocuments(): Promise<DocumentsLoad> {
  try {
    const me = await account();
    if (!me) return { ok: true, userId: null, documents: NONE };
    const { data, error } = await me.sb.storage.from(DOCUMENT_BUCKET).list(me.userId, { limit: 20 });
    if (error) return { ok: false, error: "Tes documents n'ont pas pu être lus. Recharge la page." };
    return { ok: true, userId: me.userId, documents: documentsIn((data ?? []).map((file) => file.name)) };
  } catch {
    return { ok: false, error: "Tes documents n'ont pas pu être lus. Recharge la page." };
  }
}

/**
 * Le dépôt ou le retrait d'un document, côté serveur. Le CV d'un compte qui tient son profil
 * candidat ici y est aussi noté présent ou absent (`registerCv`), pour que « Profil candidat »
 * dise la même chose.
 */
async function settle(kind: string, present: boolean): Promise<DocumentDone> {
  const known = documentKind(kind);
  if (!known) return { ok: false, error: "Ce document n'existe pas." };
  const failed = present ? "Le document n'est pas arrivé. Dépose-le à nouveau." : "Le document n'a pas pu être retiré. Réessaie.";
  try {
    const me = await account();
    if (!me) {
      // Démonstration : le profil de démonstration note son CV en mémoire ; rien d'autre à faire.
      if (known === "cv") await registerCv(present);
      return { ok: true };
    }
    const bucket = me.sb.storage.from(DOCUMENT_BUCKET);
    if (present) {
      const { data, error } = await bucket.list(me.userId, { search: DOCUMENTS[known].stored, limit: 5 });
      if (error || !data?.some((file) => file.name === DOCUMENTS[known].stored)) return { ok: false, error: failed };
    } else {
      const { error } = await bucket.remove([documentPath(me.userId, known)]);
      if (error) return { ok: false, error: failed };
    }
    if (known === "cv" && !(await isOwner(me.sb))) {
      const noted = await registerCv(present);
      if (!noted.ok) return { ok: false, error: failed };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: failed };
  }
}

/** Après le dépôt par le navigateur : le document est-il vraiment arrivé dans le dossier du compte ? */
export async function confirmDocument(kind: string): Promise<DocumentDone> {
  return settle(kind, true);
}

/** Retire le document du dossier du compte. */
export async function removeDocument(kind: string): Promise<DocumentDone> {
  return settle(kind, false);
}
