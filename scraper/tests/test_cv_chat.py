"""« Mon CV », Discussion d'une Ligne (job `cv_chat`, migration 198, refonte du 02/11).

Ce que ces tests tiennent, pour tous les comptes : Kairo pose les questions d'un recruteur et
range ce que la personne dit dans la Fiche de la Ligne ; la Fiche ne garde que ce que la personne
a dit, écrit ou envoyé depuis Claude (chaque fait cite sa Source, vérifiée par le code) ; une
question de Kairo n'est jamais une Source ; un chiffre, un outil ou un lien qu'aucune Source ne
donne est écarté ; ni note scolaire ni coordonnée ne part au modèle ; un tour = 1 du quota
« tours de Discussion » ; le propriétaire passe par son abonnement ; rien de la Discussion dans un
journal. Aucun appel réel. La ligne et la Discussion sont fictives.
"""

from __future__ import annotations

import json
import os
import unittest
from datetime import UTC, datetime
from unittest import mock

import cv_chat
import llm_worker
from scoring import llm, plans, routing
from scoring.backends import Completion
from tests.fakes import OWNER, FakeDb

EXT = "client@example.com"
ASKED = "2026-11-02T10:00:00+00:00"


def lines() -> list[dict]:
    return [
        {
            "id": "xp",
            "position": 0,
            "kind": "experience",
            "section": "Experience",
            "parent_id": None,
            "text": "NanoSynex — Software Engineering Intern · 2025",
            "sheet": {},
        },
        {
            "id": "b1",
            "position": 1,
            "kind": "bullet",
            "section": "Experience",
            "parent_id": "xp",
            "text": "Built the acquisition pipeline in Python",
            "sheet": {
                "notes": "Mon GPA était 5.4/6.",
                "story": {"situation": "Les capteurs envoyaient des CSV."},
            },
        },
        {
            "id": "b2",
            "position": 2,
            "kind": "bullet",
            "section": "Experience",
            "parent_id": "xp",
            "text": "Reduced processing time by 40%",
            "sheet": {},
        },
        {
            "id": "pr",
            "position": 3,
            "kind": "project",
            "section": "Projects",
            "parent_id": None,
            "text": "Carnet — order-book simulator in C++",
            "sheet": {},
        },
    ]


def thread() -> list[dict]:
    return [
        {
            "id": "m1",
            "author": "kairo",
            "body": "Qu'as-tu construit, toi, et avec quoi ?",
            "kind": None,
            "title": None,
            "created_at": "2026-11-02T09:00:00+00:00",
        },
        {
            "id": "m2",
            "author": "person",
            "body": "J'ai écrit seul le pipeline qui lit les CSV des capteurs, en FastAPI et Postgres. Joignable au 06 12 34 56 78.",
            "kind": None,
            "title": None,
            "created_at": "2026-11-02T09:01:00+00:00",
        },
        {
            "id": "m3",
            "author": "claude",
            "body": "Résumé du dépôt : 14 modules Python, tests pytest, ingestion par lots de 500 fichiers.",
            "kind": "repo",
            "title": "Dépôt nanosynex",
            "created_at": "2026-11-02T09:02:00+00:00",
        },
    ]


def sources(**kw) -> cv_chat.Sources:
    return cv_chat.Sources.of(
        lines(),
        "b1",
        kw.pop("messages", thread()),
        profile=kw.pop("profile", "skills.tools[0] : Docker"),
        **kw,
    )


def item(part, text, *refs, **extra):
    return {
        "part": part,
        "text": text,
        "sources": [{"ref": r, "quote": q} for r, q in refs],
        **extra,
    }


