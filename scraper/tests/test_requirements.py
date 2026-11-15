"""requirements.py : chaque exigence est CITÉE (sinon jetée), un champ absent
est null, un appel en échec ne marque rien, l'écriture ne touche jamais `score`."""

from __future__ import annotations

import json
import unittest
from datetime import date
from pathlib import Path

import fit
from requirements import (
    build_prompt,
    check_rows,
    description_text,
    months_from_quote,
    normalize,
    parse_response,
    stale_schema,
    validate,
    with_direct_text,
)
from scoring import llm
from tests.fakes import FakeDb

FIXTURES = Path(__file__).parent / "fixtures"
TODAY = date(2026, 9, 17)
SONY_TEXT = (FIXTURES / "sony.txt").read_text(encoding="utf-8")
SONY_OBJ = json.loads((FIXTURES / "sony_requirements.json").read_text(encoding="utf-8"))
ME = fit.load_me()


def _row(description: str = SONY_TEXT, **kw) -> dict:
    base = {
        "id": "sony",
        "title": "Computer Vision Research Intern (m/f)",
        "company": "Sony",
        "kind": "internship",
        "source": "indeed",
        "deadline": "2026-09-18",
        "score": 85,
        "description": description,
    }
    base.update(kw)
    return base


class ParseTests(unittest.TestCase):
    def test_fenced_json_object(self) -> None:
        obj = parse_response('```json\n{"study_level": {"min": "msc", "quote": "x"}}\n```')
        self.assertEqual(obj["study_level"]["min"], "msc")

    def test_text_around_is_tolerated_but_not_absence(self) -> None:
        self.assertEqual(parse_response('Voici : {"documents": []} merci')["documents"], [])
        with self.assertRaises(ValueError):
            parse_response("pas de json")
        with self.assertRaises(ValueError):
            parse_response("[1, 2]")

    def test_prompt_is_ben_s_prompt_plus_the_ad(self) -> None:
        system, user = build_prompt(_row(), description_text(SONY_TEXT))
        self.assertIn("ne JAMAIS inventer", system)
        self.assertIn('"study_level"', system)
        self.assertIn("Sony", user)
        self.assertIn("Currently pursuing an MSc degree", user)

    def test_long_descriptions_keep_head_and_tail(self) -> None:
        text = "A" * 6000 + " MIDDLE " + "Z" * 6000
        cut = description_text(text)
        self.assertLess(len(cut), 9200)
        self.assertTrue(cut.startswith("AAAA"))
        self.assertTrue(cut.endswith("ZZZZ"))
        self.assertNotIn("MIDDLE", cut)

    def test_only_old_requirement_schemas_need_the_backfill(self) -> None:
        old = {"requirements": {"graduation_year": {"value": 2028}}}
        current = {"requirements": {
            "schema_version": 2,
            "graduation_year": {}, "citizenship_countries": {},
            "study_stage": {}, "contract_type": {},
        }}
        self.assertTrue(stale_schema(old))
        self.assertFalse(stale_schema(current))


