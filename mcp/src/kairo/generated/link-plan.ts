// Généré par `npm run sync:link` depuis app/src/lib/interviews/link.ts (et ce qu'il importe). Ne pas éditer.
// biome-ignore-all lint: code de l'app regroupé par esbuild, relu et testé à la source (app/src/lib/).
// Empreinte du regroupement : 839617d2b035e6cbd7bd56774cb3eb986391824c1c79ce9e5331c52ae3649a4f
// @ts-nocheck — typé par la façade src/kairo/rattachement.ts.

// ../app/src/lib/constants.ts
var SPACES = [
  { id: "stages", label: "Stages", kinds: ["internship"] },
  { id: "jobs", label: "Jobs", kinds: ["job"] },
  {
    id: "programmes",
    label: "Programmes",
    kinds: ["scholarship", "excellence_program", "hackathon", "conference", "api_credits", "research_program", "lab_request"],
  },
];
var SPACE_IDS = SPACES.map((s) => s.id);
var SPACE_LABELS = Object.fromEntries(SPACES.map((s) => [s.id, s.label]));
var KIND_TO_SPACE = SPACES.reduce((acc, space) => {
  for (const kind of space.kinds) acc[kind] = space.id;
  return acc;
}, {});
var KANBAN_COLUMNS = [
  {
    status: "saved",
    label: "Wishlist",
    statuses: ["saved"],
    colorVar: "var(--st-wishlist)",
  },
  {
    status: "applied",
    label: "Candidaté",
    statuses: ["applied", "followed_up"],
    colorVar: "var(--st-applied)",
  },
  {
    status: "replied",
    label: "Réponse",
    statuses: ["replied"],
    colorVar: "var(--st-response)",
  },
  {
    status: "interview",
    label: "Entretien",
    statuses: ["interview"],
    colorVar: "var(--st-interview)",
  },
  {
    status: "offer",
    label: "Offre",
    statuses: ["offer"],
    colorVar: "var(--st-offer)",
  },
];
var KANBAN_ACTIVE_STATUSES = KANBAN_COLUMNS.flatMap((c) => c.statuses);
var SCORE_TIERS = [
  { id: "top", label: "Excellent", range: "90+", min: 90, max: 100 },
  { id: "great", label: "Très bon", range: "80-89", min: 80, max: 89 },
  { id: "good", label: "Bon", range: "70-79", min: 70, max: 79 },
  { id: "fair", label: "Moyen", range: "60-69", min: 60, max: 69 },
  { id: "weak", label: "Faible", range: "1-59", min: 1, max: 59 },
];
var HIDDEN_TIERS = [
  { id: "dropped", label: "Écartées par les règles", range: "0" },
  { id: "unscored", label: "Non notées", range: "—" },
];
var TIER_LABELS = Object.fromEntries([...SCORE_TIERS, ...HIDDEN_TIERS].map((t) => [t.id, t.label]));

