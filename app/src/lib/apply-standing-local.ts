/**
 * La file à candidater SANS base (données d'exemple) : les objets de l'app traduits en lignes
 * de base, puis la MÊME référence (`applyStandingOf`) — jamais une seconde règle. Avec une base,
 * c'est `inbox_view` / `inbox_standing` (migration 199) qui rend ces champs.
 */
import { applyStandingOf, type ApplyStanding, type StandingPolicy } from "./apply-standing";
import type { CompanyReapply } from "./company-history";
import { orgNameKey } from "./reseau/capture";
import type { Application, ApplicationEvent, Opportunity } from "./types";

/** Les règles des données d'exemple : une phrase source chacune, comme en base. */
export const MOCK_APPLY_POLICIES: StandingPolicy[] = [
  {
    id: "mock-policy-datadog", firm_key: "datadog", rule: "limit", max_applications: 1, period: null, cooldown: null, reapply_on: null,
    scope: "firm", source_quote: "We do not allow multiple applications.", source_url: "https://careers.datadoghq.com/faq/", source_kind: "careers",
  },
  {
    id: "mock-policy-amazon", firm_key: "amazon", rule: "after_rejection", max_applications: null, period: null, cooldown: "P6M", reapply_on: null,
    scope: "firm", source_quote: "Candidates who were not selected may reapply after 6 months.", source_url: "https://www.amazon.jobs/faq", source_kind: "careers",
  },
];

/** Les groupes de noms (clés normalisées) → la table clé → clé du groupe de `kairo_company_groups`. */
function groupRows(groups: readonly (readonly string[])[]): { match_key: string; group_key: string }[] {
  return groups.flatMap((keys) => {
    const sorted = [...new Set(keys)].sort();
    return sorted.length > 1 ? sorted.map((k) => ({ match_key: k, group_key: sorted[0] })) : [];
  });
}

export function localApplyStanding(input: {
  ids: readonly string[];
  opportunities: Readonly<Record<string, Opportunity>> | readonly Opportunity[];
  applications: readonly Application[];
  events: readonly ApplicationEvent[];
  aliasGroups: readonly (readonly string[])[];
  policies?: readonly StandingPolicy[];
  reapplies?: readonly CompanyReapply[];
  today: string;
}): Record<string, ApplyStanding> {
  const all = Array.isArray(input.opportunities) ? (input.opportunities as Opportunity[]) : Object.values(input.opportunities);
  const byId = new Map(all.map((o) => [o.id, o]));
  const offerRow = (o: Opportunity) => ({
    id: o.id, company: o.company, title: o.title, url: o.url ?? null, source: o.source ?? null, duplicate_of: null,
    apply_limit_quote: null, reapply_quote: null,
    rank_flags: [],
  });
  return applyStandingOf({
    offers: input.ids.flatMap((id) => (byId.has(id) ? [offerRow(byId.get(id)!)] : [])),
    copies: [],
    applications: input.applications.flatMap((a) => {
      const o = byId.get(a.opportunityId);
      return o
        ? [{
            id: a.id, opportunity_id: a.opportunityId, status: a.status, current_step: a.currentStep ?? null, apply_status: a.applyStatus,
            applied_at: a.appliedAt, submitted_at: a.submittedAt, last_contact_at: a.lastContactAt, updated_at: a.updatedAt ?? "",
            company: o.company, title: o.title, apply_limit_quote: null, reapply_quote: null,
            dossier: a.dossier,
          }]
        : [];
    }),
    events: input.events.map((e) => ({ application_id: e.applicationId, step: e.step, occurred_at: e.occurredAt })),
    groups: groupRows(input.aliasGroups),
    policies: (input.policies ?? []).map((p) => ({ ...p, firm_key: orgNameKey(p.firm_key) })),
    reapplies: (input.reapplies ?? []).map((r) => ({ match_key: orgNameKey(r.company), months: r.months, note: r.note, updated_at: "" })),
    today: input.today,
  });
}