class PromptTests(unittest.TestCase):
    def test_kairo_reads_the_line_its_family_the_discussion_and_the_materials(self) -> None:
        prompt = cv_chat.user_prompt(sources())
        self.assertIn("LA LIGNE : Built the acquisition pipeline in Python", prompt)
        self.assertIn("NanoSynex — Software Engineering Intern", prompt)  # l'entrée parente
        self.assertIn("Reduced processing time by 40%", prompt)  # la puce sœur
        self.assertIn("P1 (la personne) : J'ai écrit seul le pipeline", prompt)
        self.assertIn(
            "M1 (ajouté depuis Claude, dépôt de code « Dépôt nanosynex ») : Résumé du dépôt", prompt
        )
        self.assertIn("Q (question de Kairo, pas une source) : Qu'as-tu construit", prompt)
        self.assertIn("N (l'ancienne fiche de la personne) : ", prompt)
        self.assertIn("Les capteurs envoyaient des CSV.", prompt)
        # Jamais une note scolaire ni une coordonnée.
        self.assertNotIn("5.4/6", prompt)
        self.assertNotIn("06 12 34 56 78", prompt)

    def test_kairo_asks_like_a_recruiter_and_never_invents(self) -> None:
        system = cv_chat.system_prompt()
        for needed in (
            "recruteur",
            "UNE question",
            "chiffre",
            "toi ou l'équipe",
            "tutoie",
            "N'invente",
        ):
            self.assertIn(needed, system)


class GroundingTests(unittest.TestCase):
    def ground(self, *items, reply="Combien de capteurs ?"):
        return cv_chat.ground({"reply": reply, "fiche": list(items)}, sources())

    def test_a_fact_the_person_said_is_kept_with_its_source(self) -> None:
        turn = self.ground(
            item(
                "did",
                "J'ai écrit seul le pipeline de lecture des CSV.",
                ("P1", "J'ai écrit seul le pipeline"),
            )
        )
        self.assertEqual(turn.fiche[0]["part"], "did")
        self.assertEqual(
            turn.fiche[0]["sources"], [{"ref": "msg:m2", "quote": "J'ai écrit seul le pipeline"}]
        )
        self.assertTrue(turn.fiche[0]["key"].startswith("did:"))

    def test_a_material_from_claude_is_a_source(self) -> None:
        turn = self.ground(
            item(
                "results",
                "Ingestion par lots de 500 fichiers.",
                ("M1", "ingestion par lots de 500 fichiers"),
            )
        )
        self.assertEqual(turn.fiche[0]["sources"][0]["ref"], "msg:m3")

    def test_a_question_of_kairo_is_never_a_source(self) -> None:
        turn = self.ground(
            item("did", "J'ai construit le pipeline.", ("Q", "Qu'as-tu construit, toi"))
        )
        self.assertEqual(turn.fiche, [])
        self.assertEqual(turn.rejected, 1)

    def test_a_quote_that_is_not_in_its_source_drops_the_fact(self) -> None:
        turn = self.ground(
            item("context", "Une équipe de dix personnes.", ("P1", "une équipe de dix personnes"))
        )
        self.assertEqual(turn.fiche, [])

    def test_a_number_no_source_gives_is_dropped(self) -> None:
        turn = self.ground(
            item("results", "Pipeline 3 fois plus rapide.", ("P1", "J'ai écrit seul le pipeline"))
        )
        self.assertEqual(turn.fiche, [])
        # Le 40 % de la ligne du CV, lui, est sourcé.
        turn = self.ground(
            item(
                "results",
                "Temps de traitement réduit de 40 %.",
                ("L3", "Reduced processing time by 40%"),
            )
        )
        self.assertEqual(turn.fiche[0]["sources"][0]["ref"], "line:b2")

    def test_a_tool_or_a_link_no_source_gives_is_dropped(self) -> None:
        turn = self.ground(
            item("stack", "FastAPI", ("P1", "en FastAPI et Postgres")),
            item("stack", "Kubernetes", ("P1", "en FastAPI et Postgres")),
            item(
                "links", "Le dépôt", ("M1", "Résumé du dépôt"), url="https://github.com/x/nanosynex"
            ),
        )
        self.assertEqual([(i["part"], i["text"]) for i in turn.fiche], [("stack", "FastAPI")])

    def test_a_probable_question_keeps_only_a_sourced_answer(self) -> None:
        turn = self.ground(
            item(
                "questions",
                "Pourquoi FastAPI ?",
                ("P1", "en FastAPI et Postgres"),
                answer="Parce que je l'ai choisi seul en 2 jours.",
            ),
            item(
                "questions", "Comment as-tu testé ?", ("M1", "tests pytest"), answer="Avec pytest."
            ),
        )
        self.assertEqual(
            [(q["text"], q["answer"]) for q in turn.fiche],
            [("Pourquoi FastAPI ?", ""), ("Comment as-tu testé ?", "Avec pytest.")],
        )

    def test_a_pitfall_is_advice_but_never_an_invented_figure(self) -> None:
        turn = self.ground(
            item(
                "pitfalls",
                "Dire « j'ai dirigé »",
                say="Dire « j'ai écrit seul »",
                why="Tu étais seul.",
            ),
            item(
                "pitfalls",
                "Dire « 10x plus rapide »",
                say="Dire « plus rapide »",
                why="Mesure absente.",
            ),
        )
        self.assertEqual([p["text"] for p in turn.fiche], ["Dire « j'ai dirigé »"])

    def test_a_masked_grade_or_contact_never_enters_the_fiche(self) -> None:
        turn = self.ground(
            item("context", "Joignable au [coordonnée retirée].", ("P1", "Joignable au"))
        )
        self.assertEqual(turn.fiche, [])

    def test_the_reply_never_invents_a_figure_nor_a_contact(self) -> None:
        self.assertEqual(
            self.ground(reply="Tu dis 40 % : mesuré comment ?").reply,
            "Tu dis 40 % : mesuré comment ?",
        )
        self.assertEqual(self.ground(reply="As-tu gagné 70 % ?").reply, cv_chat.FALLBACK_REPLY)
        self.assertEqual(self.ground(reply="").reply, "")