// ../app/src/lib/dossier.ts
function reviewFields(d) {
  return d.fields.filter((f) => f.kind !== "hidden");
}
var SELECT_TYPES = /* @__PURE__ */ new Set(["multi_value_single_select", "multi_value_multi_select"]);
function isEmptyValue(v) {
  return v === void 0 || v === null || v === "" || (Array.isArray(v) && v.length === 0);
}
function isClosedSensitive(f) {
  return f.kind === "sensitive" && SELECT_TYPES.has(f.type) && (f.options?.length ?? 0) > 0;
}
function sensitiveValue(f) {
  const options = f.options ?? [];
  const given = (Array.isArray(f.value) ? f.value : typeof f.value === "string" && f.value !== "" ? [f.value] : []).filter((v) =>
    options.includes(v),
  );
  if (f.type === "multi_value_multi_select") return [...new Set(given)];
  return given.length === 1 ? given[0] : "";
}
function runnerEntry(d, f) {
  const e = d.runner?.fields?.[f.key];
  if (!e) return null;
  if (e.value !== void 0 && JSON.stringify(e.value) !== JSON.stringify(f.value)) return null;
  return e;
}
function runnerOlderThan(d, iso) {
  const ran = Date.parse(d.runner?.at ?? ""),
    then = Date.parse(iso);
  return Number.isFinite(ran) && Number.isFinite(then) && ran < then;
}
function fieldOptions(d, f) {
  const fromPage = d.runner?.fields?.[f.key]?.options;
  if (fromPage && fromPage.length) return fromPage;
  return f.options ?? [];
}
function fieldView(d, f, venue = "local") {
  const raw = runnerEntry(d, f);
  const r = raw && f.kind === "sensitive" ? { status: raw.status } : raw;
  const closed = isClosedSensitive(f);
  const empty = closed ? isEmptyValue(sensitiveValue(f)) : isEmptyValue(f.value);
  const options = fieldOptions(d, f);
  const editable = closed || (f.kind !== "sensitive" && f.kind !== "file" && f.kind !== "hidden" && f.kind !== "attestation");
  let issue = null;
  if (f.kind === "attestation") {
    if (f.required && f.value !== true) issue = "attestation";
  } else if (closed) {
    const fresh = r && !runnerOlderThan(d, f.editedAt ?? d.generatedAt) ? r : null;
    if (empty) issue = "sensitive_missing";
    else if (fresh?.status === "no_option") issue = "no_option";
    else if (fresh?.status === "error") issue = "error";
  } else if (f.kind === "sensitive") {
    const stale = f.answered === true && runnerOlderThan(d, d.generatedAt);
    const moot = f.flag === "optionnel" && !f.required;
    if (!moot && (f.answered === false || (r?.status === "sensitive_missing" && !stale))) issue = "sensitive_missing";
  } else if ((f.required || r?.status === "required_empty") && empty) {
    issue = "required_empty";
  } else if (r?.status === "no_option") {
    issue = "no_option";
  } else if (r?.status === "not_found" && f.required) {
    issue = "not_found";
  } else if (r?.status === "error") {
    issue = "error";
  } else if (r?.status === "mismatch") {
    issue = "mismatch";
  }
  let note = null;
  if (!issue) {
    if (f.edited) note = "modifié par toi";
    else if (closed) note = venue === "cloud" ? "Pré-rempli depuis ton profil candidat" : "Pré-rempli depuis ton profil local";
    else if (r?.status === "filled" && r.chosen) note = `Sur le formulaire : « ${r.chosen} »`;
    else if (r?.status === "not_found" && !empty) note = "Absent du formulaire en ligne";
    else if (f.kind === "free_text" && !empty && f.flag === "a_valider") note = "Brouillon à relire";
    else if (!empty && f.confidence === "low") note = "À vérifier";
  }
  const unanswered = f.kind === "sensitive" ? !closed && f.answered === false && f.flag === "optionnel" : empty;
  const quiet = !issue && unanswered && !f.required && f.kind !== "attestation";
  return { f, issue, note, options, editable, quiet };
}
var DOSSIER_STATE_LABELS = {
  preparing: "En préparation",
  to_complete: "À compléter",
  to_validate: "À valider",
  validated: "Validé",
  ready_to_send: "Prêt à envoyer",
  to_fix: "À corriger",
  sending: "Envoi en cours",
  sent: "Envoyée",
};
function plural(n, one, many) {
  return `${n} ${n > 1 ? many : one}`;
}
function dossierSummary(app, venue = "local") {
  const status = app.applyStatus;
  if (!status) return null;
  const d = app.dossier;
  const views = d ? reviewFields(d).map((f) => fieldView(d, f, venue)) : [];
  const cloud = venue === "cloud";
  const issues = views.filter((v) => v.issue);
  const missingRequired = issues.some(
    (v) => v.issue === "required_empty" || v.issue === "attestation" || (v.issue === "sensitive_missing" && v.editable),
  );
  const n = issues.length;
  const toSettle = n ? `${plural(n, "champ", "champs")} à régler avant l'envoi` : "";
  const mk = (state, line) => ({
    state,
    label: DOSSIER_STATE_LABELS[state],
    line,
    views,
    issues,
    canValidate: d !== null && !missingRequired,
  });
  if (status === "queued" || !d) return mk("preparing", `Kairo prépare le dossier depuis ton profil ${cloud ? "candidat" : "local"}.`);
  if (status === "submitted") return mk("sent", "Candidature envoyée.");
  if (status === "submitting") return mk("sending", cloud ? "Envoi en cours." : "Envoi en cours depuis ton Mac.");
  if (n || status === "needs_human" || status === "failed") {
    const line = toSettle || app.applyError || "L'envoi s'est arrêté : à reprendre.";
    return mk(status === "approved" || status === "needs_human" || status === "failed" ? "to_fix" : "to_complete", line);
  }
  if (status === "drafted" || status === "ready") return mk("to_validate", "Relis les réponses, puis valide.");
  const ran = d.runner && (!app.approvedAt || d.runner.at >= app.approvedAt);
  if (ran && d.runner?.ok) return mk("ready_to_send", "Essai à blanc réussi : rien n'est parti.");
  if (cloud) return mk("validated", "Validé. Lance un essai à blanc : Kairo remplit le formulaire sans rien envoyer.");
  return mk(
    "validated",
    "Validé. L'essai à blanc tourne sur ton Mac : demande-le à Claude, ou colle la commande dans le Terminal. Rien n'est envoyé.",
  );
}

