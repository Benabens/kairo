"""Relecture LLM des deadlines (deadlines_llm.py) : la date doit être CITÉE,
jamais déduite ; reprise par lots ; un lot en échec n'écrit rien."""

from __future__ import annotations

import json
import unittest
from datetime import date

from deadlines_llm import (
    Verdict,
    build_prompt,
    check_rows,
    date_snippets,
    parse_response,
    validate,
)
from scoring import llm

TODAY = date(2026, 9, 17)


def _row(description: str, **kw) -> dict:
    base = {
        "id": "r1", "title": "ML Intern", "company": "Acme", "kind": "internship",
        "source": "indeed", "posted_at": "2026-09-10", "scraped_at": "2026-09-11T06:00:00+00:00",
        "score": 80, "description": description,
    }
    base.update(kw)
    return base


def _obj(deadline: str | None, quote: str = "", confidence: str = "high") -> dict:
    return {"i": 1, "deadline": deadline, "quote": quote, "confidence": confidence}


class SnippetTests(unittest.TestCase):
    def test_no_date_signal_means_nothing_to_read(self) -> None:
        self.assertIsNone(date_snippets("Ability to meet tight deadlines. Apply now!"))
        self.assertIsNone(date_snippets(None))
        self.assertIsNone(date_snippets(""))

    def test_window_keeps_context_around_the_date(self) -> None:
        text = (
            "x " * 300
            + "Please complete your application before **October 9, 2026\\.** "
            + "y " * 300
        )
        snip = date_snippets(text)
        assert snip is not None
        self.assertIn("complete your application before October 9, 2026", snip)
        self.assertLess(len(snip), 2 * 160 + 80)

    def test_html_and_markdown_are_stripped(self) -> None:
        snip = date_snippets("<p>Apply by&nbsp;<strong>3 October 2026</strong></p>")
        self.assertEqual(snip, "Apply by 3 October 2026")

    def test_cap_prefers_windows_that_talk_about_applying(self) -> None:
        filler = "lorem " * 60
        text = (
            f"Internship runs September 14 - December 4, 2026. {filler}"
            f"Graduating by May 2027 preferred. {filler}"
            f"Start date January 2027. {filler}"
            f"Submit your application before 5 October 2026. {filler}"
        )
        snip = date_snippets(text, radius=120, max_chars=300)
        assert snip is not None
        self.assertIn("Submit your application before 5 October 2026", snip)
        self.assertLessEqual(len(snip), 320)


