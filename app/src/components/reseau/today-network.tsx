"use client";

/**
 * Aujourd'hui — l'encart « Réseau » (un clin d'œil, pas une page) : les offres bien notées de
 * l'espace chez une organisation où tu as un contact, NOMMÉES avec ce contact (retour de Ben du
 * 02/11 : un compteur « signaux bien notés » ne disait rien), puis les trois rappels les plus
 * proches (en retard, du jour, de la semaine), « Fait » ou « Ouvrir ». Rien à dire : l'encart
 * n'est pas là (ni phrase de remplissage, ni carte vide).
 */
import Link from "next/link";
import { useId, useMemo } from "react";
import { toast } from "sonner";
import { openOnKey, ScoreBadge, Tile } from "@/components/ui/atoms";
import { OfferLink, offerRowHandlers } from "@/components/ui/offer-link";
import { Icon } from "@/components/ui/icons";
import { formatCount } from "@/lib/format";
import { isProvisionalScore } from "@/lib/constants";
import { strongOffersWithContact } from "@/lib/reseau/network-offers";
import { isDerivedReminder } from "@/lib/reseau/reminders";
import { selectContact, selectReminders, useNetworkState, useNetworkStore } from "@/lib/reseau/store";
import { useSpace } from "@/lib/space";
import { useAppState, useAppStore } from "@/lib/store";
import { Avatar } from "./ui";

const SHOWN = 3;
/** Offres nommées dans l'encart ; au-delà, un lien vers l'Inbox filtrée. */
const OFFERS_SHOWN = 3;

export function TodayNetwork({ className = "" }: { className?: string }) {
  const titleId = useId();
  const net = useNetworkState();
  const store = useNetworkStore();
  const app = useAppStore();
  const state = useAppState();
  const { space } = useSpace();
  const reminders = useMemo(() => selectReminders(net).filter((r) => r.section !== "later"), [net]);
  const strong = useMemo(
    () => (net.linksAvailable ? strongOffersWithContact({ links: net.links, opportunities: state.opportunities, applications: state.applications, space }) : []),
    [net.linksAvailable, net.links, state.opportunities, state.applications, space],
  );
  const offers = strong.filter((x) => selectContact(net, x.personId)).slice(0, OFFERS_SHOWN);
  const shown = reminders.slice(0, SHOWN);
  if (!net.available || net.contacts.length === 0 || (offers.length === 0 && shown.length === 0)) return null;
  const more = strong.length - offers.length;

  return (
    <section className={`dcard ${className}`.trim()} aria-labelledby={titleId}>
      <div className="dcard-head">
        <Icon name="users" size={15} className="dcard-ico" />
        <h2 id={titleId}>Réseau</h2>
        {reminders.length ? <span className="dcount">{reminders.length}</span> : null}
        <Link className="block-link" href="/reseau">
          Ouvrir
          <Icon name="arrow" size={13} strokeWidth={2} />
        </Link>
      </div>
      <div className="agenda dlist">
        {offers.map(({ opportunity: o, personId, organizationName }) => {
          const c = selectContact(net, personId)!;
          const open = () => app.openDrawer(o.id);
          return (
            <div key={o.id} className="ag-row ag-row-scored has-olink" tabIndex={0} {...offerRowHandlers(o.id, open)}>
              <Tile company={o.company} />
              <div className="ag-body">
                <div className="ag-title"><OfferLink id={o.id} url={o.url} onOpen={open} stretch focusable={false}>{o.title}</OfferLink></div>
                <div className="ag-meta">
                  {o.company}
                  <span className="sep">·</span>
                  {`ton contact : ${c.name}`}
                  {organizationName && organizationName !== o.company ? ` (${organizationName})` : null}
                </div>
              </div>
              <ScoreBadge score={o.score} provisional={isProvisionalScore(o)} />
            </div>
          );
        })}
        {more > 0 ? (
          <Link className="r-strong" href="/inbox?reseau=1">
            {more > 1 ? `${formatCount(more)} autres offres où tu as un contact` : "1 autre offre où tu as un contact"}
            <Icon name="arrow" size={13} strokeWidth={2} />
          </Link>
        ) : null}
        {shown.map((r) => {
          const c = selectContact(net, r.personId);
          if (!c) return null;
          const tone = r.days < 0 ? "danger" : r.days === 0 ? "warn" : "";
          const open = () => store.openContact(c.id);
          return (
            <div key={r.id} className="ag-row ag-row-act r-agrow" tabIndex={0} onClick={open} onKeyDown={openOnKey(open)}>
              <Avatar contact={c} />
              <div className="ag-body">
                <div className="ag-title">{r.title}</div>
                {r.detail ? <div className="ag-meta">{r.detail}</div> : null}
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