// ../app/src/lib/timeline.ts
var STEP_LABELS = {
  wishlist: "Wishlist",
  prep_queued: "Dossier en préparation",
  prep_drafted: "Dossier à compléter",
  prep_ready: "Dossier à valider",
  prep_approved: "Dossier validé",
  prep_submitting: "Envoi en cours",
  prep_needs_human: "Dossier à corriger",
  sent: "Envoyée",
  followed_up: "Relancée",
  replied: "Réponse reçue",
  oa: "Test en ligne",
  oa_done: "Test en ligne passé",
  phone_screen: "Appel de présélection",
  tech_interview: "Entretien technique",
  final_round: "Dernier tour",
  offer: "Offre",
  rejected: "Refus",
  ghosted: "Sans nouvelles",
  ignored: "Ignorée",
};
var KANBAN_OF_STEP = {
  wishlist: "saved",
  prep_queued: "saved",
  prep_drafted: "saved",
  prep_ready: "saved",
  prep_approved: "saved",
  prep_submitting: "saved",
  prep_needs_human: "saved",
  sent: "applied",
  followed_up: "followed_up",
  replied: "replied",
  oa: "interview",
  oa_done: "interview",
  phone_screen: "interview",
  tech_interview: "interview",
  final_round: "interview",
  offer: "offer",
  rejected: "rejected",
  ghosted: "ghosted",
  ignored: "ignored",
};
function isStep(v) {
  return typeof v === "string" && v in STEP_LABELS;
}
function prepStep(applyStatus) {
  switch (applyStatus) {
    case "queued":
      return "prep_queued";
    case "drafted":
      return "prep_drafted";
    case "ready":
      return "prep_ready";
    case "approved":
      return "prep_approved";
    case "submitting":
      return "prep_submitting";
    case "needs_human":
      return "prep_needs_human";
    case "submitted":
      return "sent";
    case "failed":
      return "prep_needs_human";
    default:
      return null;
  }
}
function legacyStepFor(app) {
  if (app.status === "saved") return prepStep(app.applyStatus) ?? "wishlist";
  const map = {
    applied: "sent",
    followed_up: "followed_up",
    replied: "replied",
    interview: "tech_interview",
    offer: "offer",
    rejected: "rejected",
    ghosted: "ghosted",
    ignored: "ignored",
  };
  return map[app.status];
}
function latestEvent(events) {
  if (events.length === 0) return null;
  return [...events].sort((a, b) => (b.occurredAt + b.createdAt).localeCompare(a.occurredAt + a.createdAt))[0];
}
function realPrepStep(app) {
  const prep = prepStep(app.applyStatus);
  if (prep === "prep_approved" && dossierSummary(app)?.state === "to_fix") return "prep_needs_human";
  return prep;
}
var OUTCOME_STATUSES = /* @__PURE__ */ new Set(["rejected", "ghosted", "offer"]);
function currentStepOf(app, events) {
  const last = latestEvent(events);
  const prep = realPrepStep(app);
  if (prep && prep !== "sent" && (!last || last.step === "wishlist" || last.step.startsWith("prep_"))) return prep;
  if (last && isStep(last.step) && OUTCOME_STATUSES.has(app.status) && KANBAN_OF_STEP[last.step] !== app.status) {
    return legacyStepFor(app);
  }
  if (last && isStep(last.step)) return last.step;
  return prep ?? legacyStepFor(app);
}
var FOLLOW_UP_DAYS = 10;
var DAY = 864e5;
function dateOnly(iso) {
  return iso.slice(0, 10);
}
function addDays(iso, n) {
  return new Date(/* @__PURE__ */ new Date(dateOnly(iso) + "T00:00:00Z").getTime() + n * DAY).toISOString().slice(0, 10);
}
function urgencyOf(dueAt, today) {
  if (!dueAt) return "none";
  const d = dateOnly(dueAt);
  if (d < today) return "overdue";
  if (d === today) return "today";
  return d <= addDays(today, 7) ? "week" : "later";
}
function fmtDay(iso) {
  return /* @__PURE__ */ new Date(dateOnly(iso) + "T00:00:00Z").toLocaleDateString("fr-CH", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}
function nextActionFor(app, events, today, venue = "local") {
  const step = currentStepOf(app, events);
  const last = latestEvent(events);
  const mk = (label, dueAt, resume, link = null) => ({
    label,
    dueAt,
    urgency: urgencyOf(dueAt, today),
    resume,
    link,
  });
  const summary = step.startsWith("prep_") ? dossierSummary(app, venue) : null;
  const toSettle = summary?.issues.length ?? 0;
  const settle = `${toSettle} champ${toSettle > 1 ? "s" : ""} à régler`;
  switch (step) {
    case "prep_queued":
      return mk("Dossier en préparation", today, "dossier");
    case "prep_drafted":
      return mk(toSettle > 0 ? settle : "Dossier à compléter", today, "dossier");
    case "prep_ready":
      return mk("Valider le dossier", today, "dossier");
    case "prep_approved":
      if (venue === "cloud")
        return mk(summary?.state === "ready_to_send" ? "Envoyer depuis la page de l'annonce" : "Lancer un essai à blanc", today, "runner");
      return mk(summary?.state === "ready_to_send" ? "Envoyer depuis ton Mac" : "Lancer l'essai à blanc sur ton Mac", today, "runner");
    case "prep_submitting":
      return mk("Envoi en cours", today, "runner");
    case "prep_needs_human":
      return mk(toSettle > 0 ? settle : "Finir l'envoi toi-même", today, "dossier");
    case "oa": {
      const due = last?.dueAt ?? null;
      return mk(due ? `Test en ligne à passer avant le ${fmtDay(due)}` : "Test en ligne à passer", due, "link", last?.link ?? null);
    }
    case "oa_done": {
      const due = addDays(last?.occurredAt ?? today, FOLLOW_UP_DAYS);
      return mk(`Attendre la suite, relancer le ${fmtDay(due)}`, due, "drawer");
    }
    case "phone_screen":
    case "tech_interview":
    case "final_round": {
      const when = last?.occurredAt ?? null;
      if (when && dateOnly(when) >= today) {
        return mk(
          `${STEP_LABELS[step]} le ${fmtDay(when)}${last?.note ? ` — ${last.note.slice(0, 60)}` : ""}`,
          dateOnly(when),
          "link",
          last?.link ?? null,
        );
      }
      const due = addDays(when ?? today, FOLLOW_UP_DAYS);
      return mk(`Attendre la suite, relancer le ${fmtDay(due)}`, due, "drawer");
    }
    case "sent":
    case "followed_up":
    case "replied": {
      const base = last?.occurredAt ?? app.lastContactAt ?? app.appliedAt ?? today;
      const due = addDays(base, FOLLOW_UP_DAYS);
      return mk(step === "replied" ? `Répondre / relancer le ${fmtDay(due)}` : `Relancer le ${fmtDay(due)}`, due, "drawer");
    }
    case "offer":
      return mk("Répondre à l'offre", last?.dueAt ? dateOnly(last.dueAt) : today, "drawer", last?.link ?? null);
    default:
      return null;
  }
}

// ../app/src/lib/agenda/text.ts
function isWebLink(s) {
  return !!s && /^https?:\/\/\S+$/i.test(s);
}

// ../app/src/lib/agenda/echeance.ts
var TITLE_MAX = 200;
var NOTE_MAX = 500;
var QUOTE_MAX = 500;
function toRow(d) {
  return {
    kind: d.kind,
    title: d.title.trim().slice(0, TITLE_MAX),
    company: d.company?.trim() ? d.company.trim().slice(0, TITLE_MAX) : null,
    application_id: d.applicationId,
    timing: d.timing,
    precision: d.precision,
    due_day: d.precision === "none" ? null : d.dueDay,
    due_at: d.precision === "none" || d.precision === "day" ? null : d.dueAt,
    duration_min: d.durationMin,
    plan_day: d.planDay,
    platform: d.platform?.trim() || null,
    language: d.language?.trim() || null,
    link: isWebLink(d.link) ? d.link : null,
    note: d.note?.trim() ? d.note.trim().slice(0, NOTE_MAX) : null,
    source: d.source,
    source_key: d.sourceKey,
    quote: d.quote?.trim() ? d.quote.trim().slice(0, QUOTE_MAX) : null,
  };
}

// ../app/src/lib/agenda/when.ts
var DEFAULT_TIME_ZONE = "Europe/Zurich";
function partsIn(ms, tz) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const out = {};
  for (const p of fmt.formatToParts(new Date(ms))) if (p.type !== "literal") out[p.type] = Number(p.value);
  return out;
}
function todayIn(tz, now = /* @__PURE__ */ new Date()) {
  const p = partsIn(now.getTime(), tz);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}
