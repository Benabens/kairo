"use client";

/**
 * « Un souci, une idée ? » (barre latérale, chantier compte-legal 05/12) : une fenêtre native
 * (`<dialog>` : Échap la ferme, le focus y reste), un champ, « Envoyer ». La route joint la page,
 * le compte et le navigateur ; la personne le sait avant d'envoyer. La réponse arrive par e-mail.
 */
import { usePathname } from "next/navigation";
import { useRef, useState } from "react";
import { Icon } from "@/components/ui/icons";
import { CONTACT_EMAIL } from "@/lib/legal";

type Phase = { k: "edit" } | { k: "sending" } | { k: "sent" } | { k: "error"; text: string };

export function SupportButton() {
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const pathname = usePathname();
  const [message, setMessage] = useState("");
  const [phase, setPhase] = useState<Phase>({ k: "edit" });

  function open() {
    if (phase.k === "sent") {
      setPhase({ k: "edit" });
      setMessage("");
    }
    dialog.current?.showModal();
    requestAnimationFrame(() => field.current?.focus());
  }
  const close = () => dialog.current?.close();

  async function send(e?: { preventDefault(): void }) {
    e?.preventDefault();
    if (!message.trim() || phase.k === "sending") return;
    setPhase({ k: "sending" });
    const res = await fetch("/api/support", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message, page: `${pathname ?? "/"}${window.location.hash}` }),
    }).catch(() => null);
    const json = (await res?.json().catch(() => ({}))) as { error?: string } | undefined;
    if (!res?.ok) {
      setPhase({ k: "error", text: json?.error ?? `Kairo ne répond pas. Vérifie ta connexion, ou écris à ${CONTACT_EMAIL}.` });
      return;
    }
    setPhase({ k: "sent" });
  }

  const sending = phase.k === "sending";
  return (
    <>
      <button type="button" className="side-link" onClick={open} aria-label="Un souci, une idée ?" aria-haspopup="dialog">
        <Icon name="message" size={18} />
        <span className="side-label" aria-hidden="true">Un souci, une idée ?</span>
      </button>
      <dialog
        ref={dialog}
        className="support-dlg"
        aria-labelledby="support-title"
        onClick={(e) => e.target === dialog.current && !sending && close()}
        onCancel={(e) => sending && e.preventDefault()}
      >
        {phase.k === "sent" ? (
          <div className="support-in" role="status">
            <h2 id="support-title">Merci, c&apos;est envoyé</h2>
            <p className="support-note">On te répond par e-mail, en général sous deux jours ouvrés.</p>
            <div className="support-actions">
              <button type="button" className="btn btn-primary" onClick={close} autoFocus>Fermer</button>
            </div>
          </div>
        ) : (
          <form className="support-in" onSubmit={send}>
            <div className="support-head">
              <h2 id="support-title">Un souci, une idée ?</h2>
              <button type="button" className="iconbtn" onClick={close} aria-label="Fermer" disabled={sending}>
                <Icon name="x" size={15} />
              </button>
            </div>
            <label className="sr-only" htmlFor="support-message">Ton message</label>
            <textarea
              ref={field}
              id="support-message"
              className="field-in support-text"
              rows={6}
              maxLength={5000}
              value={message}
              onChange={(ev) => setMessage(ev.target.value)}
              onKeyDown={(ev) => {
                if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) void send(ev);
              }}
              placeholder="Ce qui coince, ou ce qui te manque. Une phrase suffit."
              disabled={sending}
            />
            <p className="support-note">
              Kairo joint la page où tu es, ton compte et ton navigateur, pour qu&apos;on comprenne vite.
            </p>
            {phase.k === "error" ? <p className="login-msg error" role="alert">{phase.text}</p> : null}
            <div className="support-actions">
              <button type="button" className="btn btn-ghost" onClick={close} disabled={sending}>Annuler</button>
              <button type="submit" className="btn btn-primary" disabled={sending || !message.trim()} aria-busy={sending}>
                {sending ? "Envoi…" : "Envoyer"}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </>
  );
}