class ValidateTests(unittest.TestCase):
    def test_aggregator_uses_its_known_direct_copy_text(self) -> None:
        db = FakeDb({"opportunity": [{
            "id": "direct",
            "duplicate_of": None,
            "source": "ats:ashby:acme",
            "url": "https://jobs.ashbyhq.com/acme/0b610536-94c4-4a42-b937-c163ea2cc8a1",
            "description": "Only final-year Master students may apply.",
        }]})
        row = {"id": "indeed", "duplicate_of": "direct", "description": "truncated"}
        self.assertEqual(
            with_direct_text(db, [row])[0]["description"],
            "Only final-year Master students may apply.",
        )

    def test_booking_hard_eligibility_is_kept_only_with_verbatim_quotes(self) -> None:
        recorded = json.loads((FIXTURES / "eligibility/booking_2027.json").read_text())
        req, dropped = validate(_row(recorded["description"]), recorded["response"])
        self.assertEqual(req["degree_country"]["value"], "NL")
        self.assertEqual(req["graduation_year"]["value"], 2028)
        self.assertEqual(dropped, [])

    def test_final_master_and_work_study_are_kept_only_with_verbatim_quotes(self) -> None:
        text = "You are in the final year of a Master's degree. Contrat de professionnalisation."
        req, dropped = validate(_row(text), {
            "study_stage": {"value": "final_master", "quote": "final year of a Master's degree"},
            "contract_type": {"value": "work_study", "quote": "Contrat de professionnalisation"},
        })
        self.assertEqual(req["study_stage"]["value"], "final_master")
        self.assertEqual(req["contract_type"]["value"], "work_study")
        self.assertEqual(dropped, [])

    def test_graduation_year_and_citizenship_must_match_their_quotes(self) -> None:
        text = "Applicants must be US citizens. Graduate in summer 2028."
        req, dropped = validate(
            _row(text),
            {
                "graduation_year": {"value": 2027, "quote": "Graduate in summer 2028"},
                "citizenship_countries": {
                    "value": ["CA"],
                    "quote": "Applicants must be US citizens",
                },
            },
        )
        self.assertIsNone(req["graduation_year"]["value"])
        self.assertIsNone(req["citizenship_countries"]["value"])
        self.assertEqual(len(dropped), 2)

    def test_sony_object_is_fully_cited_and_kept(self) -> None:
        req, dropped = validate(_row(), SONY_OBJ)
        self.assertEqual(dropped, [])
        self.assertEqual(req["study_level"]["min"], "msc")
        self.assertEqual(req["commitment"]["value"], "full_time")
        self.assertEqual(req["duration_months"]["value"], 6)
        self.assertEqual(req["start_window"]["value"], "2026-10..2026-11")
        self.assertEqual({x["name"] for x in req["languages"]}, {"Python", "C++"})
        self.assertEqual(len(req["documents"]), 3)
        self.assertEqual(req["spoken_languages"][0]["name"], "English")

    def test_hard_requirement_without_a_findable_quote_is_dropped(self) -> None:
        obj = {
            "study_level": {
                "min": "msc",
                "quote": "Master's degree mandatory",
            },  # pas dans l'annonce
            "languages": [{"name": "Rust", "hard": True, "quote": "Rust expert"}],
            "documents": ["Portfolio of past work"],
        }
        req, dropped = validate(_row(), obj)
        self.assertIsNone(req["study_level"]["min"])
        self.assertEqual(req["languages"], [])
        self.assertEqual(req["documents"], [])
        self.assertEqual(len(dropped), 3)

    def test_invented_values_become_null(self) -> None:
        obj = {
            "study_level": {"min": "postdoc", "quote": "Currently pursuing an MSc degree"},
            "commitment": {"value": "freelance", "quote": "Full time"},
            "duration_months": {"value": "six", "quote": "should last 6 months"},
            "enrollment_required": {"value": "yes", "quote": "must maintain student enrollment"},
        }
        req, _dropped = validate(_row(), obj)
        self.assertIsNone(req["study_level"]["min"])
        self.assertIsNone(req["commitment"]["value"])
        self.assertIsNone(req["duration_months"]["value"])
        self.assertIsNone(req["enrollment_required"]["value"])

    def test_start_window_must_read_in_the_quote(self) -> None:
        good = {
            "start_window": {
                "value": "2026-10..2026-11",
                "quote": "start in October or November 2026",
            }
        }
        bad = {"start_window": {"value": "2027-01", "quote": "start in October or November 2026"}}
        self.assertEqual(validate(_row(), good)[0]["start_window"]["value"], "2026-10..2026-11")
        req, dropped = validate(_row(), bad)
        self.assertIsNone(req["start_window"]["value"])
        self.assertTrue(any("start_window" in d for d in dropped))

    def test_quote_matching_ignores_markdown_and_case(self) -> None:
        row = _row(description="You **must** hold a *Master\\'s* degree in CS.")
        obj = {"study_level": {"min": "msc", "quote": "must hold a Master's degree in CS"}}
        self.assertEqual(validate(row, obj)[0]["study_level"]["min"], "msc")

    def test_missing_keys_are_null_not_guessed(self) -> None:
        req, dropped = validate(_row(), {})
        self.assertEqual(dropped, [])
        for key in (
            "study_level",
            "enrollment_required",
            "duration_months",
            "start_window",
            "commitment",
        ):
            self.assertIn(key, req)
        self.assertEqual(req["languages"], [])
        self.assertEqual(req["documents"], [])


