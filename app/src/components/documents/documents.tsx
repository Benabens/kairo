"use client";

import { useId, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { DOCUMENT_BUCKET, DOCUMENT_KINDS, DOCUMENTS, documentPath, documentProblem, type DocumentKind } from "@/lib/account-documents";
import { confirmDocument, removeDocument, type DocumentsLoad } from "@/lib/account-documents-actions";
import { browserSupabase, supabaseConfigured } from "@/lib/supabase-env";
import { read as readLecture } from "@/lib/read";

/**
 * Réglages › Profil candidat › « Documents » (série du 13/10, point 16) : le CV et le relevé de
 * notes se déposent une fois ; Mon CV et les dossiers de candidature s'en servent. Pour tous les
 * comptes. Le fichier va du navigateur au stockage privé du compte, sous sa session.
 *
 * L'état est partagé par tous les contrôles de la page (le CV se règle aussi dans « Profil
 * candidat ») : un dépôt fait à un endroit se lit à l'autre.
 */
type State =
  | { status: "loading" }
  | { status: "error"; error: string }
  | { status: "ready"; userId: string | null; documents: Record<DocumentKind, boolean> };

let state: State = { status: "loading" };
let started = false;
/** Lecture lancée par la page Réglages (`components/settings/preload.tsx`), prise au premier abonnement. */
let primed: Promise<DocumentsLoad> | null = null;
const listeners = new Set<() => void>();

/** Réglages : la lecture des documents part avec la page ; sans effet si elle a déjà eu lieu. */
export function primeDocuments(load: Promise<DocumentsLoad>): void {
  if (!started && !primed) primed = load;
}

function set(next: State): void {
  state = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!started) {
    started = true;
    const load = primed ?? readLecture("documents");
    primed = null;
    void load.then(
      (loaded) => set(loaded.ok ? { status: "ready", userId: loaded.userId, documents: loaded.documents } : { status: "error", error: loaded.error }),
      () => set({ status: "error", error: "Tes documents n'ont pas pu être lus. Recharge la page." }),
    );
  }
  return () => void listeners.delete(listener);
}

const read = (): State => state;
const useDocuments = (): State => useSyncExternalStore(subscribe, read, read);

/** Un document : son état, le déposer, le remplacer, le retirer. */
export function DocumentControl({ kind, onChange }: { kind: DocumentKind; onChange?: (present: boolean) => void }) {
  const docs = useDocuments();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();
  const { label } = DOCUMENTS[kind];

  if (docs.status === "loading") return <p className="set-static" role="status">Lecture…</p>;
  if (docs.status === "error") return <p className="ap-error" role="alert">{docs.error}</p>;
  const present = docs.documents[kind];
  const settled = (next: boolean): void => {
    set({ ...docs, documents: { ...docs.documents, [kind]: next } });
    onChange?.(next);
  };

  async function upload(file: File) {
    setError(null);
    const problem = documentProblem(file, new Uint8Array(await file.slice(0, 5).arrayBuffer()));
    if (problem) return setError(problem);
    if (docs.status !== "ready") return;
    if (supabaseConfigured && !docs.userId) return setError("Connecte-toi à Kairo pour déposer un document.");
    setBusy(true);
    try {
      // Du navigateur au stockage privé du compte, sous sa session : le serveur de l'app ne voit pas le fichier.
      if (docs.userId) {
        const { error: failed } = await (await browserSupabase())
          .storage.from(DOCUMENT_BUCKET)
          .upload(documentPath(docs.userId, kind), file, { upsert: true, contentType: "application/pdf" });
        if (failed) throw new Error("upload");
      }
      const done = await confirmDocument(kind);
      if (!done.ok) throw new Error("settle");
      settled(true);
      toast.success(`${label} déposé`);
    } catch {
      setError("Le document n'a pas pu être déposé. Réessaie.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  async function remove() {
    setError(null);
    setBusy(true);
    const done = await removeDocument(kind);
    setBusy(false);
    if (!done.ok) return setError(done.error);
    settled(false);
  }

  return (
    <div className="ap-cv">
      <p className="set-static">
        <span className={present ? "" : "dim"}>{present ? "Déposé (PDF)" : "Aucun document déposé"}</span>
        <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => input.current?.click()} aria-label={`${present ? "Remplacer" : "Déposer un PDF"} : ${label}`} aria-describedby={error ? errorId : undefined}>
          {busy ? "Dépôt…" : present ? "Remplacer" : "Déposer un PDF"}
        </button>
        {present ? (
          <button type="button" className="btn btn-subtle btn-sm" disabled={busy} onClick={() => void remove()} aria-label={`Retirer : ${label}`}>
            Retirer
          </button>
        ) : null}
      </p>
      <input
        ref={input}
        type="file"
        accept="application/pdf,.pdf"
        className="sr-only"
        tabIndex={-1}
        aria-label={`Fichier : ${label} (PDF)`}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void upload(file);
        }}
      />
      {error ? (
        <p className="ap-error" id={errorId} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function Documents() {
  return (
    <>
      <p className="set-intro">
        Dépose-les une fois : Mon CV et tes dossiers de candidature s&apos;en servent. PDF, 5 Mo au plus.
        Ils restent dans ton espace privé et ne partent que dans les candidatures que tu remplis.
      </p>
      <ul className="doc-list">
        {DOCUMENT_KINDS.map((kind) => (
          <li className="doc-row" key={kind}>
            <span className="doc-label">{DOCUMENTS[kind].label}</span>
            <DocumentControl kind={kind} />
          </li>
        ))}
      </ul>
    </>
  );
}
