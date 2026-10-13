/** Copilote — `GET` / `DELETE /api/copilot/answers` : les réponses que la personne a demandé de retenir (Réglages). */
import { forgetAnswer, listAnswers } from "@/lib/copilot-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request): Promise<Response> {
  return listAnswers(request);
}

export function DELETE(request: Request): Promise<Response> {
  return forgetAnswer(request);
}
