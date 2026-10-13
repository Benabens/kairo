"""Le classement de bout en bout, sans base : d'une note d'intérêt à ce qui s'écrit.

- `scoring/ranking.py`  les deux notes partent ensemble ;
- `personal.write`      une note écrite seule est gardée comme note d'intérêt ;
- `ingest`, `score`     l'ingestion corrige, la mémoire de scoring rend la note d'intérêt ;
- `scoring/account.py`  l'IA ne lit pas une offre infaisable ;
- `rerank.py`           les plans : faits, doublons, lectures — et leur idempotence.
"""

from __future__ import annotations

import unittest

import db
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

    def test_the_interest_score_of_a_reading(self) -> None:
        ranked = {
            "score": 53,
            "score_reason": "x — r",
            "base_score": 96,
            "base_reason": "r",
            "rank_version": "v",
        }
        self.assertEqual(ranking.interest(ranked), (96, "r"))
        # Lecture d'avant ce chantier : sa note EST la note d'intérêt.
        before = {"score": 77, "score_reason": "r", "base_score": None, "rank_version": None}
        self.assertEqual(ranking.interest(before), (77, "r"))
        # Copie cachée jamais notée : son 0 n'est pas une note.
        hidden = {
            "score": 0,
            "score_reason": "[doublon] …",
            "base_score": None,
            "rank_version": "v",
        }
        self.assertEqual(ranking.interest(hidden), (None, None))
        self.assertEqual(ranking.interest({}), (None, None))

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

    def test_a_hidden_copy_never_scored_is_not_a_score_to_reuse(self) -> None:
        hidden = {
            "score": 0,
            "score_reason": "[doublon] même annonce que « X » (Indeed)",
            "base_score": None,
            "base_reason": None,
            "rank_version": "v",
            "score_version": "llm-v1",
        }
        self.assertFalse(db._has_reusable_score(hidden, {"llm-v1"}))
        noted = {**hidden, "base_score": 92, "base_reason": "Stage SWE."}
        self.assertTrue(db._has_reusable_score(noted, {"llm-v1"}))
        dropped = {
            "score": 0,
            "score_reason": "[écarté par règles] x",
            "base_score": 0,
            "base_reason": "[écarté par règles] x",
            "rank_version": "v",
            "score_version": "llm-v1",
        }
        self.assertFalse(db._has_reusable_score(dropped, {"llm-v1"}))

    def test_a_scan_that_brings_the_same_score_leaves_the_ranking_alone(self) -> None:
        # En base : une copie cachée par rerank (0, « [doublon] »), note d'intérêt 92. Le scan
        # du jour la revoit avec la même note d'intérêt : rien ne doit bouger, elle reste cachée.
        prev = {
            "id": "o1",
            "score": 0,
            "score_reason": "[doublon] même annonce que « X »",
            "score_version": "llm-v1",
            "base_score": 92,
            "base_reason": "Stage SWE.",
            "rank_version": RANKER.version,
            "rank_flags": ["doublon"],
            "rule_action": "keep",
            "rule_flags": [],
            "kind": "internship",
            "space": "internship",
        }
        scan = {
            "score": 92,
            "score_reason": "Stage SWE.",
            "score_version": "llm-v1",
            "rule_action": "keep",
            "rule_flags": [],
            "kind": "internship",
            "space": "internship",
            "title": "X",
            "location": "Berlin, Germany",
        }
        ingest.rank_readings([scan], RANKER)
        merged = db._merge(prev, scan)
        self.assertEqual((merged["score"], merged["rank_flags"]), (0, ["doublon"]))
        self.assertFalse(db._changed(prev, merged, db.READING_COLUMNS))

    def test_a_scan_that_brings_a_new_score_is_ranked(self) -> None:
        prev = {
            "id": "o1",
            "score": 44,
            "score_reason": "États-Unis : visa à obtenir — a",
            "score_version": "llm-v1",
            "base_score": 80,
            "base_reason": "a",
            "rank_version": RANKER.version,
            "rank_flags": ["geo:visa"],
        }
        scan = {
            "score": 96,
            "score_reason": "b",
            "score_version": "llm-v2",
            "title": "X",
            "location": "New York, NY",
        }
        ingest.rank_readings([scan], RANKER)
        merged = db._merge(prev, scan)
        self.assertEqual((merged["base_score"], merged["score"]), (96, 53))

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

    def test_what_is_feasible_is_read_first(self) -> None:
        profile = account.profile_from_row(self.PROFILE_ROW)
        offers = [
            self._offer("seoul", "Seoul, South Korea"),
            self._offer("ny", "New York, NY"),
            self._offer("berlin", "Berlin, Germany"),
            self._offer("phd", "Paris, France", "Data Intern (PhD)"),
        ]
        kept, dropped = account.rank(offers, profile, RANKER.seeker)
        # Sans visa, puis avec visa, puis ce que la faisabilité ramène presque à rien. Rien
        # n'est exclu : le quota du compte borne ce que l'IA lit, pas une lecture de titre.
        self.assertEqual([r.offer["id"] for r in kept][:2], ["berlin", "ny"])
        self.assertEqual({r.offer["id"] for r in kept[2:]}, {"seoul", "phd"})
        self.assertEqual(dropped, [])
        self.assertEqual(
            [r.offer["id"] for r in account.preselect(offers, profile, 1, RANKER.seeker)],
            ["berlin"],
        )

    def test_without_a_declared_profile_everything_is_readable(self) -> None:
        profile = account.profile_from_row(self.PROFILE_ROW)
        offers = [self._offer("seoul", "Seoul, South Korea"), self._offer("berlin", "Berlin")]
        kept, dropped = account.rank(offers, profile, NEUTRAL.seeker)
        self.assertEqual((len(kept), dropped), (2, []))
        self.assertEqual(len(account.rank(offers, profile)[0]), 2)


