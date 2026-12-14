import { navEntry } from "@/lib/admin/nav";
import { HealthSkeleton } from "@/components/admin/skeletons";
import "@/styles/admin-sante.css";

/** Santé en cours de lecture : les six tâches et les interrupteurs sous leur nom, leur état en attente. */
export default function AdminHealthLoading() {
  return <HealthSkeleton anchors={navEntry("sante").anchors} />;
}
