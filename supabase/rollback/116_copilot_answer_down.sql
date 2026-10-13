-- Retour arrière de la 116 (réponses retenues du copilote). Les réponses retenues sont
-- perdues : le copilote repose alors ses questions, il ne devine rien. Le code qui les lit
-- (scraper/copilot_worker.py `_retained`, app `/api/copilot/answers`) tolère la table absente.
drop trigger if exists copilot_answer_cap on public.copilot_answer;
drop function if exists public.copilot_answer_cap();
drop table if exists public.copilot_answer;
