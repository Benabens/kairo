"""Le classement de bout en bout, sans base : d'une note d'intérêt à ce qui s'écrit.

- `scoring/ranking.py`  les deux notes partent ensemble ;
- `personal.write`      une note écrite seule est gardée comme note d'intérêt ;
- `ingest`, `score`     l'ingestion corrige, la mémoire de scoring rend la note d'intérêt ;
- `scoring/account.py`  l'IA ne lit pas une offre infaisable ;
- `rerank.py`           les plans : faits, doublons, lectures — et leur idempotence.
"""

from __future__ import annotations

import unittest

import ingest
import personal
import rerank
import score
from scoring import account, ranking, signals

PROFILE = {
    "work_countries": ["EU", "CH"],
    "visa_countries": ["US", "CA", "GB"],
    "languages": ["fr", "en"],
    "study_level": "bsc",
}
RANKER = ranking.Ranker.from_profile(PROFILE)
NEUTRAL = ranking.Ranker.from_profile(None)


class RankerTests(unittest.TestCase):
    def test_both_scores_leave_together(self) -> None:
        got = RANKER.reading(96, "Stage SWE chez Meta.", {"title": "x", "location": "New York, NY"})
        self.assertEqual((got["base_score"], got["base_reason"]), (96, "Stage SWE chez Meta."))
        self.assertEqual(got["score"], 53)
        self.assertIn("États-Unis", got["score_reason"])
        self.assertEqual(got["rank_version"], RANKER.version)
        self.assertEqual(got["rank_flags"], ["geo:visa"])

    def test_catalogue_facts_are_used_when_current(self) -> None:
        stored = {"v": signals.VERSION, "countries": ["TW"]}
        # Le libellé dit Berlin, les faits du catalogue disent Taïwan : ils font foi.
        got = RANKER.reading(92, "r", {"location": "Berlin, Germany", "signals": stored})
        self.assertEqual(got["rank_flags"], ["geo:hors-zone"])

    def test_outdated_facts_are_read_again(self) -> None:
        old = {"v": signals.VERSION - 1, "countries": ["TW"]}
        got = RANKER.reading(92, "r", {"title": "x", "location": "Berlin, Germany", "signals": old})
        self.assertEqual((got["score"], got["rank_flags"]), (92, []))

    def test_a_neutral_profile_changes_nothing(self) -> None:
        got = NEUTRAL.reading(92, "r", {"title": "x", "location": "Seoul, South Korea"})
        self.assertEqual((got["score"], got["score_reason"], got["rank_flags"]), (92, "r", []))

    def test_a_hidden_copy_is_scored_zero_and_says_why(self) -> None:
        kept = {"title": "2027 Software Dev Engineer Intern - Germany", "source": "indeed"}
        got = RANKER.duplicate(kept)
        self.assertEqual(got["score"], 0)
        self.assertTrue(got["score_reason"].startswith("[doublon]"))
        self.assertIn("2027 Software Dev Engineer Intern - Germany", got["score_reason"])
        self.assertIn("Indeed", got["score_reason"])
        self.assertEqual(got["rank_flags"], ["doublon"])
        self.assertNotIn("base_score", got)  # la note d'intérêt de la copie n'est pas touchée

    def test_source_labels(self) -> None:
        self.assertEqual(ranking.source_label("linkedin"), "LinkedIn")
        self.assertEqual(ranking.source_label("jobspy:indeed"), "Indeed")
        self.assertEqual(ranking.source_label("ats:greenhouse:stripe"), "page carrières")
        self.assertEqual(ranking.source_label("custom:devpost"), "devpost")


class _Recorder:
    """Client minimal : garde ce que `personal.write` envoie."""

    kairo_user_id = "u1"

    def __init__(self) -> None:
        self.rows: list[dict] = []

    def table(self, _name):
        return self

    def upsert(self, payload, on_conflict=""):
        self.rows += payload
        return self

    def execute(self):
        return self


