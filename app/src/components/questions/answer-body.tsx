/** Une réponse gardée : du code (bloc à chasse fixe) ou une réponse orale (`text`, en prose). */
import { PROSE_LANGUAGE } from "@/lib/interviews/model";

export function AnswerBody({ answer }: { answer: { label: string | null; language: string; code: string } }) {
  if (answer.language === PROSE_LANGUAGE) return <p className="iv-prose">{answer.code.trim()}</p>;
  return (
    <pre className="iv-code" tabIndex={0} aria-label={`Code : ${answer.label ?? "réponse"}`}>
      {answer.code}
    </pre>
  );
}
