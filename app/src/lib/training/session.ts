/**
 * Entraînement — une séance de l'app, pur : mes questions (déjà filtrées par la page) et les
 * questions vues en vrai du même filtre, dans l'ordre du moteur (`pickNext`, celui de
 * `prochaine_question` dans le MCP) : à revoir, puis mes questions jamais passées, puis les vues
 * en vrai (firmes visées d'abord).
 */
import type { BankFilter, Question } from "../questions/model";
import { foldText } from "../search";
import { companyMatchKey, itemsOfBank, type ReviewRow } from "./items";
import { pickNext, type PickReason } from "./plan";
import type { RealQuestion } from "./real-questions";

/** Les questions vues en vrai que montre un filtre de la banque (aucune sur un filtre propre à mes entretiens). */
export function catalogueFor(catalogue: readonly RealQuestion[], f: BankFilter): RealQuestion[] {
  if (f.interview || f.kind || f.status) return [];
  const company = f.company ? companyMatchKey(f.company) : null;
  const words = foldText(f.q).split(/\s+/).filter(Boolean);
  return catalogue.filter(
    (q) =>
      (!f.space || q.space === f.space) &&
      (!f.tag || q.skills.includes(f.tag)) &&
      (!company || q.seenAt.some((s) => [s.company, ...(s.aliases ?? [])].some((n) => companyMatchKey(n) === company))) &&
      (words.length === 0 || words.every((w) => foldText([q.title, q.summary, ...q.seenAt.map((s) => s.company)].join("\n")).includes(w))),
  );
}

export type SessionCard =
  | { kind: "mine"; key: string; question: Question; reason: PickReason }
  | { kind: "real"; key: string; real: RealQuestion; reason: PickReason };

export function sessionCards(input: {
  questions: readonly Question[];
  catalogue: readonly RealQuestion[];
  passages: readonly ReviewRow[];
  today: string;
  /** Clés d'entreprise normalisées des firmes visées. */
  targets: readonly string[];
  size: number;
}): SessionCard[] {
  const items = itemsOfBank(input.questions, input.passages, input.catalogue);
  const mine = new Map(input.questions.map((q) => [q.id, q]));
  const real = new Map(input.catalogue.map((q) => [q.key, q]));
  const out: SessionCard[] = [];
  const served: string[] = [];
  while (out.length < input.size) {
    const pick = pickNext(items, input.today, { targets: input.targets, exclude: served });
    if (!pick) break;
    served.push(pick.item.key);
    const q = mine.get(pick.item.key);
    const r = real.get(pick.item.key);
    if (q) out.push({ kind: "mine", key: q.id, question: q, reason: pick.reason });
    else if (r) out.push({ kind: "real", key: r.key, real: r, reason: pick.reason });
  }
  return out;
}