AMAZON = "2027 Software Dev Engineer Intern - Germany"


# Les annonces de ces tests ont un texte : la règle « texte absent » a ses propres tests
# (test_feasibility.py, test_signals.py) et ne doit pas peser sur ceux-ci.
TEXT = "Join the team. You will build services with Python and ship them to production."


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
        "description": TEXT,
        "requirements": None,
        "owner_only": not source.startswith(("ats:", "custom:")),
        **over,
    }


def with_keys(rows: list[dict]) -> list[dict]:
    facts = {f["id"]: f for f in rerank.plan_facts(rows)}
    return [
        {**r, "cluster_key": facts[r["id"]]["cluster_key"], "signals": facts[r["id"]]["signals"]}
        for r in rows
    ]


class SeveralPlacesPlanTests(unittest.TestCase):
    """Une annonce ouverte dans plusieurs villes : UNE ligne sur la page carrière, une ligne
    par ville chez un agrégateur. Les lignes par ville sont des copies de la première."""

    LISTED = "London, Paris, Hong Kong, Tokyo"

    def plan(self, rows: list[dict], described: set[str]) -> dict[str, str | None]:
        changes = rerank.plan_duplicates(with_keys(rows), described)
        return {c["id"]: c["duplicate_of"] for c in changes}

    def test_the_rows_of_each_listed_city_hide_behind_the_careers_page(self) -> None:
        rows = [
            catalogue_row("gh", "Point72", self.LISTED, "ats:greenhouse:point72"),
            catalogue_row("paris", "Point72", "Paris, Île-de-France, France", "linkedin"),
            catalogue_row("tokyo", "Point72", "Tokyo, Tokyo, Japan", "linkedin"),
            catalogue_row("zurich", "Point72", "Zurich, Zurich, Switzerland", "linkedin"),
        ]
        # Zurich n'est pas dans la liste : c'est une autre annonce, elle reste visible.
        self.assertEqual(self.plan(rows, {"gh"}), {"paris": "gh", "tokyo": "gh"})

    def test_without_the_careers_page_two_cities_stay_two_offers(self) -> None:
        rows = [
            catalogue_row("paris", "Point72", "Paris, Île-de-France, France", "linkedin"),
            catalogue_row("tokyo", "Point72", "Tokyo, Tokyo, Japan", "linkedin"),
        ]
        self.assertEqual(self.plan(rows, set()), {})

    def test_a_country_written_before_its_city_meets_the_city_rows(self) -> None:
        rows = [
            catalogue_row("wd", "NVIDIA", "Switzerland, Zurich", "ats:workday:nvidia"),
            catalogue_row("li", "NVIDIA", "Zurich, Zurich, Switzerland", "linkedin"),
        ]
        self.assertEqual(self.plan(rows, {"wd"}), {"li": "wd"})

    def test_running_again_changes_nothing(self) -> None:
        rows = with_keys(
            [
                catalogue_row("gh", "Point72", self.LISTED, "ats:greenhouse:point72"),
                catalogue_row("paris", "Point72", "Paris, Île-de-France, France", "linkedin"),
            ]
        )
        verdict = {c["id"]: c["duplicate_of"] for c in rerank.plan_duplicates(rows, {"gh"})}
        settled = [{**r, "duplicate_of": verdict.get(r["id"])} for r in rows]
        self.assertEqual(rerank.plan_duplicates(settled, {"gh"}), [])

    def test_the_kept_row_is_judged_on_the_best_of_its_places(self) -> None:
        (listed,) = with_keys(
            [catalogue_row("gh", "Point72", self.LISTED, "ats:greenhouse:point72")]
        )
        self.assertEqual(listed["signals"]["countries"], ["GB", "FR", "HK", "JP"])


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
        changes = rerank.plan_duplicates(self.rows, described={"in1", "in2"})
        # Gardée : la plus ancienne des lignes qui ont leur texte.
        self.assertEqual(
            {c["id"]: c["duplicate_of"] for c in changes},
            {"li1": "in1", "li2": "in1", "in2": "in1"},
        )

    def test_running_again_changes_nothing(self) -> None:
        changes = rerank.plan_duplicates(self.rows, {"in1", "in2"})
        verdict = {c["id"]: c["duplicate_of"] for c in changes}
        settled = [{**r, "duplicate_of": verdict.get(r["id"])} for r in self.rows]
        self.assertEqual(rerank.plan_duplicates(settled, {"in1", "in2"}), [])

    def test_a_copy_that_is_no_longer_one_becomes_visible_again(self) -> None:
        rows = [{**self.rows[4], "duplicate_of": "li1"}]  # seule de sa clé
        self.assertEqual(rerank.plan_duplicates(rows, set()), [{"id": "ams", "duplicate_of": None}])
        no_key = [{**self.rows[0], "cluster_key": "", "duplicate_of": "in1"}]
        self.assertEqual(
            rerank.plan_duplicates(no_key, set()), [{"id": "li1", "duplicate_of": None}]
        )


