import { AdminPageWait } from "@/components/admin/page-wait";
import "@/styles/admin-pages.css";

/** Support en cours de lecture : l'en-tête est déjà là, les blocs arrivent à la même place. */
export default function AdminSupportLoading() {
  return <AdminPageWait title="Support" reading="Lecture du support…" />;
}
