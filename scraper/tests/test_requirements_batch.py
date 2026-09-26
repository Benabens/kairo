"""requirements.py par LOTS de 5 annonces (chantier LLM, point 3).

Un appel = plusieurs annonces, réponse indexée par id, validation STRICTE (ids attendus
= ids reçus) : un élément manquant ou invalide est relancé SEUL ; un id en trop est
ignoré ; un JSON cassé relance chaque annonce seule. La règle « ne jamais inventer »
(citations vérifiées par `validate`) et le format en base sont inchangés."""

from __future__ import annotations

import json
import unittest
from datetime import date

import fit
from requirements import (
    REQUIREMENTS_SCHEMA,
    build_batch_prompt,
    build_prompt,
    check_rows,
    parse_batch_response,
)
from scoring import llm

TODAY = date(2026, 9, 17)
ME = fit.load_me()

TEXT = "We are looking for a student currently enrolled in a Master's program. Duration: 6 months."


def _row(i: int) -> dict:
    return {
        "id": f"id-{i}",
        "title": f"Intern {i}",
        "company": "Acme",
        "kind": "internship",
        "deadline": "2026-10-01",
        "description": TEXT,
    }


def _item(i: int) -> dict:
    return {
        "id": f"id-{i}",
        "study_level": {"min": "msc", "quote": "currently enrolled in a Master's program"},
        "documents": [],
    }


def _items(*ids: int) -> str:
    return json.dumps({"items": [_item(i) for i in ids]})


class _ScriptedClient(llm.LLMClient):
    """`script[k]` = texte de la k-ième réponse ('fail' = exception). Journalise les prompts."""

    mode = "scripté"

    def __init__(self, script: list[str]) -> None:
        super().__init__("test", failure_mode="none")
        self.script = script
        self.prompts: list[str] = []

    def _complete(self, system, user, max_out):  # type: ignore[override]
        self.prompts.append(user)
        k = len(self.prompts) - 1
        outcome = self.script[k] if k < len(self.script) else "{}"
        if outcome == "fail":
            raise RuntimeError("claude exit 1")
        return outcome, 0.0, 10, 5


def _run(script: list[str], rows: list[dict], **kw):
    written: list[str] = []
    client = _ScriptedClient(script)
    report = check_rows(
        rows,
        client,
        lambda row, req, verdict, _d: written.append(row["id"]),
        me=ME,
        today=TODAY,
        log=lambda _m: None,
        **kw,
    )
    return written, report, client


class PromptTests(unittest.TestCase):
    def test_batch_prompt_lists_every_announcement_with_its_id(self) -> None:
        rows = [_row(1), _row(2)]
        system, user = build_batch_prompt(rows, [TEXT, TEXT])
        self.assertIn("ne JAMAIS inventer", system)
        self.assertIn('"items"', system)
        self.assertIn("id-1", user)
        self.assertIn("id-2", user)
        self.assertLess(user.index("id-1"), user.index("id-2"))

    def test_single_prompt_is_a_batch_of_one(self) -> None:
        self.assertEqual(build_prompt(_row(1), TEXT), build_batch_prompt([_row(1)], [TEXT]))

    def test_schema_is_an_object_of_items_with_ids(self) -> None:
        self.assertEqual(REQUIREMENTS_SCHEMA["type"], "object")
        item = REQUIREMENTS_SCHEMA["properties"]["items"]["items"]
        self.assertIn("id", item["required"])
        self.assertIn("degree_country", item["properties"])