def reading_row(id_: str, location: str, **over) -> dict:
    row = {
        "id": id_,
        "title": f"Software Engineer Intern {id_}",
        "company": "Acme",
        "location": location,
        "space": "internship",
        "source": "linkedin",
        "description": TEXT,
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
        # La ligne gardée dit où l'annonce est aussi publiée, et porte la note des deux lectures.
        self.assertEqual((writes["kept"]["base_score"], writes["kept"]["score"]), (90, 89))
        self.assertTrue(
            writes["kept"]["score_reason"].endswith(
                "(aussi sur LinkedIn ; note médiane de 2 lectures)"
            )
        )
        self.assertEqual(rerank.plan_readings(applied(rows, list(writes.values())), RANKER), [])

    def test_a_scored_copy_stands_in_while_the_kept_row_has_no_score(self) -> None:
        # La ligne gardée vient d'arriver, sans note ; deux copies sont notées. L'annonce ne
        # disparaît pas : la mieux notée reste visible, avec la médiane des deux lectures.
        # Aucune note d'intérêt n'est recopiée d'une ligne à l'autre.
        rows = [
            reading_row("kept", "Berlin, BE, DE", source="ats:greenhouse:acme"),
            reading_row("a", "Berlin, Germany", duplicate_of="kept", score=88, score_reason="a"),
            reading_row("b", "Berlin, Germany", duplicate_of="kept", score=91, score_reason="b"),
        ]
        writes = {w["opportunity_id"]: w for w in rerank.plan_readings(rows, RANKER)}
        self.assertNotIn("kept", writes)  # jamais notée : aucune lecture inventée
        self.assertEqual((writes["b"]["score"], writes["b"]["base_score"]), (90, 91))
        self.assertEqual((writes["a"]["score"], writes["a"]["base_score"]), (0, 88))
        rows = applied(rows, list(writes.values()))
        self.assertEqual(rerank.plan_readings(rows, RANKER), [])

        # L'IA note la ligne gardée : elle prend sa place, la copie s'efface.
        rows = [{**r, "score": 85, "score_reason": "k"} if r["id"] == "kept" else r for r in rows]
        writes = {w["opportunity_id"]: w for w in rerank.plan_readings(rows, RANKER)}
        self.assertEqual((writes["kept"]["base_score"], writes["kept"]["score"]), (85, 88))
        self.assertEqual((writes["b"]["score"], writes["b"]["base_score"]), (0, 91))
        self.assertNotIn("a", writes)
        self.assertEqual(rerank.plan_readings(applied(rows, list(writes.values())), RANKER), [])

    def test_a_copy_on_the_account_kanban_is_not_hidden(self) -> None:
        rows = [
            reading_row("kept", "Berlin, BE, DE", score=90, score_reason="a"),
            reading_row("mine", "Berlin, Germany", duplicate_of="kept", score=88, score_reason="b"),
            reading_row(
                "other", "Berlin, Germany", duplicate_of="kept", score=87, score_reason="c"
            ),
        ]
        writes = {
            w["opportunity_id"]: w for w in rerank.plan_readings(rows, RANKER, tracked={"mine"})
        }
        self.assertEqual(writes["mine"]["score"], 88)  # sa carte garde sa note
        self.assertEqual(writes["other"]["score"], 0)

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
        self.assertNotIn("médiane", writes["kept"]["score_reason"])


class OneScorePerPostingTests(unittest.TestCase):
    """La même annonce lue plusieurs fois par l'IA (une fois par source) reçoit des notes à
    dix points d'écart. La ligne visible porte leur médiane : la note ne dépend plus de la
    copie élue. Chaque ligne garde SA note d'intérêt (`base_score`) : rien n'est recopié."""

    @staticmethod
    def _plan(rows: list[dict], **kw) -> dict[str, dict]:
        return {w["opportunity_id"]: w for w in rerank.plan_readings(rows, RANKER, **kw)}

    def test_three_readings_of_one_posting_agree_on_their_median(self) -> None:
        rows = [
            reading_row("kept", "Berlin, BE, DE", source="indeed", score=85, score_reason="k"),
            reading_row("a", "Berlin, Germany", duplicate_of="kept", score=88, score_reason="a"),
            reading_row("b", "Berlin, Germany", duplicate_of="kept", score=97, score_reason="b"),
        ]
        writes = self._plan(rows)
        self.assertEqual((writes["kept"]["base_score"], writes["kept"]["score"]), (85, 88))
        self.assertEqual(
            writes["kept"]["score_reason"],
            "Allemagne : sans visa — k (aussi sur LinkedIn ; note médiane de 3 lectures)",
        )
        self.assertEqual((writes["a"]["base_score"], writes["a"]["score"]), (88, 0))
        self.assertEqual((writes["b"]["base_score"], writes["b"]["score"]), (97, 0))
        self.assertEqual(rerank.plan_readings(applied(rows, list(writes.values())), RANKER), [])

    def test_two_readings_meet_halfway_and_the_penalty_applies_to_that(self) -> None:
        rows = [
            reading_row("kept", "New York, NY, US", source="indeed", score=90, score_reason="k"),
            reading_row("a", "New York, NY", duplicate_of="kept", score=81, score_reason="a"),
        ]
        kept = self._plan(rows)["kept"]
        self.assertEqual(kept["base_score"], 90)
        self.assertEqual(kept["score"], 47)  # médiane 86 (85,5 arrondi), visa × 0,55
        self.assertIn("intérêt 86", kept["score_reason"])
        self.assertIn("note médiane de 2 lectures", kept["score_reason"])

    def test_readings_that_agree_say_nothing_about_it(self) -> None:
        rows = [
            reading_row("kept", "Berlin, BE, DE", score=90, score_reason="k"),
            reading_row("a", "Berlin, Germany", duplicate_of="kept", score=90, score_reason="a"),
        ]
        kept = self._plan(rows)["kept"]
        self.assertEqual(kept["score"], 90)
        self.assertNotIn("médiane", kept["score_reason"])

    def test_a_provisional_or_dropped_score_never_enters_the_median(self) -> None:
        heuristic, dropped = "[heuristique] stage confirmé", "[écarté par règles] hors sujet"
        for kept_note, copy_note, expected in (
            ((60, heuristic), (90, "a"), 60),  # la note de repli reste telle quelle
            ((90, "k"), (60, heuristic), 90),  # et ne tire pas une vraie note vers le bas
            ((0, dropped), (90, "a"), 0),  # écartée par les règles du compte : elle le reste
            ((90, "k"), (0, dropped), 90),
        ):
            rows = [
                reading_row(
                    "kept", "Berlin, BE, DE", score=kept_note[0], score_reason=kept_note[1]
                ),
                reading_row(
                    "a",
                    "Berlin, Germany",
                    duplicate_of="kept",
                    score=copy_note[0],
                    score_reason=copy_note[1],
                ),
            ]
            kept = self._plan(rows)["kept"]
            self.assertEqual(kept["score"], expected, (kept_note, copy_note))
            self.assertNotIn("médiane", kept["score_reason"])

    def test_a_copy_on_the_kanban_keeps_its_own_score_and_stays_out_of_the_median(self) -> None:
        rows = [
            reading_row("kept", "Berlin, BE, DE", score=90, score_reason="k"),
            reading_row("mine", "Berlin, Germany", duplicate_of="kept", score=70, score_reason="m"),
        ]
        writes = self._plan(rows, tracked={"mine"})
        self.assertEqual((writes["kept"]["score"], writes["mine"]["score"]), (90, 70))


if __name__ == "__main__":
    unittest.main()
