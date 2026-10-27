/**
 * Écrire à un labo — lectures sous la session du compte (RLS `user_id = auth.uid()`, verrou du
 * paywall, migration 193). Jamais bloquant : la base sans la 193 le dit (`missing`), une autre
 * erreur aussi (`failed`).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { LabContact, LabDraft, LabDraftError, LabDraftStatus, LabLanguage, LabPaper, LabPapersError } from "./contact";

export type LabRead = { contacts: LabContact[] } | { error: "missing" | "failed" };

const COLUMNS =
  "id,first_name,last_name,lab_name,institution,page_url,email,author_ref,period,language,opportunity_id," +
  "reseau_person_id,papers_requested_at,papers_error,created_at," +
  "lab_paper(work_id,title,year,url,venue,position)," +
  "lab_draft(id,papers,status,subject,body,linkedin,cited,error,created_at,ready_at)";

interface PaperRow {
  work_id: string;
  title: string;
  year: number | null;
  url: string;
  venue: string | null;
  position: number;
}

interface DraftRow {
  id: string;
  papers: string[] | null;
  status: string;
  subject: string | null;
  body: string | null;
  linkedin: string | null;
  cited: string[] | null;
  error: string | null;
  created_at: string;
  ready_at: string | null;
}

interface ContactRow {
  id: string;
  first_name: string;
  last_name: string;
  lab_name: string | null;
  institution: string;
  page_url: string;
  email: string | null;
  author_ref: string | null;
  period: string | null;
  language: string;
  opportunity_id: string | null;
  reseau_person_id: string | null;
  papers_requested_at: string | null;
  papers_error: string | null;
  created_at: string;
  lab_paper: PaperRow[] | null;
  lab_draft: DraftRow[] | null;
}

const DRAFT_STATUS = new Set<LabDraftStatus>(["queued", "ready", "failed"]);
const DRAFT_ERROR = new Set<LabDraftError>(["error", "rejected", "closed", "quota", "cap"]);
const PAPERS_ERROR = new Set<LabPapersError>(["error", "no_author", "not_found", "ambiguous", "closed"]);

function paper(r: PaperRow): LabPaper {
  return { workId: r.work_id, title: r.title, year: r.year, url: r.url, venue: r.venue };
}

function draft(r: DraftRow): LabDraft {
  return {
    id: r.id,
    papers: r.papers ?? [],
    status: DRAFT_STATUS.has(r.status as LabDraftStatus) ? (r.status as LabDraftStatus) : "failed",
    subject: r.subject,
    body: r.body,
    linkedin: r.linkedin,
    cited: r.cited ?? [],
    error: DRAFT_ERROR.has(r.error as LabDraftError) ? (r.error as LabDraftError) : null,
    createdAt: r.created_at,
    readyAt: r.ready_at,
  };
}

export function labContactFromRow(r: ContactRow): LabContact {
  return {
    id: r.id,
    firstName: r.first_name,
    lastName: r.last_name,
    labName: r.lab_name,
    institution: r.institution,
    pageUrl: r.page_url,
    email: r.email,
    authorRef: r.author_ref,
    period: r.period,
    language: (r.language === "en" ? "en" : "fr") as LabLanguage,
    opportunityId: r.opportunity_id,
    reseauPersonId: r.reseau_person_id,
    papersRequestedAt: r.papers_requested_at,
    papersError: PAPERS_ERROR.has(r.papers_error as LabPapersError) ? (r.papers_error as LabPapersError) : null,
    papers: [...(r.lab_paper ?? [])].sort((a, b) => a.position - b.position).map(paper),
    drafts: [...(r.lab_draft ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at)).map(draft),
    createdAt: r.created_at,
  };
}

/** Table absente (migration 193 pas encore appliquée) : PostgREST le dit par l'un de ces codes. */
function isMissing(error: { code?: string; message?: string }): boolean {
  return error.code === "42P01" || error.code === "PGRST205" || /could not find the table|does not exist/i.test(error.message ?? "");
}

export async function readLabContacts(sb: SupabaseClient): Promise<LabRead> {
  const { data, error } = await sb.from("lab_contact").select(COLUMNS).order("created_at", { ascending: false }).limit(50);
  if (error) return { error: isMissing(error) ? "missing" : "failed" };
  return { contacts: ((data ?? []) as unknown as ContactRow[]).map(labContactFromRow) };
}

export async function readLabContact(sb: SupabaseClient, id: string): Promise<LabContact | null> {
  const { data, error } = await sb.from("lab_contact").select(COLUMNS).eq("id", id).maybeSingle();
  if (error || !data) return null;
  return labContactFromRow(data as unknown as ContactRow);
}