class ValidateTests(unittest.TestCase):
    def check(self, row: dict, obj: dict | None) -> Verdict:
        return validate(row, obj, TODAY)

    def test_dated_quote_found_in_text_is_accepted(self) -> None:
        row = _row(
            "… Please complete your application before **October 9, 2026\\.** Applications …"
        )
        v = self.check(row, _obj("2026-10-09", "complete your application before October 9, 2026"))
        self.assertEqual((v.status, v.deadline), ("found", "2026-10-09"))

    def test_null_deadline_is_none(self) -> None:
        self.assertEqual(self.check(_row("whatever 2026"), _obj(None)).status, "none")
        self.assertEqual(self.check(_row("whatever 2026"), None).status, "none")

    def test_low_confidence_is_rejected(self) -> None:
        row = _row("Apply by October 9, 2026")
        v = self.check(row, _obj("2026-10-09", "Apply by October 9, 2026", confidence="low"))
        self.assertEqual(v.status, "rejected")

    def test_quote_must_exist_in_the_description(self) -> None:
        row = _row("We hire on a rolling basis. Founded in 2026.")
        v = self.check(row, _obj("2026-10-09", "Apply by October 9, 2026"))
        self.assertEqual(v.status, "rejected")
        self.assertIn("introuvable", v.note)

    def test_quote_date_must_match_the_proposed_date(self) -> None:
        row = _row("Apply by October 9, 2026.")
        v = self.check(row, _obj("2026-10-19", "Apply by October 9, 2026"))
        self.assertEqual(v.status, "rejected")

    def test_ambiguous_numeric_date_is_rejected(self) -> None:
        row = _row("Closing date: 8/12/2026 (11:59pm UTC)", posted_at="2026-07-14")
        v = self.check(row, _obj("2026-12-08", "Closing date: 8/12/2026"))
        self.assertEqual(v.status, "rejected")
        self.assertIn("ambigu", v.note)
        # Une seule lecture compatible avec la publication : acceptée.
        row = _row("Application deadline is : 10/08/2026", posted_at="2026-09-08")
        v = self.check(row, _obj("2026-10-08", "Application deadline is : 10/08/2026"))
        self.assertEqual(v.status, "found")

    def test_start_or_graduation_dates_are_not_deadlines(self) -> None:
        row = _row("Start date: 5 January 2027. Graduating by May 2027.")
        self.assertEqual(
            self.check(row, _obj("2027-01-05", "Start date: 5 January 2027")).status, "rejected"
        )
        row = _row("Applications reviewed on a rolling basis until filled, from 1 October 2026.")
        v = self.check(row, _obj("2026-10-01", "rolling basis until filled, from 1 October 2026"))
        self.assertEqual(v.status, "rejected")

    def test_year_may_come_from_the_posting_date_but_day_and_month_must_be_written(self) -> None:
        row = _row("Applications close 15 November. Interviews follow.")
        v = self.check(row, _obj("2026-11-15", "Applications close 15 November"))
        self.assertEqual((v.status, v.deadline), ("found", "2026-11-15"))
        # Mauvaise année déduite par le LLM : refusée.
        v = self.check(row, _obj("2027-11-15", "Applications close 15 November"))
        self.assertEqual(v.status, "rejected")
        # Mois seul : « end of October » n'est pas une date.
        row = _row("Apply before the end of October.")
        v = self.check(row, _obj("2026-10-31", "Apply before the end of October"))
        self.assertEqual(v.status, "rejected")
        self.assertIn("jour", v.note)
        # Jour sans mois écrit.
        row = _row("Apply before the 31st.")
        v = self.check(row, _obj("2026-10-31", "Apply before the 31st"))
        self.assertEqual(v.status, "rejected")

    def test_next_occurrence_wraps_to_the_following_year(self) -> None:
        row = _row("Candidatures jusqu'au 15 janvier.", posted_at="2026-11-20")
        v = self.check(row, _obj("2027-01-15", "Candidatures jusqu'au 15 janvier"))
        self.assertEqual((v.status, v.deadline), ("found", "2027-01-15"))

    def test_implausible_dates_and_events_are_rejected(self) -> None:
        row = _row("Apply by January 1, 2030.")
        self.assertEqual(self.check(row, _obj("2030-01-01", "Apply by January 1, 2030")).status,
                         "rejected")
        row = _row("Apply by January 1, 2026.")  # bien avant la publication
        self.assertEqual(self.check(row, _obj("2026-01-01", "Apply by January 1, 2026")).status,
                         "rejected")
        row = _row("Register by October 9, 2026", kind="hackathon")
        self.assertEqual(self.check(row, _obj("2026-10-09", "Register by October 9, 2026")).status,
                         "rejected")

    def test_unreadable_date_is_rejected(self) -> None:
        row = _row("Apply by October 9, 2026")
        self.assertEqual(self.check(row, _obj("9 octobre", "Apply by October 9, 2026")).status,
                         "rejected")


