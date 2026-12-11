import Link from "next/link";
import { ADMIN_HREF } from "@/lib/admin/morning";

/** Un compte nommé par son adresse, vers sa fiche ; un compte effacé n'a plus de fiche ni d'adresse. */
export function AccountLink({ id, email }: { id: string; email: string | null }) {
  return email ? (
    <Link href={`${ADMIN_HREF.comptes}/${id}`} className="adm-acc">
      {email}
    </Link>
  ) : (
    <span className="adm-quiet">Compte supprimé</span>
  );
}
