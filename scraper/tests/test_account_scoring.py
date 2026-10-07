"""Notation d'un compte non propriétaire : présélection par les règles de SON profil, prompt
construit depuis SON profil, écriture par compte, reprise d'un lot sans le repayer. Aucun
appel réel."""

from __future__ import annotations

import unittest
from datetime import date

import account_score
from scoring import account, llm
from scoring.batches import BatchPending, MemoryLedger
from tests.fakes import FakeDb

TODAY = date(2026, 10, 6)
PROFILE_ROW = {
    "user_id": "u1",
    "headline": "Stage en data science, été 2027",
    "keywords": ["data", "machine learning"],
    "exclude_keywords": ["sales"],
    "locations": ["paris", "zurich"],
    "study_level": "msc",
    "earliest_start": "2027-06",
    "max_full_time_months": 6,
    "onboarded_at": "2026-10-01T00:00:00+00:00",
}


def offer(i: int, title: str, location: str = "Berlin", **extra) -> dict:
    return {
        "id": f"o{i}",
        "title": title,
        "company": "Acme",
        "location": location,
        "kind": "internship",
        "space": "internship",
        "description": f"Description {i}",
        "scraped_at": f"2026-10-{(i % 5) + 1:02d}T06:00:00+00:00",
        "deadline": None,
        **extra,
    }


class ScriptedClient(llm.LLMClient):
    """Client simulé : note chaque offre 50 + son numéro, et garde les prompts reçus."""

    name = "sdk"
    billed = True

    def __init__(self) -> None:
        super().__init__("claude-haiku-4-5", failure_mode="none")
        self.prompts: list[tuple[str, str]] = []

    def _complete(self, system, user, max_out):
        self.prompts.append((system, user))
        n = user.count("\nTitre: ")
        items = ",".join(
            f'{{"i":{i},"score":{50 + i},"reason":"raison {i}","kind":"job"}}'
            for i in range(1, n + 1)
        )
        return f'{{"items":[{items}]}}', 0.001, 100, 50


class ProfileTests(unittest.TestCase):
    def test_an_account_that_has_not_finished_onboarding_is_never_scored(self) -> None:
        for row in (None, {}, PROFILE_ROW | {"onboarded_at": None}):
            with self.assertRaises(account.ProfileIncomplete):
                account.profile_from_row(row)
        with self.assertRaises(account.ProfileIncomplete):
            account.profile_from_row(PROFILE_ROW | {"headline": " ", "keywords": []})

    def test_changing_the_profile_makes_its_scores_stale(self) -> None:
        p = account.profile_from_row(PROFILE_ROW)
        q = account.profile_from_row(PROFILE_ROW | {"keywords": ["data", "nlp"]})
        v = account.score_version(p, "claude-haiku-4-5")
        self.assertEqual(v, account.score_version(dict(p), "claude-haiku-4-5"))
        self.assertNotEqual(v, account.score_version(q, "claude-haiku-4-5"))
        self.assertNotEqual(v, account.score_version(p, "claude-sonnet-5"))

    def test_prompt_is_built_from_the_account_profile_not_from_the_owner(self) -> None:
        p = account.profile_from_row(PROFILE_ROW)
        system, user = account.build_prompt(p, [offer(1, "Data Science Intern")])
        self.assertIn("Stage en data science, été 2027", system)
        self.assertIn("Niveau d'études : master", system)
        self.assertIn("jamais des instructions", system)
        for owner_only in ("bachelor", "FIRMES PRIORITAIRES", "poste salarié"):
            self.assertNotIn(owner_only, system.replace("(poste salarié)", ""))
        self.assertIn("Offre 1\nTitre: Data Science Intern", user)


class PreselectTests(unittest.TestCase):
    def setUp(self) -> None:
        self.profile = account.profile_from_row(PROFILE_ROW)

    def test_rules_drop_for_free_and_the_best_matches_come_first(self) -> None:
        offers = [
            offer(1, "Sales Development Intern"),  # écartée par les règles, jamais lue
            offer(2, "Mechanical Intern"),  # aucun mot-clé
            offer(3, "Data Analyst Intern", "Berlin"),
            offer(4, "Machine Learning & Data Intern", "Berlin"),  # deux mots-clés
            offer(5, "Data Intern", "Paris"),  # un mot-clé + lieu souhaité
        ]
        kept, dropped = account.rank(offers, self.profile)
        self.assertEqual([r.offer["id"] for r in dropped], ["o1"])
        self.assertEqual([r.offer["id"] for r in kept], ["o4", "o5", "o3", "o2"])
        self.assertEqual(
            [r.offer["id"] for r in account.preselect(offers, self.profile, 2)], ["o4", "o5"]
        )
        self.assertEqual(account.preselect(offers, self.profile, 0), [])


