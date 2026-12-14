import { AccountsSkeleton } from "@/components/admin/skeletons";
import "@/styles/admin-comptes.css";

/** Comptes en cours de lecture : les vues, la recherche et les colonnes du registre, les lignes en attente. */
export default function AdminAccountsLoading() {
  return <AccountsSkeleton />;
}
