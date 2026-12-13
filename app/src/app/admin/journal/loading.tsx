import { AdminPageWait } from "@/components/admin/page-wait";
import "@/styles/admin-pages.css";

/** Journal en cours de lecture : l'en-tête est déjà là, les lignes arrivent à la même place. */
export default function AdminJournalLoading() {
  return <AdminPageWait title="Journal" reading="Lecture du journal…" />;
}