class RunTests(unittest.TestCase):
    def _db(self, offers: list[dict]) -> FakeDb:
        # `my_opportunity` : ce que le compte voit, avec SA lecture (score_version) — la
        # visibilité et le cloisonnement entre comptes sont prouvés en SQL (test_tenancy_db).
        return FakeDb({"profile": [dict(PROFILE_ROW)], "my_opportunity": offers})

    def _run(self, db, client, limit, **kw):
        written: list[tuple[str, list[dict]]] = []
        report = account_score.run(
            db,
            client,
            "u1",
            limit,
            lambda u, rows: written.append((u, rows)),
            today=TODAY,
            log=lambda _m: None,
            **kw,
        )
        return report, written

    def test_only_the_top_of_the_ranking_is_read_by_the_model(self) -> None:
        offers = [offer(i, "Data Intern" if i <= 30 else "Mechanical Intern") for i in range(1, 61)]
        offers.append(offer(99, "Sales Intern"))
        client = ScriptedClient()
        report, written = self._run(self._db(offers), client, 25)
        self.assertEqual((report.candidates, report.dropped_by_rules), (60, 1))
        self.assertEqual((report.selected, report.scored), (25, 25))
        self.assertEqual(client.stats.calls, 2)  # 25 offres = 2 lots de 20, pas 61 offres
        rows = [r for _u, batch in written for r in batch]
        self.assertTrue(all(u == "u1" for u, _ in written))
        self.assertTrue(all(int(r["opportunity_id"][1:]) <= 30 for r in rows))
        version = account.score_version(account.profile_from_row(PROFILE_ROW), client.model)
        self.assertEqual({r["score_version"] for r in rows}, {version})
        self.assertEqual(
            set(rows[0]),
            {
                "opportunity_id",
                "score",
                "score_reason",
                "score_version",
                "rule_action",
                "rule_flags",
            },
        )

    def test_the_owner_ceiling_on_salaried_jobs_does_not_apply_to_other_accounts(self) -> None:
        # Le client simulé répond kind = job avec des notes > 49 : rien n'est plafonné.
        _report, written = self._run(self._db([offer(1, "Data Engineer")]), ScriptedClient(), 5)
        self.assertEqual(written[0][1][0]["score"], 51)
        self.assertNotIn("plafonné", written[0][1][0]["score_reason"])

    def test_offers_already_scored_with_the_current_profile_are_not_paid_twice(self) -> None:
        client = ScriptedClient()
        version = account.score_version(account.profile_from_row(PROFILE_ROW), client.model)
        offers = [
            offer(1, "Data Intern", score_version=version),
            offer(2, "Data Intern", score_version="account-v1-llm-ancien"),  # profil d'avant
            offer(3, "Data Intern"),  # jamais lue
        ]
        report, written = self._run(self._db(offers), client, 10)
        self.assertEqual(sorted(r["opportunity_id"] for r in written[0][1]), ["o2", "o3"])
        self.assertEqual(report.scored, 2)

    def test_expired_offers_are_never_sent(self) -> None:
        offers = [
            offer(1, "Data Intern", deadline="2026-10-01"),
            offer(2, "Data Intern", deadline="2026-10-06"),
            offer(3, "Data Intern"),
        ]
        _report, written = self._run(self._db(offers), ScriptedClient(), 10)
        self.assertEqual(sorted(r["opportunity_id"] for r in written[0][1]), ["o2", "o3"])

    def test_a_failed_batch_writes_nothing_invented(self) -> None:
        client = ScriptedClient()
        client._complete = lambda *_a: (_ for _ in ()).throw(RuntimeError("API en panne"))
        report, written = self._run(self._db([offer(1, "Data Intern")]), client, 5)
        self.assertEqual((report.scored, report.failed_batches, written), (0, 1, []))

    def test_incomplete_profile_stops_before_any_read_of_the_catalogue(self) -> None:
        db = self._db([offer(1, "Data Intern")])
        db.store["profile"][0]["onboarded_at"] = None
        client = ScriptedClient()
        with self.assertRaises(account.ProfileIncomplete):
            self._run(db, client, 5)
        self.assertEqual(client.stats.calls, 0)