class WriteKeepsTheInterestScoreTests(unittest.TestCase):
    def test_a_score_written_alone_becomes_the_interest_score(self) -> None:
        client = _Recorder()
        personal.write(client, [{"opportunity_id": "o1", "score": 70, "score_reason": "ok"}])
        self.assertEqual(
            client.rows,
            [
                {
                    "user_id": "u1",
                    "opportunity_id": "o1",
                    "score": 70,
                    "score_reason": "ok",
                    "base_score": 70,
                    "base_reason": "ok",
                    "rank_version": None,
                }
            ],
        )

    def test_a_ranked_reading_is_written_as_given(self) -> None:
        client = _Recorder()
        reading = RANKER.reading(96, "r", {"title": "x", "location": "New York, NY"})
        personal.write(client, [{"opportunity_id": "o1", **reading}])
        self.assertEqual(client.rows[0]["score"], 53)
        self.assertEqual(client.rows[0]["base_score"], 96)
        self.assertEqual(client.rows[0]["rank_version"], RANKER.version)

    def test_other_fields_are_left_alone(self) -> None:
        client = _Recorder()
        personal.write(client, [{"opportunity_id": "o1", "alerted_at": "2026-10-12"}])
        self.assertEqual(
            client.rows, [{"user_id": "u1", "opportunity_id": "o1", "alerted_at": "2026-10-12"}]
        )


class IngestionTests(unittest.TestCase):
    def _payload(self, **over) -> dict:
        return {
            "title": "Software Engineer Intern",
            "location": "Taipei, Taipei City, Taiwan",
            "description": None,
            "score": 92,
            "score_reason": "Stage SWE.",
            **over,
        }

    def test_each_csv_score_is_an_interest_score(self) -> None:
        payloads = [self._payload()]
        ingest.rank_readings(payloads, RANKER)
        self.assertEqual((payloads[0]["base_score"], payloads[0]["score"]), (92, 18))
        self.assertEqual(payloads[0]["rank_version"], RANKER.version)

    def test_an_unscored_offer_stays_unscored(self) -> None:
        payloads = [self._payload(score=None, score_reason=None)]
        ingest.rank_readings(payloads, RANKER)
        self.assertIsNone(payloads[0]["score"])
        self.assertNotIn("rank_version", payloads[0])

    def test_an_offer_dropped_by_the_rules_stays_at_zero(self) -> None:
        payloads = [self._payload(score=0, score_reason="[écarté par règles] hors-sujet")]
        ingest.rank_readings(payloads, RANKER)
        self.assertEqual(
            (payloads[0]["score"], payloads[0]["score_reason"]),
            (0, "[écarté par règles] hors-sujet"),
        )

    def test_scoring_memory_gives_back_the_interest_score(self) -> None:
        # En base : note d'intérêt 92, corrigée à 18. Le scan du jour reprend 92, pas 18.
        row = {
            "title": "Software Engineer Intern",
            "company": "NVIDIA",
            "location": "Taipei",
            "url": "https://x/1",
            "kind": "internship",
        }
        known = {
            "score": 18,
            "score_reason": "Taïwan : hors de tes pays — Stage SWE.",
            "base_score": 92,
            "base_reason": "Stage SWE.",
            "score_version": "v1",
            "kind": "internship",
        }
        reused, to_score, _flags = score.reuse_existing_scores(
            [(row, [])], {score._identity(row)[0]: known}, {}
        )
        self.assertEqual(to_score, [])
        self.assertEqual((reused[0]["score"], reused[0]["reason"]), (92, "Stage SWE."))

    def test_scoring_memory_before_the_backfill(self) -> None:
        row = {"title": "T", "company": "C", "location": "L", "url": None, "kind": "internship"}
        known = {
            "score": 77,
            "score_reason": "ancienne note",
            "base_score": None,
            "base_reason": None,
            "score_version": "v1",
            "kind": "internship",
        }
        reused, _to_score, _flags = score.reuse_existing_scores(
            [(row, [])], {score._identity(row)[0]: known}, {}
        )
        self.assertEqual((reused[0]["score"], reused[0]["reason"]), (77, "ancienne note"))