function dayIn(iso, tz) {
  return todayIn(tz, new Date(iso));
}
var HOUR = String.raw`(\d{1,2})\s*(?:h|:)\s*(\d{2})?`;

// ../app/src/lib/agenda/timeline.ts
var INTERVIEW_STEPS = ["phone_screen", "tech_interview", "final_round"];
function echeanceOfStep(event, company, today, tz = DEFAULT_TIME_ZONE) {
  if (event.source === "email") return null;
  const step = event.step;
  const test = step === "oa";
  const interview = INTERVIEW_STEPS.includes(step);
  const at = test ? event.dueAt : interview ? event.occurredAt : null;
  const day = at ? dayIn(at, tz) : null;
  if (!day || day < today) return null;
  return {
    kind: test ? "test" : "interview",
    title: STEP_LABELS[step],
    company: company?.trim() || null,
    applicationId: event.applicationId,
    timing: test ? "before" : "at",
    precision: "day",
    dueDay: day,
    dueAt: null,
    durationMin: null,
    planDay: null,
    platform: null,
    language: null,
    link: isWebLink(event.link) ? event.link : null,
    note: event.note?.trim() ? event.note.trim().slice(0, NOTE_MAX) : null,
    source: "manual",
    sourceKey: `event:${event.id}`,
    quote: null,
  };
}