class ParseTests(unittest.TestCase):
    def test_indexed_by_id_and_strict_about_ids(self) -> None:
        by_id, problems = parse_batch_response(_items(1, 2), ["id-1", "id-2"])
        self.assertEqual(set(by_id), {"id-1", "id-2"})
        self.assertEqual(problems, [])

    def test_missing_ids_are_reported(self) -> None:
        by_id, problems = parse_batch_response(_items(1), ["id-1", "id-2"])
        self.assertEqual(set(by_id), {"id-1"})
        self.assertTrue(any("id-2" in p and "manquant" in p for p in problems))

    def test_unexpected_ids_are_dropped(self) -> None:
        by_id, problems = parse_batch_response(_items(1, 9), ["id-1"])
        self.assertEqual(set(by_id), {"id-1"})
        self.assertTrue(any("id-9" in p and "inattendu" in p for p in problems))

    def test_non_object_items_and_duplicates(self) -> None:
        text = json.dumps({"items": [_item(1), "oops", _item(1)]})
        by_id, problems = parse_batch_response(text, ["id-1"])
        self.assertEqual(list(by_id), ["id-1"])
        self.assertTrue(problems)

    def test_bare_object_is_accepted_for_a_lot_of_one(self) -> None:
        obj = {k: v for k, v in _item(1).items() if k != "id"}
        by_id, problems = parse_batch_response(json.dumps(obj), ["id-1"])
        self.assertEqual(set(by_id), {"id-1"})
        self.assertEqual(problems, [])

    def test_broken_json_raises(self) -> None:
        with self.assertRaises(ValueError):
            parse_batch_response("pas du json", ["id-1"])

    def test_structured_object_is_accepted_directly(self) -> None:
        by_id, _ = parse_batch_response({"items": [_item(1)]}, ["id-1"])
        self.assertEqual(set(by_id), {"id-1"})


class LoopTests(unittest.TestCase):
    def test_full_batch_writes_every_row_in_one_call(self) -> None:
        written, report, client = _run([_items(1, 2, 3)], [_row(1), _row(2), _row(3)], batch_size=5)
        self.assertEqual(sorted(written), ["id-1", "id-2", "id-3"])
        self.assertEqual(len(client.prompts), 1)
        self.assertEqual(report.checked, 3)
        self.assertEqual(report.failed, 0)

    def test_partial_response_retries_the_missing_one_alone(self) -> None:
        script = [_items(1, 3), _items(2)]
        written, report, client = _run(script, [_row(1), _row(2), _row(3)], batch_size=5)
        self.assertEqual(sorted(written), ["id-1", "id-2", "id-3"])
        self.assertEqual(len(client.prompts), 2)
        self.assertIn("id-2", client.prompts[1])
        self.assertNotIn("id-1", client.prompts[1])  # relancé SEUL
        self.assertEqual(report.retried_alone, 1)

    def test_unexpected_id_is_ignored_and_expected_ones_written(self) -> None:
        script = [_items(1, 9)]
        written, report, client = _run(script, [_row(1)], batch_size=5)
        self.assertEqual(written, ["id-1"])
        self.assertEqual(len(client.prompts), 1)

    def test_broken_json_retries_each_announcement_alone(self) -> None:
        script = ["<html>erreur</html>", _items(1), "fail"]
        written, report, client = _run(script, [_row(1), _row(2)], batch_size=5, max_failures=5)
        self.assertEqual(written, ["id-1"])  # id-2 : relance seule en échec → non marquée
        self.assertEqual(len(client.prompts), 3)
        self.assertEqual(report.failed, 1)
        self.assertEqual(report.retried_alone, 2)

    def test_consecutive_failures_stop_the_run(self) -> None:
        script = ["fail", "fail"]
        rows = [_row(i) for i in range(1, 12)]
        written, report, _c = _run(script, rows, batch_size=5, max_failures=2)
        self.assertEqual(written, [])
        self.assertTrue(report.stopped_early)

    def test_batch_size_one_is_the_old_behaviour(self) -> None:
        obj = {k: v for k, v in _item(1).items() if k != "id"}
        script = [json.dumps(obj), json.dumps(obj)]
        written, report, client = _run(script, [_row(1), _row(2)], batch_size=1)
        self.assertEqual(sorted(written), ["id-1", "id-2"])
        self.assertEqual(len(client.prompts), 2)

    def test_schema_is_passed_to_structured_backends(self) -> None:
        from scoring.backends import Completion

        seen: list[dict | None] = []

        class Probe:
            name, real, billed, mode = "probe", False, False, "sonde"

            def complete(self, system, user, max_out, schema=None):
                seen.append(schema)
                return Completion(text="", structured={"items": [_item(1)]})

        client = llm.LLMClient("m", failure_mode="none", backend=Probe())
        written: list[str] = []
        check_rows(
            [_row(1)], client, lambda row, *_a: written.append(row["id"]),
            me=ME, today=TODAY, log=lambda _m: None,
        )
        self.assertEqual(written, ["id-1"])
        self.assertEqual(seen, [REQUIREMENTS_SCHEMA])


if __name__ == "__main__":
    unittest.main()
