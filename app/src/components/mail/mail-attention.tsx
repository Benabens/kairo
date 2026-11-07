"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { fetchMailAttention } from "@/lib/mail-actions";
import { gmailNeedsReconnect } from "@/lib/mail-gmail";
import { Icon } from "@/components/ui/icons";

const dismissedKey = (day: string) => `kairo:gmail-reconnect-dismissed:${day}`;

export function GlobalMailAlert() {
  const [show, setShow] = useState(false);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Zurich" }).format(new Date());
  useEffect(() => {
    if (localStorage.getItem(dismissedKey(day))) return;
    void fetchMailAttention().then((state) => setShow(gmailNeedsReconnect(state.gmail.box)));
  }, [day]);
  if (!show) return null;
  return (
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
  );
}

export function TodayMailAttention() {
  const [state, setState] = useState<{ reconnect: boolean; pending: number } | null>(null);
  useEffect(() => {
    void fetchMailAttention().then((value) => setState({ reconnect: gmailNeedsReconnect(value.gmail.box), pending: value.pending }));
  }, []);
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