// ../app/src/lib/step-plan.ts
var CONTACT_STEPS = ["sent", "followed_up", "replied"];
function deriveApplication(app, events, forcedStep, today, venue) {
  const list = [...events];
  const step = forcedStep ?? currentStepOf(app, list);
  const next = nextActionFor({ ...app, currentStep: step }, list, today, venue);
  const status = KANBAN_OF_STEP[step];
  return {
    ...app,
    status,
    currentStep: step,
    nextAction: next?.label ?? null,
    nextActionDate: next?.dueAt ?? null,
    nextDueAt: next?.dueAt ? `${next.dueAt}T00:00:00.000Z` : null,
    appliedAt: status === "applied" && app.appliedAt === null ? today : app.appliedAt,
    lastContactAt: CONTACT_STEPS.includes(step) ? today : app.lastContactAt,
  };
}
function planStep(ctx, step, opts, id) {
  const event = {
    id,
    applicationId: ctx.app.id,
    step,
    occurredAt: opts.occurredAt ?? ctx.now,
    dueAt: opts.dueAt ?? null,
    note: opts.note?.trim() ? opts.note.trim() : null,
    link: opts.link?.trim() ? opts.link.trim() : null,
    source: opts.source ?? "manual",
    createdAt: ctx.now,
  };
  const application = deriveApplication(ctx.app, [event, ...ctx.events], opts.currentStep ?? step, ctx.now.slice(0, 10), ctx.venue);
  const echeance = ctx.echeances ? echeanceOfStep(event, ctx.company, todayIn(DEFAULT_TIME_ZONE, new Date(ctx.now))) : null;
  return { event, application, echeance };
}

