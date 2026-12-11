import { notFound, redirect } from "next/navigation";
import { isAccountId, registryHref } from "@/lib/admin/accounts";
import { adminSupabase } from "@/lib/admin/server";

export const dynamic = "force-dynamic";

/** L'ancienne adresse d'une fiche (/admin/comptes/<id>) : la même fiche, ouverte sur le registre. */
export default async function AccountPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await adminSupabase();
  if (!isAccountId(id)) notFound();
  redirect(registryHref({ view: "tous", sort: { key: "activite", dir: "desc" }, account: id }));
}