class PreselectionTests(unittest.TestCase):
    PROFILE_ROW = {
        "headline": "Stage en data",
        "keywords": ["data"],
        "exclude_keywords": [],
        "locations": [],
        "onboarded_at": "2026-10-01T00:00:00+00:00",
    }

    def _offer(self, id_: str, location: str, title: str = "Data Intern") -> dict:
        return {
            "id": id_,
            "title": title,
            "company": "Acme",
            "location": location,
            "kind": "internship",
            "scraped_at": "2026-10-01T06:00:00+00:00",
        }

    def test_the_model_does_not_read_an_infeasible_offer(self) -> None:
        profile = account.profile_from_row(self.PROFILE_ROW)
        offers = [
            self._offer("seoul", "Seoul, South Korea"),
            self._offer("ny", "New York, NY"),
            self._offer("berlin", "Berlin, Germany"),
            self._offer("phd", "Paris, France", "Data Intern (PhD)"),
        ]
        kept, unread = account.rank(offers, profile, RANKER.seeker)
        self.assertEqual([r.offer["id"] for r in kept], ["berlin", "ny"])  # sans visa d'abord
        self.assertEqual({r.offer["id"] for r in unread}, {"seoul", "phd"})
        self.assertTrue(all(r.infeasible for r in unread))

    def test_without_a_declared_profile_everything_is_readable(self) -> None:
        profile = account.profile_from_row(self.PROFILE_ROW)
        offers = [self._offer("seoul", "Seoul, South Korea"), self._offer("berlin", "Berlin")]
        kept, unread = account.rank(offers, profile, NEUTRAL.seeker)
        self.assertEqual((len(kept), unread), (2, []))
        self.assertEqual(len(account.rank(offers, profile)[0]), 2)


AMAZON = "2027 Software Dev Engineer Intern - Germany"


def catalogue_row(id_: str, company: str, location: str, source: str, **over) -> dict:
    return {
        "id": id_,
        "title": AMAZON,
        "company": company,
        "location": location,
        "source": source,
        "space": "internship",
        "scraped_at": "2026-10-01T06:00:00+00:00",
        "duplicate_of": None,
        "description": None,
        "requirements": None,
        **over,
    }


def with_keys(rows: list[dict]) -> list[dict]:
    facts = {f["id"]: f for f in rerank.plan_facts(rows)}
    return [
        {**r, "cluster_key": facts[r["id"]]["cluster_key"], "signals": facts[r["id"]]["signals"]}
        for r in rows
    ]


class CataloguePlanTests(unittest.TestCase):
    def setUp(self) -> None:
        self.rows = with_keys(
            [
                catalogue_row("li1", "Amazon", "Berlin, Berlin, Germany", "linkedin"),
                catalogue_row(
                    "li2", "Amazon Web Services (AWS)", "Berlin, Berlin, Germany", "linkedin"
                ),
                catalogue_row("in1", "Amazon.com", "Berlin, BE, DE", "indeed"),
                catalogue_row(
                    "in2",
                    "Amazon Web Services",
                    "Berlin, BE, DE",
                    "indeed",
                    scraped_at="2026-10-03T06:00:00+00:00",
                ),
                catalogue_row("ams", "Amazon", "Amsterdam, North Holland, Netherlands", "linkedin"),
            ]
        )

    def test_facts_carry_signals_and_the_cluster_key(self) -> None:
        self.assertEqual(self.rows[0]["signals"]["countries"], ["DE"])
        self.assertEqual(len({r["cluster_key"] for r in self.rows[:4]}), 1)
        self.assertNotEqual(self.rows[0]["cluster_key"], self.rows[4]["cluster_key"])

    def test_amazon_berlin_four_rows_one_visible(self) -> None:
        changes = rerank.plan_duplicates(self.rows, described={"in1", "in2"}, tracked=set())
        # Gardée : la plus ancienne des lignes qui ont leur texte.
        self.assertEqual(
            {c["id"]: c["duplicate_of"] for c in changes},
            {"li1": "in1", "li2": "in1", "in2": "in1"},
        )

    def test_running_again_changes_nothing(self) -> None:
        changes = rerank.plan_duplicates(self.rows, {"in1", "in2"}, set())
        verdict = {c["id"]: c["duplicate_of"] for c in changes}
        settled = [{**r, "duplicate_of": verdict.get(r["id"])} for r in self.rows]
        self.assertEqual(rerank.plan_duplicates(settled, {"in1", "in2"}, set()), [])

    def test_a_copy_that_is_no_longer_one_becomes_visible_again(self) -> None:
        rows = [{**self.rows[4], "duplicate_of": "li1"}]  # seule de sa clé
        self.assertEqual(
            rerank.plan_duplicates(rows, set(), set()), [{"id": "ams", "duplicate_of": None}]
        )
        no_key = [{**self.rows[0], "cluster_key": "", "duplicate_of": "in1"}]
        self.assertEqual(
            rerank.plan_duplicates(no_key, set(), set()), [{"id": "li1", "duplicate_of": None}]
        )

    def test_a_tracked_row_stays_visible(self) -> None:
        changes = rerank.plan_duplicates(self.rows, {"in1", "in2"}, tracked={"li2"})
        self.assertNotIn("li2", {c["id"] for c in changes})


