from __future__ import annotations

import unittest
from types import SimpleNamespace

import db
from dedupe import content_hash
from score import cap_scoring_queue, reuse_existing_scores
from scoring.version import build_score_version


class _FakeQuery:
    def __init__(self, rows: list[dict], calls: list[tuple[str, list[str]]]) -> None:
        self.rows = rows
        self.calls = calls
        self.column = ""
        self.values: list[str] = []
        self.catalogue_only = False

    def select(self, _columns: str) -> _FakeQuery:
        return self

    def in_(self, column: str, values: list[str]) -> _FakeQuery:
        self.column = column
        self.values = values
        self.calls.append((column, values))
        return self

    def is_(self, column: str, value: str) -> _FakeQuery:
        assert (column, value) == ("added_by", "null")  # le catalogue, jamais une offre privée
        self.catalogue_only = True
        return self

    def execute(self) -> SimpleNamespace:
        assert self.catalogue_only
        return SimpleNamespace(
            data=[
                r
                for r in self.rows
                if r.get(self.column) in self.values and r.get("added_by") is None
            ]
        )


class _FakeClient:
    def __init__(self, rows: list[dict]) -> None:
        self.rows = rows
        self.calls: list[tuple[str, list[str]]] = []

    def table(self, name: str) -> _FakeQuery:
        if name != "my_opportunity":  # le catalogue + la lecture du compte du client
            raise AssertionError(name)
        return _FakeQuery(self.rows, self.calls)


class IncrementalScoringTests(unittest.TestCase):
    def test_scoring_quota_defers_without_dropping_rows(self) -> None:
        rows = [{"title": f"Role {i}"} for i in range(4)]
        flags = [[f"flag-{i}"] for i in range(4)]
        now, now_flags, deferred = cap_scoring_queue(rows, flags, 2)
        self.assertEqual([r["title"] for r in now], ["Role 0", "Role 1"])
        self.assertEqual(now_flags, [["flag-0"], ["flag-1"]])
        self.assertEqual([r["title"] for r in deferred], ["Role 2", "Role 3"])
        self.assertTrue(all(r["score"] == "" for r in deferred))

    def test_score_version_changes_with_strategy_model_and_provenance(self) -> None:
        profile = {"headline": "Worldwide", "domains": ["software"]}
        baseline = build_score_version(profile, "model-a", "llm")
        self.assertEqual(baseline, build_score_version(profile, "model-a", "llm"))
        self.assertNotEqual(baseline, build_score_version(profile, "model-b", "llm"))
        self.assertNotEqual(baseline, build_score_version(profile, "model-a", "mock"))
        self.assertNotEqual(
            baseline,
            build_score_version(dict(profile, domains=["cybersecurity"]), "model-a", "llm"),
        )

    def test_reuses_by_hash_and_url_and_keeps_only_new_flags(self) -> None:
        known = {
            "title": "Machine Learning Intern",
            "company": "Acme",
            "location": "Paris",
            "url": "https://jobs.example/1",
            "kind": "internship",
        }
        renamed = {
            "title": "Quantitative Research Internship",
            "company": "Fund",
            "location": "London",
            "url": "https://jobs.example/2",
            "kind": "internship",
        }
        fresh = {
            "title": "Security Engineer",
            "company": "Secure",
            "location": "Singapore",
            "url": "https://jobs.example/3",
            "kind": "job",
        }
        by_hash = {
            content_hash(known["title"], known["company"], known["location"]): {
                "score": 91,
                "score_reason": "Excellent fit ML.",
                "kind": "internship",
            }
        }
        by_url = {
            renamed["url"]: {
                "score": 84,
                "score_reason": "Très bon rôle quant.",
                "kind": "internship",
            }
        }

        reused, to_score, flags = reuse_existing_scores(
            [(known, ["ml"]), (renamed, ["quant"]), (fresh, ["security"])],
            by_hash,
            by_url,
        )

        self.assertEqual([r["score"] for r in reused], [91, 84])
        self.assertEqual(to_score, [fresh])
        self.assertEqual(flags, [["security"]])

    def test_fetch_uses_url_fallback_and_ignores_rule_only_zero(self) -> None:
        client = _FakeClient([
            {
                "dedupe_hash": "known-hash",
                "url": "https://jobs.example/1",
                "score": 88,
                "score_reason": "Vrai score.",
                "score_version": "current",
                "kind": "job",
                "rule_action": "keep",
            },
            {
                "dedupe_hash": "old-hash",
                "url": "https://jobs.example/2",
                "score": 76,
                "score_reason": "Retrouvé par URL.",
                "score_version": "current",
                "kind": "job",
                "rule_action": "keep",
            },
            {
                "dedupe_hash": "dropped-hash",
                "url": "https://jobs.example/3",
                "score": 0,
                "score_reason": "[écarté par règles] ancien filtre",
                "score_version": "current",
                "kind": "job",
                "rule_action": "drop",
            },
            {
                # L'offre privée d'un compte (ajout manuel) portant la même URL qu'une
                # annonce scrapée : sa note n'est jamais réutilisée pour le catalogue.
                "dedupe_hash": "manual:someone:hash",
                "url": "https://jobs.example/3",
                "added_by": "someone",
                "score": 95,
                "score_reason": "Note d'une offre privée.",
                "score_version": "current",
                "kind": "job",
                "rule_action": "keep",
            },
        ])

        by_hash, by_url = db.fetch_scored_opportunities(
            client,
            [
                ("known-hash", "https://jobs.example/1"),
                ("renamed-hash", "https://jobs.example/2"),
                ("new-hash", "https://jobs.example/3"),
            ],
            {"current"},
        )

        self.assertEqual(set(by_hash), {"known-hash"})
        self.assertEqual(set(by_url), {"https://jobs.example/2"})
        self.assertEqual(client.calls[1][0], "url")
        self.assertEqual(
            set(client.calls[1][1]),
            {"https://jobs.example/2", "https://jobs.example/3"},
        )


if __name__ == "__main__":
    unittest.main()


class PerSpaceVersionTests(unittest.TestCase):
    """26/09 : le barème des postes salariés change sans rendre « stale » les stages."""

    def test_job_version_differs_but_internship_and_program_keep_the_base_version(self) -> None:
        from scoring.version import PROMPT_VERSION, PROMPT_VERSION_BY_SPACE, score_versions

        profile = {"headline": "x", "domains": ["a"]}
        versions = score_versions(profile, "model-a", "llm")
        self.assertEqual(set(versions), {"internship", "job", "program"})
        self.assertTrue(versions["job"].startswith(PROMPT_VERSION_BY_SPACE["job"] + "-llm-"))
        self.assertTrue(versions["internship"].startswith(PROMPT_VERSION + "-llm-"))
        self.assertEqual(versions["internship"], versions["program"])
        self.assertNotEqual(versions["job"], versions["internship"])
        # Sans espace : la version de base — celle qu'ont aujourd'hui les stages.
        self.assertEqual(build_score_version(profile, "model-a", "llm"), versions["internship"])

    def test_stale_filter_targets_each_space_with_its_own_version(self) -> None:
        from rescore import stale_filter

        versions = {"internship": "v2", "job": "v3", "program": "v2"}
        self.assertEqual(
            stale_filter(versions, "job"), "score_version.is.null,score_version.neq.v3"
        )
        self.assertEqual(
            stale_filter(versions),
            "score_version.is.null,and(space.eq.internship,score_version.neq.v2),"
            "and(space.eq.job,score_version.neq.v3),and(space.eq.program,score_version.neq.v2)",
        )