class DurationTests(unittest.TestCase):
    def test_weeks_are_converted_and_llm_months_corrected(self) -> None:
        self.assertEqual(months_from_quote("Spend 10 weeks diving into real projects"), 2.3)
        self.assertEqual(months_from_quote("internship positions should last 6 months"), 6)
        self.assertEqual(months_from_quote("a 3-6 month internship"), 3)
        self.assertEqual(months_from_quote("stage de 4 mois"), 4)
        self.assertIsNone(months_from_quote("full-time basis from June 2027"))

    def test_validate_rewrites_an_inconsistent_duration(self) -> None:
        row = _row(description="Spend 10 weeks diving into real projects.")
        obj = {
            "duration_months": {"value": 10, "quote": "Spend 10 weeks diving into real projects"}
        }
        req, dropped = validate(row, obj)
        self.assertEqual(req["duration_months"]["value"], 2.3)
        self.assertTrue(any("durée citée" in d for d in dropped))

    def test_validate_nulls_a_duration_without_any_duration_in_the_quote(self) -> None:
        row = _row(description="Full time internship starting in June.")
        obj = {"duration_months": {"value": 6, "quote": "Full time internship starting in June"}}
        req, dropped = validate(row, obj)
        self.assertIsNone(req["duration_months"]["value"])
        self.assertTrue(any("aucune durée" in d for d in dropped))

    def test_normalize_is_idempotent_on_stored_requirements(self) -> None:
        req, _ = validate(_row(), SONY_OBJ)
        again, notes = normalize(req)
        self.assertEqual(again, req)
        self.assertEqual(notes, [])

    def test_normalize_drops_a_stored_authorization_without_explicit_refusal(self) -> None:
        req = {
            "work_authorization": {
                "value": "required_no_sponsorship",
                "quote": (
                    "Must obtain work authorization in country of employment at the time of hire"
                ),
                "country": "US",
            }
        }
        normalized, notes = normalize(req)
        self.assertEqual(normalized["work_authorization"], {"value": None, "quote": ""})
        self.assertTrue(any("refus explicite" in note for note in notes))

    def test_normalize_keeps_a_stored_explicit_sponsorship_refusal(self) -> None:
        quote = "We are unable to sponsor visas for this position."
        req = {"work_authorization": {"value": "required_no_sponsorship", "quote": quote}}
        normalized, notes = normalize(req)
        self.assertEqual(normalized, req)
        self.assertEqual(notes, [])


class _ScriptedClient(llm.LLMClient):
    mode = "scripté"

    def __init__(self, script: list[str]) -> None:
        super().__init__("test", failure_mode="none")
        self.script = script
        self.calls = 0

    def _complete(self, system, user, max_out):  # type: ignore[override]
        outcome = self.script[self.calls] if self.calls < len(self.script) else "{}"
        self.calls += 1
        if outcome == "fail":
            raise RuntimeError("claude exit 1")
        return outcome, 0.0, 10, 5


class LoopTests(unittest.TestCase):
    def _run(self, script: list[str], rows: list[dict], **kw):
        written: list[tuple[str, dict, fit.Fit]] = []
        client = _ScriptedClient(script)
        report = check_rows(
            rows,
            client,
            lambda row, req, verdict, _dropped: written.append((row["id"], req, verdict)),
            me=ME,
            today=TODAY,
            log=lambda _m: None,
            **kw,
        )
        return written, report, client

    def test_sony_end_to_end_is_blocking_and_score_is_untouched(self) -> None:
        rows = [_row(id="sony")]
        written, report, _c = self._run([json.dumps(SONY_OBJ)], rows)
        self.assertEqual(report.checked, 1)
        self.assertEqual(report.blocking, 0)  # Sony = à risque, plus « bloquant » (hors cible)
        rid, req, verdict = written[0]
        self.assertEqual(rid, "sony")
        self.assertEqual(verdict.verdict, fit.A_RISQUE)
        self.assertEqual(len(fit.blocking_reasons(verdict.fit_gaps)), 0)
        self.assertEqual(
            len(fit.risk_reasons(verdict.fit_gaps)), 2
        )  # master requis, début oct. 2026
        self.assertEqual(
            {g.exigence for g in verdict.skill_gaps if g.statut == fit.MANQUANT and g.dur},
            {"C++", "Computer Vision", "Academic transcripts or grade overview"},
        )
        self.assertNotIn("score", verdict.to_columns())
        self.assertEqual(rows[0]["score"], 85)  # la ligne source n'est jamais modifiée

    def test_failed_call_marks_nothing_and_next_rows_continue(self) -> None:
        rows = [_row(id="a"), _row(id="b"), _row(id="c")]
        written, report, client = self._run(["fail", "{}", json.dumps(SONY_OBJ)], rows)
        self.assertEqual([w[0] for w in written], ["b", "c"])
        self.assertEqual(report.failed, 1)
        # « {} » : rien de lu → ok ; Sony = à risque, compté « ok » par requirements.py
        # (≠ hors cible)
        self.assertEqual(report.ok, 2)
        self.assertEqual(client.calls, 3)

    def test_stops_after_max_failures_in_a_row(self) -> None:
        rows = [_row(id=str(i)) for i in range(5)]
        written, report, client = self._run(
            ["fail", "fail", json.dumps(SONY_OBJ)], rows, max_failures=2
        )
        self.assertEqual(written, [])
        self.assertTrue(report.stopped_early)
        self.assertEqual(client.calls, 2)


