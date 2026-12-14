import { notRead, readOr, spendCapUsd, unreadLine, unreadOf } from "@/lib/admin/admin-core";
import { morningFigures, morningSummary, readOverview, toTreat } from "@/lib/admin/morning";
import { adminSupabase, loadMorning } from "@/lib/admin/server";
import { AdminPageHead } from "@/components/admin/admin-page-head";
import { AdminState } from "@/components/admin/block-state";
import { MorningFigures } from "@/components/admin/morning-figures";
import { MorningSummary } from "@/components/admin/morning-summary";
import { MorningTreat } from "@/components/admin/morning-treat";

export const dynamic = "force-dynamic";

const DAY = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Zurich" });
const TIME = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Zurich" });

/** Ce que la file ne peut pas nommer quand une de ses deux listes n'a pas été lue : une phrase, pas deux. */
function unreadLists(accounts: boolean, jobs: boolean): string | null {
  if (accounts && jobs) return notRead("Les comptes et les travaux d’IA", "lus");
  if (accounts) return notRead("Les comptes", "lus");
  return jobs ? notRead("Les travaux d’IA", "lus") : null;
}

/**
 * Vue d'ensemble (ex « Ce matin ») : la phrase-relevé, la file à vider, les quatre chiffres. Un appel à la
 * vue d'ensemble, deux listes pour les noms. Vue d'ensemble illisible : la page le dit à la place du
 * relevé ; une liste illisible : la file garde ses nombres (ils viennent de la vue d'ensemble) et le dit.
 */
export default async function AdminMorningPage() {
  const sb = await adminSupabase();
  const now = new Date();
  const data = await loadMorning(sb);
  const time = TIME.format(now);

  if (data.overview.kind !== "read") {
    return (
      <main className="adm adm-morning">
        <AdminPageHead title="Vue d’ensemble" sub={DAY.format(now)} />
        <AdminState kind={unreadOf(data.overview)} lead>
          {unreadLine(unreadOf(data.overview), "La vue d’ensemble", "lue")}
        </AdminState>
      </main>
    );
  }

  const m = readOverview(data.overview.value);
  const ctx = { capUsd: spendCapUsd(process.env.KAIRO_SPEND_CAP_USD), now };
  const lists = { accounts: readOr(data.accounts, []), jobs: readOr(data.jobs, []) };

  return (
    <main className="adm adm-morning">
      <AdminPageHead title="Vue d’ensemble" sub={`${DAY.format(now)}, relevé à ${time}`} />
      <MorningSummary summary={morningSummary(m, ctx)} />
      <MorningTreat
        items={toTreat(m, lists, ctx)}
        readAt={now.toISOString()}
        readTime={time}
        unread={unreadLists(data.accounts.kind !== "read", data.jobs.kind !== "read")}
      />
      <MorningFigures figures={morningFigures(m, ctx)} />
    </main>
  );
}