def reading_row(id_: str, location: str, **over) -> dict:
    row = {
        "id": id_,
        "title": f"Software Engineer Intern {id_}",
        "company": "Acme",
        "location": location,
        "space": "internship",
        "source": "linkedin",
        "scraped_at": "2026-10-01T06:00:00+00:00",
        "deadline": None,
        "duplicate_of": None,
        "score": None,
        "score_reason": None,
        "base_score": None,
        "base_reason": None,
        "rank_version": None,
        "rank_flags": [],
        "score_version": None,
    }
    row.update(over)
    row.setdefault("signals", signals.read(row))
    return row


def applied(rows: list[dict], writes: list[dict]) -> list[dict]:
    by_id = {
        w["opportunity_id"]: {k: v for k, v in w.items() if k != "opportunity_id"} for w in writes
    }
    return [{**r, **by_id.get(r["id"], {})} for r in rows]


class ReadingPlanTests(unittest.TestCase):
    def test_a_reading_from_before_keeps_its_score_as_the_interest_score(self) -> None:
        rows = [reading_row("ny", "New York, NY", score=96, score_reason="Stage chez Meta.")]
        (write,) = rerank.plan_readings(rows, RANKER)
        self.assertEqual((write["base_score"], write["base_reason"]), (96, "Stage chez Meta."))
        self.assertEqual(write["score"], 53)
        self.assertEqual(write["rank_version"], RANKER.version)

    def test_running_again_writes_nothing(self) -> None:
        rows = [
            reading_row("ny", "New York, NY", score=96, score_reason="a"),
            reading_row("berlin", "Berlin, Germany", score=90, score_reason="b"),
            reading_row("seoul", "Seoul, South Korea", score=92, score_reason="c"),
            reading_row("drop", "Paris, France", score=0, score_reason="[écarté par règles] x"),
            reading_row("new", "Paris, France"),
        ]
        first = rerank.plan_readings(rows, RANKER)
        self.assertEqual({w["opportunity_id"] for w in first}, {"ny", "berlin", "seoul", "drop"})
        self.assertEqual(rerank.plan_readings(applied(rows, first), RANKER), [])

    def test_a_posting_not_read_yet_waits(self) -> None:
        # Faits absents du catalogue (annonce modifiée, pas encore relue) : rien n'est écrit.
        rows = [reading_row("ny", "New York, NY", score=96, score_reason="a", signals=None)]
        self.assertEqual(rerank.plan_readings(rows, RANKER), [])
        outdated = [
            reading_row(
                "ny",
                "New York, NY",
                score=96,
                score_reason="a",
                signals={"v": signals.VERSION - 1, "countries": ["US"]},
            )
        ]
        self.assertEqual(rerank.plan_readings(outdated, RANKER), [])

    def test_an_offer_never_scored_gets_no_reading(self) -> None:
        self.assertEqual(
            rerank.plan_readings([reading_row("new", "Seoul, South Korea")], RANKER), []
        )

    def test_a_changed_profile_recomputes_from_the_interest_score(self) -> None:
        rows = [reading_row("ny", "New York, NY", score=96, score_reason="a")]
        rows = applied(rows, rerank.plan_readings(rows, RANKER))
        moved = ranking.Ranker.from_profile({**PROFILE, "work_countries": ["EU", "CH", "US"]})
        (write,) = rerank.plan_readings(rows, moved)
        self.assertEqual(
            (write["base_score"], write["score"]), (96, 96)
        )  # jamais 53 × quelque chose
        self.assertEqual(write["rank_version"], moved.version)

    def test_a_copy_is_hidden_behind_the_kept_row(self) -> None:
        rows = [
            reading_row(
                "kept",
                "Berlin, BE, DE",
                source="indeed",
                score=90,
                score_reason="a",
                title="2027 SDE Intern - Germany",
            ),
            reading_row(
                "copy", "Berlin, Berlin, Germany", duplicate_of="kept", score=88, score_reason="b"
            ),
            reading_row("unscored-copy", "Berlin, Berlin, Germany", duplicate_of="kept"),
        ]
        writes = {w["opportunity_id"]: w for w in rerank.plan_readings(rows, RANKER)}
        self.assertEqual(writes["copy"]["score"], 0)
        self.assertEqual(writes["copy"]["base_score"], 88)  # sa note d'intérêt reste
        self.assertIn("2027 SDE Intern - Germany", writes["copy"]["score_reason"])
        self.assertEqual(writes["unscored-copy"]["score"], 0)
        self.assertIsNone(writes["unscored-copy"]["base_score"])
        # La ligne gardée dit où l'annonce est aussi publiée.
        self.assertTrue(writes["kept"]["score_reason"].endswith("(aussi sur LinkedIn)"))
        self.assertEqual(rerank.plan_readings(applied(rows, list(writes.values())), RANKER), [])

    def test_the_kept_row_inherits_the_note_of_its_best_copy(self) -> None:
        # La ligne gardée vient d'arriver, sans note ; ses copies ont été notées. La même
        # annonce garde sa note : elle ne disparaît pas de la liste, et l'IA n'est pas rappelée.
        rows = [
            reading_row("kept", "Berlin, BE, DE", source="ats:greenhouse:acme"),
            reading_row("a", "Berlin, Germany", duplicate_of="kept", score=88, score_reason="a",
                        score_version="llm-v1"),
            reading_row("b", "Berlin, Germany", duplicate_of="kept", score=91, score_reason="b",
                        score_version="llm-v2"),
        ]
        writes = {w["opportunity_id"]: w for w in rerank.plan_readings(rows, RANKER)}
        kept = writes["kept"]
        self.assertEqual((kept["base_score"], kept["base_reason"]), (91, "b"))
        self.assertEqual((kept["score"], kept["score_version"]), (91, "llm-v2"))
        self.assertEqual((writes["a"]["score"], writes["b"]["score"]), (0, 0))
        self.assertNotIn("score_version", writes["a"])  # la version d'une copie ne bouge pas
        self.assertEqual(rerank.plan_readings(applied(rows, list(writes.values())), RANKER), [])

    def test_a_kept_row_with_its_own_note_keeps_it(self) -> None:
        rows = [
            reading_row("kept", "Berlin, BE, DE", score=70, score_reason="k", score_version="llm-v1"),
            reading_row("a", "Berlin, Germany", duplicate_of="kept", score=95, score_reason="a"),
        ]
        writes = {w["opportunity_id"]: w for w in rerank.plan_readings(rows, RANKER)}
        self.assertEqual(writes["kept"]["base_score"], 70)
        self.assertNotIn("score_version", writes["kept"])

    def test_a_copy_whose_kept_row_the_account_cannot_see_is_not_hidden(self) -> None:
        # La ligne gardée est réservée au propriétaire : ce compte ne la voit pas.
        rows = [
            reading_row(
                "copy", "Berlin, Germany", duplicate_of="hidden-from-me", score=88, score_reason="b"
            )
        ]
        (write,) = rerank.plan_readings(rows, RANKER)
        self.assertEqual(write["score"], 88)

    def test_a_former_copy_comes_back(self) -> None:
        rows = [
            reading_row("kept", "Berlin, BE, DE", score=90, score_reason="a"),
            reading_row("copy", "Berlin, Germany", duplicate_of="kept", score=88, score_reason="b"),
            reading_row("bare", "Berlin, Germany", duplicate_of="kept"),
        ]
        rows = applied(rows, rerank.plan_readings(rows, RANKER))
        freed = [{**r, "duplicate_of": None} for r in rows]
        writes = {w["opportunity_id"]: w for w in rerank.plan_readings(freed, RANKER)}
        self.assertEqual(
            (writes["copy"]["score"], writes["copy"]["score_reason"]),
            (88, "Allemagne : sans visa — b"),
        )
        self.assertEqual((writes["bare"]["score"], writes["bare"]["rank_flags"]), (None, []))
        self.assertNotIn("aussi sur", writes["kept"]["score_reason"])


if __name__ == "__main__":
    unittest.main()
