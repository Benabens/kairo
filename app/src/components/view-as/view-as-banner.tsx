import { activeViewAs } from "@/lib/supabase-server";
import { ReadOnlyBanner } from "./read-only-banner";

/** Le bandeau, seulement quand une vue lecture seule est vraiment ouverte (cookie ET propriétaire). */
export async function ViewAsBanner() {
  const view = await activeViewAs().catch(() => null);
  return view ? <ReadOnlyBanner userId={view.userId} email={view.email} /> : null;
}
