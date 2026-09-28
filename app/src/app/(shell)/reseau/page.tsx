import type { Metadata } from "next";
import { Suspense } from "react";
import { ContactsPage } from "@/components/reseau/contacts-page";

export const metadata: Metadata = { title: "Réseau" };

export default function ReseauPage() {
  // useSearchParams (liens profonds ?c=, ?tri=, ?groupe=) : frontière Suspense exigée par Next.
  return (
    <Suspense fallback={null}>
      <ContactsPage />
    </Suspense>
  );
}