// ../app/src/lib/interviews/link.ts
var STEP_OF_KIND = {
  online_test: "oa",
  phone_screen: "phone_screen",
  technical: "tech_interview",
  behavioral: "tech_interview",
  case_study: "tech_interview",
  final_round: "final_round",
  other: "tech_interview",
};
function stepOfKind(kind) {
  return STEP_OF_KIND[kind];
}
var SETTLED = ["offer", "rejected", "ghosted", "ignored"];
function linkEffect(status, events, interview) {
  const step = stepOfKind(interview.kind);
  if (events.some((e) => e.step === step && e.occurredAt.slice(0, 10) === interview.heldOn)) return null;
  return {
    step,
    occurredAt: `${interview.heldOn}T12:00:00.000Z`,
    note: interview.title,
    moveCard: !SETTLED.includes(status),
  };
}
function stepAfterLink(app, eventsBefore, effect) {
  return effect.moveCard ? effect.step : currentStepOf(app, [...eventsBefore]);
}
function planLink(ctx, interview, eventId) {
  const effect = linkEffect(ctx.app.status, ctx.events, interview);
  if (!effect) return null;
  const plan = planStep(
    ctx,
    effect.step,
    { occurredAt: effect.occurredAt, note: effect.note, currentStep: stepAfterLink(ctx.app, ctx.events, effect) },
    eventId,
  );
  return { ...plan, effect };
}

// ../app/src/lib/interviews/model.ts
var OUTCOME_LABELS = {
  pending: "En attente",
  passed: "Réussi",
  rejected: "Refusé",
  no_news: "Sans nouvelles",
  cancelled: "Annulé",
};
var CAPTURE_MAX_BYTES = 5 * 1024 * 1024;

