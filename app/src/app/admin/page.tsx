import { spendCapUsd } from "@/lib/admin/admin-core";
import { morningFigures, morningSummary, readOverview, toTreat } from "@/lib/admin/morning";
import { adminSupabase, loadMorning } from "@/lib/admin/server";
import { SUPPORT_INBOX_HREF } from "@/lib/admin/support";
import { AdminHeader } from "@/components/admin/admin-tabs";
import { MorningFigures } from "@/components/admin/morning-figures";
import { MorningSummary } from "@/components/admin/morning-summary";
import { MorningTreat } from "@/components/admin/morning-treat";

export const dynamic = "force-dynamic";

const DAY = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Zurich" });
const TIME = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Zurich" });

/** Ce matin : la phrase-relevé, la file à vider, les quatre chiffres. Un appel à la vue d'ensemble. */
export default async function AdminMorningPage() {
  const sb = await adminSupabase();
  const now = new Date();
  const data = await loadMorning(sb);
  const m = readOverview(data.overview);
  const ctx = { capUsd: spendCapUsd(process.env.KAIRO_SPEND_CAP_USD), now };
  const time = TIME.format(now);

  return (
    <main className="adm adm-morning">
      <AdminHeader title="Ce matin" current="matin" sub={`${DAY.format(now)}, relevé à ${time}`} />
      <MorningSummary summary={morningSummary(m, ctx)} />
      <MorningTreat items={toTreat(m, data, ctx)} readAt={now.toISOString()} readTime={time} supportHref={SUPPORT_INBOX_HREF} />
      <MorningFigures figures={morningFigures(m, ctx)} />
    </main>
  );
}
