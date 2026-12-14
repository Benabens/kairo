import { journalViews } from "@/lib/admin/journal";
import { JournalSkeleton } from "@/components/admin/skeletons";
import "@/styles/admin-comptes.css";
import "@/styles/admin-pages.css";

/** Journal en cours de lecture : les familles de gestes sont déjà là, les lignes arrivent à leur place. */
export default function AdminJournalLoading() {
  return <JournalSkeleton views={journalViews([]).map((v) => v.label)} />;
}
