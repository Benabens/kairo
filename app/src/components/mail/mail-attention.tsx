"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { read, takeOnce } from "@/lib/read";
import { gmailNeedsReconnect } from "@/lib/mail-gmail";
import { Icon } from "@/components/ui/icons";

const dismissedKey = (day: string) => `kairo:gmail-reconnect-dismissed:${day}`;
type Attention = { reconnect: boolean; pending: number } | null;
type MailAttentionRead = Awaited<ReturnType<typeof read<"mail-attention">>>;
const MailAttentionContext = createContext<Attention>(null);

/**
 * `preload` : la lecture lancée par le layout du shell avec sa lecture groupée (chantier perf-donnees,
 * 27/11). Lancée au montage, elle partait ~0,3 s après l'écran, et la carte « e-mails à vérifier »
 * d'Aujourd'hui apparaissait après coup. Prise une fois (`takeOnce`) ; `null` (lecture échouée) : on relit.
 * Un `router.refresh()` relance le layout, donc une lecture neuve : la pastille suit.
 */
export function MailAttentionProvider({ children, preload }: { children: ReactNode; preload?: Promise<MailAttentionRead | null> }) {
  const [attention, setAttention] = useState<Attention>(null);
  const [show, setShow] = useState(false);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Zurich" }).format(new Date());
  useEffect(() => {
    const taken = takeOnce(preload);
    let live = true;
    // Par une requête ordinaire, pas une action : un clic sur un lien pendant la lecture ne se perd plus.
    const got = taken ? taken.then((s) => s ?? read("mail-attention")) : read("mail-attention");
    void got.then((state) => {
      if (!live) return;
      const reconnect = gmailNeedsReconnect(state.gmail.box);
      setAttention({ reconnect, pending: state.pending });
      setShow(reconnect && !localStorage.getItem(dismissedKey(day)));
    });
    return () => {
      live = false;
    };
  }, [day, preload]);
  return (
    <MailAttentionContext.Provider value={attention}>
      {show ? (
        <aside className="mail-global-alert" role="alert">
          <Icon name="info" size={16} />
          <span>Autorisation Gmail retirée ou expirée.</span>
          <Link href="/courrier">Reconnecter Gmail dans Courrier</Link>
          <button
            type="button"
            className="iconbtn"
            aria-label="Masquer cette alerte pour aujourd'hui"
            onClick={() => { localStorage.setItem(dismissedKey(day), "1"); setShow(false); }}
          >
            <Icon name="x" size={14} />
          </button>
        </aside>
      ) : null}
      {children}
    </MailAttentionContext.Provider>
  );
}

export function TodayMailAttention() {
  const state = useContext(MailAttentionContext);
  if (!state || (!state.reconnect && state.pending === 0)) return null;
  return (
    <section className="dcard today-mail-attention" aria-label="Courrier à traiter">
      <Link href="/courrier" className="today-mail-attention-link">
        <Icon name={state.reconnect ? "info" : "mail"} size={16} />
        <span>
          {state.reconnect ? "Reconnecter Gmail" : null}
          {state.reconnect && state.pending ? " · " : null}
          {state.pending ? `${state.pending} e-mail${state.pending > 1 ? "s" : ""} à vérifier` : null}
        </span>
        <Icon name="arrow" size={14} />
      </Link>
    </section>
  );
}
