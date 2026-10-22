import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { OfferPage } from "@/components/modal/offer-page";
import { getServerOfferPage } from "@/lib/data-server";
import { isOfferId } from "@/lib/offer-route";

/**
 * Page d'une offre : la fiche en page complète, à sa propre adresse (nouvel onglet, lien
 * partagé, rechargement). Un clic simple sur une offre ouvre la même fiche en fenêtre, par-dessus
 * l'écran, avec cette adresse (`lib/offer-nav.tsx`).
 */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const read = isOfferId(id) ? await getServerOfferPage(id) : null;
  return { title: read?.status === "ok" ? `${read.opp.title} — ${read.opp.company}` : "Offre" };
}

export default async function OffrePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isOfferId(id)) notFound();
  const read = await getServerOfferPage(id);
  if (read.status === "missing") notFound();
  if (read.status === "error") {
    return (
      <div className="scroll">
        <div className="page offer-page">
          <p className="offer-missing" role="alert">
            La fiche n&apos;a pas pu être lue. Recharge la page dans un instant.
          </p>
        </div>
      </div>
    );
  }
  // `key` : une autre offre repart de son propre état.
  return <OfferPage key={read.opp.id} initial={read.opp} initialExpiry={read.expiry} />;
}
