import { ago } from "@/lib/admin/admin-core";
import { readOverview } from "@/lib/admin/morning";
import { adminSupabase, loadOverview } from "@/lib/admin/server";
import { formatDateTime } from "@/lib/format";
import { AdminHeader } from "@/components/admin/admin-tabs";

export const dynamic = "force-dynamic";

/** Santé : l'état relevé par la vue d'ensemble (sentinelle, scan, quota, travaux). Refonte à venir. */
export default async function AdminHealthPage() {
  const sb = await adminSupabase();
  const now = new Date();
  const m = readOverview(await loadOverview(sb));
  const s = m.health.sentinel;

  const rows: { label: string; value: string; tone: "ok" | "warn" | "fail" | "none"; at?: string | null }[] = [
    {
      label: "Sentinelle",
      value: !s ? "aucun passage relevé" : s.ok ? "passée" : `en panne, ${s.failed} étape${s.failed > 1 ? "s" : ""} en échec`,
      tone: !s ? "none" : s.ok ? "ok" : "fail",
      at: s?.at,
    },
    { label: "Dernier scan des offres", value: m.health.lastScanAt ? ago(m.health.lastScanAt, now) : "aucun relevé", tone: "none", at: m.health.lastScanAt },
    { label: "Mode sobre", value: m.health.soberMode ? "allumé (quota proche)" : "éteint", tone: m.health.soberMode ? "warn" : "ok" },
    { label: "Travaux d’IA en échec (14 jours)", value: String(m.jobsFailed), tone: m.jobsFailed ? "fail" : "ok" },
    { label: "Travaux d’IA bloqués", value: String(m.jobsStuck), tone: m.jobsStuck ? "warn" : "ok" },
  ];

  return (
    <main className="adm">
      <AdminHeader title="Santé" current="sante" />
      <dl className="adm-health">
        {rows.map((r) => (
          <div key={r.label}>
            <dt>{r.label}</dt>
            <dd>
              <span className={`health-mark${r.tone === "none" ? "" : ` is-${r.tone}`}`}>{r.value}</span>
              {r.at ? (
                <time dateTime={r.at} className="adm-quiet">
                  {formatDateTime(r.at)}
                </time>
              ) : null}
            </dd>
          </div>
        ))}
      </dl>
    </main>
  );
}