// ../app/src/lib/interviews/outcome.ts
var TEST_DONE_STEP = "oa_done";
var AFTER_TEST = ["phone_screen", "tech_interview", "final_round", "offer", "rejected", "ghosted", "ignored"];
function testIsBehind(i, today) {
  if (i.kind !== "online_test" || i.outcome === "cancelled") return false;
  return i.outcome !== "pending" || i.heldOn < today;
}
function echeancesOfTest(echeances, heldOn, open, tz = DEFAULT_TIME_ZONE) {
  const candidates = echeances.filter(
    (e) =>
      e.kind === "test" && (e.doneAt === null) === open && dayIn(e.createdAt, tz) <= heldOn && (e.dueDay === null || e.dueDay >= heldOn),
  );
  const days = new Set(candidates.map((e) => e.dueDay ?? ""));
  return days.size > 1 ? { matched: [], ambiguous: candidates.length } : { matched: candidates, ambiguous: 0 };
}
function stepInstant(events, heldOn) {
  const dayEnd = Date.parse(`${heldOn}T23:59:59.999Z`);
  const tests = events.filter((e) => e.step === "oa" && Date.parse(e.occurredAt) <= dayEnd).map((e) => Date.parse(e.occurredAt));
  const lo = tests.length ? Math.max(...tests) : Number.NEGATIVE_INFINITY;
  const later = events.filter((e) => AFTER_TEST.includes(e.step) && Date.parse(e.occurredAt) > lo).map((e) => Date.parse(e.occurredAt));
  const hi = later.length ? Math.min(...later) : Number.POSITIVE_INFINITY;
  let t = Date.parse(`${heldOn}T12:00:00.000Z`);
  if (t <= lo) t = lo + 1e3;
  if (t >= hi) t = Number.isFinite(lo) ? lo + Math.max(1, Math.floor((hi - lo) / 2)) : hi - 1e3;
  return new Date(t).toISOString();
}
function noteOf(i, closed, ambiguous) {
  const what = [i.title?.trim() || i.platform?.trim() || null, i.outcome !== "pending" ? OUTCOME_LABELS[i.outcome] : null]
    .filter(Boolean)
    .join(" · ");
  const days = [...new Set(closed.map((e) => e.dueDay))];
  const done =
    closed.length === 0
      ? ""
      : days.length === 1 && days[0]
        ? `Échéance du test du ${fmtDay(days[0])} marquée faite.`
        : `${closed.length > 1 ? `${closed.length} échéances` : "Échéance"} du test marquée${closed.length > 1 ? "s" : ""} faite${closed.length > 1 ? "s" : ""}.`;
  const left = ambiguous ? `${ambiguous} échéances de test ouvertes à des dates différentes : coche toi-même celle de ce test.` : "";
  return [what ? `${what}.` : "", done, left].filter(Boolean).join(" ");
}
function planTestDone(ctx, echeances, interview, eventId, tz = DEFAULT_TIME_ZONE) {
  if (!testIsBehind(interview, todayIn(tz, new Date(ctx.now)))) return null;
  if (ctx.events.some((e) => e.step === TEST_DONE_STEP && e.occurredAt.slice(0, 10) === interview.heldOn)) return null;
  const { matched, ambiguous } = ctx.echeances ? echeancesOfTest(echeances, interview.heldOn, true, tz) : { matched: [], ambiguous: 0 };
  const occurredAt = stepInstant(ctx.events, interview.heldOn);
  const beyond = ctx.events.some((e) => AFTER_TEST.includes(e.step) && Date.parse(e.occurredAt) > Date.parse(occurredAt));
  const plan = planStep(
    ctx,
    TEST_DONE_STEP,
    {
      occurredAt,
      note: noteOf(interview, matched, ambiguous) || null,
      currentStep: beyond ? currentStepOf(ctx.app, [...ctx.events]) : TEST_DONE_STEP,
    },
    eventId,
  );
  return { ...plan, close: matched.map((e) => e.id), ambiguous };
}
function testDoneSummary(plan) {
  const n = plan.close.length;
  return [
    "Test en ligne passé : la candidature attend la suite",
    n ? `, ${n > 1 ? `${n} échéances du test marquées faites` : "l'échéance du test est marquée faite"}` : "",
    plan.ambiguous ? ` ; ${plan.ambiguous} échéances de test restent ouvertes, coche celle de ce test dans Échéances` : "",
    ". Réversible depuis son parcours (Retirer).",
  ].join("");
}

export { planLink, planStep, planTestDone, STEP_LABELS, stepOfKind, TEST_DONE_STEP, testDoneSummary, testIsBehind, toRow as echeanceRow };
