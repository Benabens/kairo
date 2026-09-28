"use client";

/**
 * Aujourd'hui — bloc « Réseau » (section dédiée, à côté de « Ce qui t'attend »
 * qui ne parle que des candidatures : rien n'est dupliqué). Les rappels du
 * Réseau en retard, du jour ou de la semaine, et le nombre de signaux bien
 * notés (70+) de l'espace chez une organisation où Ben a un contact, avec le
 * lien vers l'Inbox filtrée.
 */
import Link from "next/link";
import { useMemo, type CSSProperties } from "react";
import { toast } from "sonner";
import { openOnKey } from "@/components/ui/atoms";
import { formatCount } from "@/lib/format";
import { strongSignalsWithContact, STRONG_SCORE } from "@/lib/reseau/network-offers";
import { isDerivedReminder } from "@/lib/reseau/reminders";
import { selectContact, selectReminders, useNetworkState, useNetworkStore } from "@/lib/reseau/store";
import { useSpace } from "@/lib/space";
import { useAppState } from "@/lib/store";
import { Avatar } from "./ui";

const KIND_NOTE = { birthday: "anniversaire", follow_up: "relance", event: "rappel" } as const;

export function TodayNetwork({ rowClass = "", delay }: { rowClass?: string; delay?: (i: number) => CSSProperties | undefined }) {
  const net = useNetworkState();
  const store = useNetworkStore();
  const state = useAppState();
  const { space } = useSpace();
  const reminders = useMemo(() => selectReminders(net).filter((r) => r.section !== "later"), [net]);
  const strong = useMemo(
    () => strongSignalsWithContact({ links: net.links, opportunities: state.opportunities, applications: state.applications, space }),
    [net.links, state.opportunities, state.applications, space],
  );
  if (!net.available || net.contacts.length === 0) return null;
  const shown = reminders.slice(0, 5);

  return (
    <section className="block" aria-labelledby="net-title">
      <div className="block-head">
        <h2 id="net-title">Réseau</h2>
        <span className="block-count">{reminders.length}</span>
        <span className="block-note">rappels de tes contacts</span>
        <Link className="block-link" href="/reseau">
          Ouvrir le Réseau
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M5 12h14m-6-6 6 6-6 6" />
          </svg>
        </Link>
      </div>
      <div className="agenda">
        {net.linksAvailable && strong.length > 0 ? (
          <Link className="r-strong" href="/inbox?reseau=1">
            <b>{formatCount(strong.length)}</b>
            {strong.length > 1 ? ` signaux bien notés (${STRONG_SCORE}+)` : ` signal bien noté (${STRONG_SCORE}+)`} où tu as un contact
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M5 12h14m-6-6 6 6-6 6" />
            </svg>
          </Link>
        ) : null}
        {shown.length === 0 ? <p className="block-empty">Aucun rappel cette semaine — ton réseau est à jour.</p> : null}
        {shown.map((r, i) => {
          const c = selectContact(net, r.personId);
          if (!c) return null;
          const tone = r.days < 0 ? "danger" : r.days === 0 ? "warn" : "";
          const open = () => store.openContact(c.id);
          return (
            <div key={r.id} className={`ag-row ag-row-act r-agrow${rowClass}`} style={delay?.(i)} tabIndex={0} onClick={open} onKeyDown={openOnKey(open)}>
              <Avatar contact={c} />
              <div className="ag-body">
                <div className="ag-title">{r.title}</div>
                <div className="ag-meta">
                  {KIND_NOTE[r.kind]}
                  {r.detail ? (
                    <>
                      <span className="sep">·</span>
                      <span className="r-ellip">{r.detail}</span>
                    </>
                  ) : null}
                </div>
              </div>
              {isDerivedReminder(r.id) ? (
                <button
                  type="button"
                  className="ag-act"
                  onClick={(e) => {
                    e.stopPropagation();
                    open();
                  }}
                >
                  Ouvrir
                </button>
              ) : (
                <button
                  type="button"
                  className="ag-act"
                  onClick={async (e) => {
                    e.stopPropagation();
                    const res = await store.setReminderStatus(r.id, "done");
                    if (res.ok) toast.success(`${r.title} : fait.`);
                  }}
                >
                  Fait
                </button>
              )}
              <div className={`ag-when ${tone}`}>
                <b>{r.when}</b>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
