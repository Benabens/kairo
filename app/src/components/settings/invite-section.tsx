"use client";

import { toast } from "sonner";
import { INVITE_URL } from "@/lib/attribution";

/**
 * Réglages → « Inviter quelqu'un » : copie le lien de la landing, marqué comme invitation
 * (utm_source=invite) pour que le compteur de lancement sache que ça vient d'un inscrit.
 * Rien d'autre : pas de parrainage, pas de récompense.
 */
export function InviteSection() {
  const copy = () => {
    void navigator.clipboard.writeText(INVITE_URL).then(
      () => toast.success("Lien copié. Envoie-le à qui cherche un stage."),
      () => toast(`Le lien à partager : ${INVITE_URL}`),
    );
  };
  return (
    <section className="set-sect" id="inviter">
      <h2>Inviter quelqu&apos;un</h2>
      <p className="set-intro">
        Un ami cherche aussi un stage ? Envoie-lui le lien de Kairo.
      </p>
      <button type="button" className="btn btn-ghost btn-sm" onClick={copy}>
        Copier le lien
      </button>
    </section>
  );
}