class PromptAndParseTests(unittest.TestCase):
    def test_prompt_carries_posting_date_and_snippets(self) -> None:
        rows = [_row("Apply by October 9, 2026"), _row("x", id="r2", posted_at=None)]
        system, user = build_prompt(rows, ["Apply by October 9, 2026", "x"], TODAY)
        self.assertIn("DATE LIMITE DE CANDIDATURE", system)
        self.assertIn("Publiée le: 2026-09-10", user)
        self.assertIn("Publiée le: 2026-09-11", user)  # repli : scraped_at
        self.assertIn("Annonce 2", user)

    def test_parse_is_tolerant(self) -> None:
        text = (
            'Voici :\n```json\n'
            '[{"i": 2, "deadline": null}, {"i": "1", "deadline": "2026-10-09"}, 7]\n```'
        )
        parsed = parse_response(text, 2)
        self.assertEqual(set(parsed), {1, 2})
        self.assertEqual(parsed[1]["deadline"], "2026-10-09")
        with self.assertRaises(ValueError):
            parse_response("pas de json ici", 2)


class _ScriptedClient(llm.LLMClient):
    """Backend simulé : `script[i]` = réponse brute du i-ème lot, ou 'fail'."""

    mode = "scripté"

    def __init__(self, script: list[str]) -> None:
        super().__init__("test", failure_mode="none")
        self.script = script
        self.calls = 0

    def _complete(self, system, user, max_out):  # type: ignore[override]
        outcome = self.script[self.calls] if self.calls < len(self.script) else "[]"
        self.calls += 1
        if outcome == "fail":
            raise RuntimeError("claude exit 1")
        return outcome, 0.0, 10, 5


class LoopTests(unittest.TestCase):
    def _run(self, script: list[str], rows: list[dict], **kw):
        written: list[tuple[str, Verdict]] = []
        client = _ScriptedClient(script)
        report = check_rows(
            rows, client, lambda row, v: written.append((row["id"], v)),
            today=TODAY, batch_size=2, log=lambda _m: None, **kw,
        )
        return written, report, client

    def test_found_none_and_rejected_are_all_marked_but_only_found_carries_a_date(self) -> None:
        rows = [
            _row("Apply by October 9, 2026", id="a"),
            _row("Start date: 5 January 2027", id="b"),
            _row("Nothing to see here", id="c"),  # aucun signal : pas d'appel
        ]
        answer = json.dumps([
            {"i": 1, "deadline": "2026-10-09", "quote": "Apply by October 9, 2026",
             "confidence": "high"},
            {"i": 2, "deadline": "2027-01-05", "quote": "Start date: 5 January 2027",
             "confidence": "high"},
        ])
        written, report, client = self._run([answer], rows)
        self.assertEqual(client.calls, 1)  # « c » relue sans appel
        by_id = dict(written)
        self.assertEqual(by_id["a"].status, "found")
        self.assertEqual(by_id["a"].deadline, "2026-10-09")
        self.assertEqual(by_id["b"].status, "rejected")
        self.assertEqual(by_id["c"].status, "none")
        self.assertEqual((report.found, report.rejected, report.no_signal, report.checked),
                         (1, 1, 1, 3))

    def test_failed_batch_writes_nothing_and_stops_after_consecutive_failures(self) -> None:
        rows = [_row("Apply by October 9, 2026", id=f"r{i}") for i in range(8)]
        written, report, client = self._run(["fail", "fail", "fail", "[]"], rows, max_failures=3)
        self.assertEqual(written, [])
        self.assertTrue(report.stopped_early)
        self.assertEqual(report.batches, 3)  # le 4e lot n'est jamais tenté
        self.assertEqual(report.checked, 0)

    def test_a_success_resets_the_failure_streak_and_missing_answers_are_none(self) -> None:
        rows = [_row("Apply by October 9, 2026", id=f"r{i}") for i in range(6)]
        written, report, _ = self._run(["fail", "[]", "fail"], rows, max_failures=2)
        self.assertFalse(report.stopped_early)
        # Lot 2 répond « [] » : les deux annonces sont relues, sans deadline.
        self.assertEqual([w[0] for w in written], ["r2", "r3"])
        self.assertTrue(all(v.status == "none" for _, v in written))
        self.assertEqual(report.failed_batches, 2)


if __name__ == "__main__":
    unittest.main()
