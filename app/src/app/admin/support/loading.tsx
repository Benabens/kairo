import { supportRateSentence } from "@/lib/admin/support-page";
import { SUPPORT_SUBJECT } from "@/lib/support";
import { SupportSkeleton } from "@/components/admin/skeletons";
import "@/styles/admin-sante.css";
import "@/styles/admin-pages.css";

/** Support en cours de lecture : ce qui ne vient pas de la base est déjà écrit, les listes arrivent à leur place. */
export default function AdminSupportLoading() {
  return <SupportSkeleton subject={SUPPORT_SUBJECT} rate={supportRateSentence()} />;
}