class FakeChat(llm.LLMClient):
    def __init__(
        self,
        *,
        billed: bool,
        answer: dict | None = None,
        fail: Exception | None = None,
        on_call=None,
    ):
        super().__init__(model="claude-haiku-5-5")
        self.billed, self.name = billed, ("sdk" if billed else "claude-cli")
        self.answer, self.fail, self.on_call = answer, fail, on_call
        self.seen: list[tuple[str, str]] = []

    def _call(self, system: str, user: str, max_out: int, schema: dict | None) -> Completion:
        self.seen.append((system, user))
        if self.on_call:
            self.on_call()
        if self.fail:
            raise self.fail
        answer = self.answer or {
            "reply": "Combien de capteurs lisait le pipeline ?",
            "fiche": [
                item(
                    "did",
                    "J'ai écrit seul le pipeline qui lit les CSV des capteurs.",
                    ("P1", "J'ai écrit seul le pipeline qui lit les CSV"),
                )
            ],
        }
        return Completion(
            text=json.dumps(answer), input_tokens=6000, output_tokens=900, cost_usd=0.0015
        )


class CvChatJobTests(unittest.TestCase):
    def setUp(self) -> None:
        self.env = mock.patch.dict(
            os.environ, {"ALLOWED_EMAIL": OWNER, "KAIRO_SPEND_CAP_USD": "50"}
        )
        self.env.start()
        os.environ.pop(plans.CV_PUBLIC_ENV, None)
        self.store = {
            "kairo_users": [{"id": "u1", "email": EXT}, {"id": "u0", "email": OWNER}],
            "subscription": [{"user_id": "u1", "plan": plans.PRO, "status": "active"}],
            "llm_quota": [],
            "llm_usage": [],
            "llm_job": [],
            "cv_line": [{**r, "user_id": "u1", "retired_at": None} for r in lines()],
            "cv_line_message": [{**m, "user_id": "u1", "line_id": "b1"} for m in thread()],
            "cv_line_chat": [
                {
                    "line_id": "b1",
                    "user_id": "u1",
                    "status": "queued",
                    "requested_at": ASKED,
                    "fiche": {},
                },
                {
                    "line_id": "zz",
                    "user_id": "u9",
                    "status": "queued",
                    "requested_at": ASKED,
                    "fiche": {},
                },
            ],
        }
        self.db = FakeDb(self.store)
        self.logs: list[str] = []

    def tearDown(self) -> None:
        self.env.stop()

    def _job(self, user: str = "u1", backend: str = routing.SDK) -> dict:
        job = {
            "id": f"job-{len(self.store['llm_job'])}",
            "user_id": user,
            "kind": "cv_chat",
            "payload": {},
            "backend": backend,
            "status": "queued",
            "attempts": 0,
            "created_at": datetime.now(UTC).isoformat(),
        }
        self.store["llm_job"].append(job)
        return job

    def _run(self, job: dict, model: FakeChat) -> str:
        email = OWNER if job["user_id"] == "u0" else EXT
        wanted = routing.SDK if model.billed else routing.CLI
        with mock.patch.object(
            routing, "resolve_for_user", return_value=routing.Route(email, wanted, model, [])
        ):
            return llm_worker.run_job(self.db, job, wanted, log=self.logs.append)

    def _chat(self, line: str = "b1") -> dict:
        return next(r for r in self.store["cv_line_chat"] if r["line_id"] == line)

    def _kairo(self) -> list[str]:
        return [
            m["body"]
            for m in self.store["cv_line_message"]
            if m["author"] == "kairo" and m.get("id") != "m1"
        ]

    def test_a_turn_ranges_the_fiche_and_asks_the_next_question(self) -> None:
        model = FakeChat(billed=True)
        self.assertEqual(self._run(self._job(), model), "done")
        chat = self._chat()
        self.assertEqual(chat["status"], "done")
        self.assertEqual(chat["fiche"]["items"][0]["sources"][0]["ref"], "msg:m2")
        self.assertEqual(chat["model"], "claude-haiku-5-5")
        self.assertEqual(self._kairo(), ["Combien de capteurs lisait le pipeline ?"])
        self.assertEqual(
            [(u["kind"], u["items"]) for u in self.store["llm_usage"]], [("cv_chat", 1)]
        )
        # La Discussion d'un autre compte n'est pas lue.
        self.assertEqual(self._chat("zz")["status"], "queued")
        # Rien de la Discussion ni du CV dans le journal ou la file.
        journal = "\n".join(self.logs) + json.dumps(self.store["llm_job"])
        for secret in ("pipeline", "NanoSynex", "capteurs", "06 12"):
            self.assertNotIn(secret, journal)

    def test_the_owner_talks_on_his_subscription_without_usage(self) -> None:
        for table in ("cv_line", "cv_line_message"):
            for r in self.store[table]:
                r["user_id"] = "u0"
        self._chat()["user_id"] = "u0"
        self.assertEqual(self._run(self._job("u0", routing.CLI), FakeChat(billed=False)), "done")
        self.assertEqual(self._chat()["status"], "done")
        self.assertEqual(self.store["llm_usage"], [])

    def test_out_of_quota_no_call_and_the_screen_says_so(self) -> None:
        first = (
            datetime.now(UTC).replace(day=1, hour=0, minute=0, second=1, microsecond=0).isoformat()
        )
        limit = plans.LIMITS[plans.PRO]["cv_chat_turns_per_month"]
        self.store["llm_usage"] += [
            {
                "user_id": "u1",
                "kind": "cv_chat",
                "items": 1,
                "cost_usd": 0.0001,
                "created_at": first,
            }
        ] * limit
        model = FakeChat(billed=True)
        self._run(self._job(), model)
        self.assertEqual(model.seen, [])
        self.assertEqual(self._chat()["status"], "quota")
        self.assertIsNotNone(self._chat()["retry_at"])

    def test_public_accounts_can_be_switched_off(self) -> None:
        with mock.patch.dict(os.environ, {plans.CV_PUBLIC_ENV: "0"}):
            self._run(self._job(), FakeChat(billed=True))
        self.assertEqual(self._chat()["status"], "closed")

    def test_a_new_message_during_the_call_wins(self) -> None:
        def newer() -> None:
            self._chat()["requested_at"] = "2026-11-02T10:05:00+00:00"

        self._run(self._job(), FakeChat(billed=True, on_call=newer))
        # La réponse lue sur l'ancienne Discussion n'est pas écrite : le tour suivant la reprend.
        self.assertEqual(self._kairo(), [])
        self.assertEqual(self._chat()["status"], "queued")
        self.assertEqual(self._chat()["fiche"], {})

    def test_a_model_failure_is_told_and_never_logs_the_discussion(self) -> None:
        self._run(
            self._job(), FakeChat(billed=True, fail=RuntimeError("pipeline NanoSynex planté"))
        )
        self.assertEqual(self._chat()["status"], "error")
        self.assertNotIn("NanoSynex", "\n".join(self.logs))


class PlanTests(unittest.TestCase):
    def test_a_turn_counts_in_its_own_quota(self) -> None:
        self.assertEqual(plans.QUOTA_BY_KIND["cv_chat"], ("cv_chat_turns_per_month", "month"))
        self.assertGreater(plans.LIMITS[plans.PRO]["cv_chat_turns_per_month"], 0)


if __name__ == "__main__":
    unittest.main()