class DegreeCountryAndVisaExtractionTests(unittest.TestCase):
    """Le pays du diplôme et le droit au travail suivent la règle : cité ou jeté."""

    def test_degree_country_kept_only_with_a_verbatim_quote(self) -> None:
        text = (
            "You must be currently pursuing a degree program in the US and return to school after."
        )
        obj = {"degree_country": {"value": "us", "quote": "pursuing a degree program in the US"}}
        out, dropped = validate(_row(description=text), obj)
        self.assertEqual(out["degree_country"]["value"], "US")
        self.assertEqual(out["degree_country"]["quote"], "pursuing a degree program in the US")
        self.assertEqual(dropped, [])
        # Citation LLM introuvable → jetée ; la règle textuelle relit alors la
        # phrase de l'annonce elle-même (« pursuing a degree program in the US »).
        out2, dropped2 = validate(
            _row(description=text), {"degree_country": {"value": "CA", "quote": "in Canada"}}
        )
        self.assertTrue(any("degree_country" in d for d in dropped2))
        self.assertEqual(out2["degree_country"]["value"], "US")
        self.assertEqual(out2["degree_country"]["quote"], "pursuing a degree program in the US")
        nothing, _ = validate(
            _row(description="Nothing here."), {"degree_country": {"value": "CA", "quote": "x"}}
        )
        self.assertIsNone(nothing["degree_country"]["value"])

    def test_work_authorization_values_and_country(self) -> None:
        text = "Barclays will provide a skilled worker visa for this role."
        obj = {
            "work_authorization": {
                "value": "sponsorship_available",
                "country": "gb",
                "quote": "will provide a skilled worker visa",
            }
        }
        out, dropped = validate(_row(description=text), obj)
        self.assertEqual(out["work_authorization"]["value"], "sponsorship_available")
        self.assertEqual(out["work_authorization"]["country"], "GB")
        self.assertEqual(dropped, [])
        bad, dropped_bad = validate(
            _row(description=text),
            {
                "work_authorization": {
                    "value": "maybe",
                    "quote": "will provide a skilled worker visa",
                }
            },
        )
        self.assertIsNone(bad["work_authorization"]["value"])
        self.assertNotIn("country", bad["work_authorization"])


class CitationGuardExtractionTests(unittest.TestCase):
    def test_authorization_to_obtain_does_not_mean_sponsorship_refused(self) -> None:
        text = (
            "Must obtain work authorization in country of employment at the time of hire, "
            "and maintain ongoing work authorization during employment."
        )
        out, dropped = validate(
            _row(description=text),
            {
                "work_authorization": {
                    "value": "required_no_sponsorship",
                    "country": "US",
                    "quote": text[:-1],
                }
            },
        )
        self.assertIsNone(out["work_authorization"]["value"])
        self.assertTrue(
            any("work_authorization=required_no_sponsorship" in note for note in dropped)
        )

    def test_location_only_quote_is_dropped_with_a_note(self) -> None:
        text = (
            "Participation requires that you are located in Canada "
            "for the duration of the internship."
        )
        obj = {
            "degree_country": {
                "value": "CA",
                "quote": "you are located in Canada for the duration",
            },
            "work_authorization": {
                "value": "required_no_sponsorship",
                "country": "CA",
                "quote": "you are located in Canada for the duration",
            },
        }
        out, dropped = validate(_row(description=text), obj)
        self.assertIsNone(out["degree_country"]["value"])
        self.assertIsNone(out["work_authorization"]["value"])
        guarded = [d for d in dropped if "degree_country" in d or "work_authorization" in d]
        self.assertEqual(len(guarded), 2)


class DegreeCountryTextRuleTests(unittest.TestCase):
    """Google : « Currently attending a degree program in the US » — règle déterministe."""

    GOOGLE = (
        "### Preferred qualifications:\n\n* Currently attending a degree program in Canada "
        "and available to work full time for 12 weeks outside of university term time.\n"
    )

    def test_rule_reads_the_country_and_quotes_the_sentence(self) -> None:
        from requirements import apply_text_rules, degree_country_rule

        found = degree_country_rule(self.GOOGLE)
        self.assertEqual(found["value"], "CA")
        self.assertEqual(found["quote"], "attending a degree program in Canada")
        self.assertIsNone(degree_country_rule("Located in Canada for the duration."))
        # Ne remplace jamais une valeur déjà citée par le LLM.
        kept = apply_text_rules({"degree_country": {"value": "US", "quote": "x"}}, self.GOOGLE)
        self.assertEqual(kept["degree_country"]["value"], "US")

    def test_validate_fills_degree_country_when_the_llm_missed_it(self) -> None:
        out, _ = validate(_row(description=self.GOOGLE), {})
        self.assertEqual(out["degree_country"]["value"], "CA")
        self.assertEqual(fit.assess(out, ME, TODAY).verdict, fit.BLOQUANT)