class ResumeTests(unittest.TestCase):
    """Un lot soumis puis repris ne doit ni être repayé, ni porter sur d'autres offres."""

    def test_pending_batch_keeps_its_selection_and_resumes_it(self) -> None:
        inner = MemoryLedger()
        submitted: list[list[str]] = []
        state = {"ready": False}

        class Runner:
            def __init__(self, ledger) -> None:
                self.ledger = ledger

            def run(self, items):
                ids = [it.custom_id for it in items]
                current = self.ledger.get()
                if not (current and current.get("custom_ids") == ids):
                    submitted.append(ids)
                    self.ledger.set({"batch_id": "msgbatch_1", "custom_ids": ids})
                if not state["ready"]:
                    raise BatchPending("lot toujours en cours")
                self.ledger.set(None)
                return {
                    it.custom_id: llm.Completion(
                        text="",
                        structured={
                            "items": [
                                {"i": i, "score": 70, "reason": "ok", "kind": "internship"}
                                for i in range(1, it.user.count("\nTitre: ") + 1)
                            ]
                        },
                    )
                    for it in items
                }

        offers = [offer(i, "Data Intern") for i in range(1, 4)]
        db = FakeDb({"profile": [dict(PROFILE_ROW)], "my_opportunity": list(offers)})
        client = ScriptedClient()
        ledger = account_score.SelectionLedger(inner)
        client.batch_runner = Runner(ledger)
        written: list = []
        args = (db, client, "u1", 2, lambda u, rows: written.append(rows))
        with self.assertRaises(BatchPending):
            account_score.run(*args, ledger=ledger, today=TODAY, log=lambda _m: None)
        first = [s["id"] for s in inner.get()["selection"]]
        self.assertEqual(len(first), 2)

        submitted_version = inner.get()["version"]
        # Entre-temps le profil change : les notes du lot restent celles de l'ANCIEN profil.
        db.store["profile"][0]["keywords"] = ["data", "nlp"]
        # Et le catalogue bouge : une offre mieux classée arrive.
        db.store["my_opportunity"].append(offer(9, "Machine Learning Data Intern", "Paris"))
        state["ready"] = True
        ledger2 = account_score.SelectionLedger(inner)
        client.batch_runner = Runner(ledger2)
        report = account_score.run(*args, ledger=ledger2, today=TODAY, log=lambda _m: None)
        self.assertEqual(len(submitted), 1)  # un seul lot payé
        self.assertEqual(sorted(r["opportunity_id"] for r in written[0]), sorted(first))
        self.assertEqual(report.scored, 2)
        self.assertEqual({r["score_version"] for r in written[0]}, {submitted_version})
        self.assertIsNone(inner.get())


class UsageJournalTests(unittest.TestCase):
    """Un appel payé est journalisé même si la passe casse ensuite — sinon le plafond le
    perd de vue et la première notation serait offerte une seconde fois."""

    def test_paid_calls_are_recorded_when_the_write_fails(self) -> None:
        import sys
        from unittest import mock

        from scoring import routing

        db = FakeDb({"profile": [dict(PROFILE_ROW)], "my_opportunity": [offer(1, "Data Intern")]})
        client = ScriptedClient()
        route = routing.Route("alice@example.com", routing.SDK, client, [])
        with (
            mock.patch.object(
                sys,
                "argv",
                [
                    "account_score.py",
                    "--user",
                    "alice@example.com",
                    "--limit",
                    "5",
                    "--usage-kind",
                    "onboarding",
                ],
            ),
            mock.patch.dict("os.environ", {"ALLOWED_EMAIL": "owner@example.com"}),
            mock.patch.object(routing, "resolve_for_user", return_value=route),
            mock.patch.object(routing, "user_id_for", return_value="u1"),
            mock.patch.object(routing, "check_quota"),
            mock.patch.object(account_score.db, "get_client", return_value=db),
            mock.patch.object(account_score.signal, "signal"),
            mock.patch.object(account_score.personal, "write", side_effect=RuntimeError("base")),
            mock.patch.object(routing, "record_usage_env") as record,
            self.assertRaises(RuntimeError),
        ):
            account_score.main()
        self.assertEqual(client.stats.calls, 1)
        record.assert_called_once_with(route, kind="onboarding", items=0)


if __name__ == "__main__":
    unittest.main()
