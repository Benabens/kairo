"use client";

/**
 * Les captures d'un exercice : des vignettes, l'image entière dans une fenêtre native
 * (`<dialog>`, Échap ferme et rend le focus). Envoi : la ligne d'abord (le serveur fixe le
 * chemin), puis l'image va du navigateur au bucket privé du compte, sous sa session — le
 * serveur de l'app ne voit pas le fichier. Les images se lisent par URL signée de 5 minutes.
 */
import { useRef, useState } from "react";
import { toast } from "sonner";
import { browserSupabase } from "@/lib/supabase-env";
import { captureProblem } from "@/lib/interviews/captures";
import { deleteCaptureAction, prepareCaptureAction } from "@/lib/interviews/actions";
import { CAPTURE_BUCKET, type Capture } from "@/lib/interviews/model";
import { Icon } from "@/components/ui/icons";

export function CaptureStrip({
  captures,
  urls,
  exerciseId,
  interviewId,
  onUploaded,
  onDeleted,
  onStale,
  quiet = false,
}: {
  captures: Capture[];
  urls: Record<string, string>;
  exerciseId: string | null;
  interviewId: string;
  onUploaded: (c: Capture) => void;
  onDeleted: (id: string) => void;
  /** Une URL a expiré (image qui ne se charge plus) : redemander des URL fraîches. */
  onStale: () => void;
  /** Un simple bouton, sans la phrase d'aide : rien n'est encore envoyé. */
  quiet?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<Capture | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  async function upload(files: FileList) {
    setBusy(true);
    let position = captures.length;
    for (const file of Array.from(files)) {
      const problem = captureProblem(file, new Uint8Array(await file.slice(0, 12).arrayBuffer()));
      if (problem) {
        toast.error(problem);
        continue;
      }
      const prepared = await prepareCaptureAction({ interviewId, exerciseId, mime: file.type, bytes: file.size, caption: null, position: position++ });
      if (!prepared.ok) {
        toast.error(prepared.error);
        break;
      }
      // Le client du navigateur est chargé à part : un import raté (hors ligne, version retirée) suit le même chemin
      // qu'un envoi raté (ligne préparée retirée, bouton rendu).
      const sent = await browserSupabase()
        .then((sb) => sb.storage.from(CAPTURE_BUCKET).upload(prepared.value.path, file, { contentType: file.type, upsert: false }))
        .catch((error: unknown) => ({ error }));
      if (sent.error) {
        await deleteCaptureAction(prepared.value.id);
        toast.error("La capture n'a pas pu être envoyée. Réessaie.");
        continue;
      }
      onUploaded(prepared.value);
    }
    setBusy(false);
    if (input.current) input.current.value = "";
  }

  function open(c: Capture) {
    setShown(c);
    setConfirmDelete(false);
    dialog.current?.showModal();
  }

  async function remove(c: Capture) {
    if (!confirmDelete) return setConfirmDelete(true);
    const res = await deleteCaptureAction(c.id);
    if (!res.ok) return toast.error(res.error);
    dialog.current?.close();
    onDeleted(c.id);
  }

  return (
    <>
      {captures.length > 0 ? (
        <div className="iv-shots">
          {captures.map((c, i) => (
            <button key={c.id} type="button" className="iv-shot" onClick={() => open(c)} aria-label={`Agrandir la capture ${i + 1}${c.caption ? ` : ${c.caption}` : ""}`}>
              {urls[c.path] ? (
                // eslint-disable-next-line @next/next/no-img-element -- URL signée courte du bucket privé : pas d'optimiseur d'image.
                <img src={urls[c.path]} alt="" loading="lazy" onError={onStale} />
              ) : (
                <span className="ph"><Icon name="image" size={18} /></span>
              )}
              {c.caption ? <figcaption>{c.caption}</figcaption> : null}
            </button>
          ))}
        </div>
      ) : null}
      <div className={quiet ? "iv-shots-acts quiet" : "iv-shots-acts"}>
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => e.target.files?.length && void upload(e.target.files)}
        />
        <button type="button" className={`btn ${quiet ? "btn-subtle" : "btn-ghost"} btn-sm`} disabled={busy} onClick={() => input.current?.click()}>
          <Icon name="image" size={14} /> {busy ? "Envoi…" : "Ajouter des captures"}
        </button>
        {quiet ? null : <span className="hint">JPG, PNG ou WebP, 5 Mo au plus. Elles restent privées : toi seul les vois.</span>}
      </div>
      <dialog ref={dialog} className="iv-lightbox" aria-label="Capture" onClose={() => setShown(null)}>
        {shown ? (
          <>
            <div className="iv-lightbox-head">
              <span>{shown.caption ?? "Capture"}</span>
              <span className="spacer" />
              <button type="button" className={`btn btn-sm ${confirmDelete ? "btn-ghost iv-danger" : "btn-subtle"}`} onClick={() => void remove(shown)}>
                <Icon name="trash" size={14} /> {confirmDelete ? "Confirmer la suppression" : "Supprimer"}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => dialog.current?.close()} autoFocus>Fermer</button>
            </div>
            {urls[shown.path] ? (
              // eslint-disable-next-line @next/next/no-img-element -- URL signée courte du bucket privé.
              <img className="iv-lightbox-img" src={urls[shown.path]} alt={shown.caption ?? "Capture de l'exercice"} onError={onStale} />
            ) : (
              <p className="dempty">L&apos;image se charge…</p>
            )}
          </>
        ) : null}
      </dialog>
    </>
  );
}
