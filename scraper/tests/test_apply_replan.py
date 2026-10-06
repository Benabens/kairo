"""« Candidater » — replanification SANS PERTE (incident du 01/10).

Le catalogue fusionne deux annonces Jane Street « Software Engineer » de Londres (même
titre, même lieu → même `dedupe_hash`) : le stage 8589868002 et le poste 4274814002. L'URL
de l'offre alterne d'un scan à l'autre. Le 01/10, `apply_plan.py --refresh` a re-déduit le
formulaire de l'URL du jour : autre formulaire, autres identifiants de questions, et les
réponses saisies par Ben (rapprochées par clé seulement) ont été remplacées par du vide.

Fixtures : les deux schémas réels de l'API publique Greenhouse.
"""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import apply_plan
from apply.planner import Planner, dossier_hash
from tests.fakes import FakeDb

FIXTURES = Path(__file__).parent / "fixtures"
JOB_POSTE, JOB_STAGE = "4274814002", "8589868002"
SCHEMAS = {
    job: json.loads((FIXTURES / f"greenhouse_janestreet_{job}.json").read_text(encoding="utf-8"))
    for job in (JOB_POSTE, JOB_STAGE)
}
URL = "https://www.janestreet.com/join-jane-street/apply/{job}?gh_jid={job}"
PROFILE = {
    "identity": {"first_name": "Test", "last_name": "Candidat", "email": "t@example.com"},
    "education": {"school": "EPFL", "degree": "Bachelor of Science", "field": "Physics"},
}
APP_ID, OPP_ID = "app-1", "opp-1"
# Les trois réponses de Ben perdues le 01/10 (libellés du formulaire).
HEAR, INTERVIEWED, MAJOR = (
    "How did you hear about us?",
    "Have you interviewed with Jane Street before?",
    "Major/Field of study",
)


def by_label(dossier: dict) -> dict[str, dict]:
    return {f["label"]: f for f in dossier["fields"]}


def answer(dossier: dict, label: str, value) -> None:
    """Ce que fait l'app quand Ben saisit une réponse (lib/dossier.ts `withBenValue`)."""
    f = by_label(dossier)[label]
    f.update(value=value, edited=True, flag=None, kind="choice" if f.get("options") else "known")


def opportunity(job: str) -> dict:
    return {
        "id": OPP_ID,
        "title": "Software Engineer",
        "company": "Jane Street",
        "location": "London, England, United Kingdom",
        "url": URL.format(job=job),
        "source": "ats:greenhouse:janestreet",
        "kind": "internship",
        "space": "internship",
        "fit_verdict": None,
        "fit_gaps": [],
    }


class ReplanKeepsBenAnswers(unittest.TestCase):
    def setUp(self) -> None:
        self.planner = Planner(PROFILE, {})
        self.fetched: list[str] = []

        def fetch(_token: str, job_id: str) -> dict:
            self.fetched.append(job_id)
            return SCHEMAS[job_id]

        patcher = mock.patch.object(apply_plan, "fetch_schema", fetch)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.logs: list[str] = []

    def validated_by_ben(self, job: str) -> dict:
        """Une candidature dont le dossier (formulaire `job`) est rempli et validé par Ben."""
        dossier = self.planner.build(SCHEMAS[job], token="janestreet", job_id=job)
        answer(dossier, HEAR, "Other...")
        answer(dossier, INTERVIEWED, "No")
        answer(dossier, MAJOR, "Electrical Engineering")
        dossier["hash"] = dossier_hash(dossier)
        return {
            "id": APP_ID,
            # La candidature de Ben : le planificateur n'en lit pas d'autre.
            "user_id": FakeDb.kairo_user_id,
            "opportunity_id": OPP_ID,
            "status": "saved",
            "apply_status": "approved",
            "dossier": dossier,
            "dossier_hash": dossier["hash"],
            "approved_at": "2026-09-30T20:00:00+00:00",
        }

    def replan(self, app: dict, *, catalogue_job: str) -> dict:
        opp = opportunity(catalogue_job)
        db = FakeDb({"application": [app], "my_opportunity": [opp]})
        apply_plan.plan_one(db, opp, planner=self.planner, force=False, log=self.logs.append)
        return db.store["application"][0]

    def test_the_catalogue_url_moved_to_another_posting_ben_answers_stay(self) -> None:
        # L'incident : dossier rempli sur le formulaire 4274814002, l'URL de l'offre pointe
        # désormais sur 8589868002 — rien de ce que Ben a saisi ne doit bouger.
        row = self.replan(self.validated_by_ben(JOB_POSTE), catalogue_job=JOB_STAGE)
        got = by_label(row["dossier"])
        self.assertEqual(
            [got[label]["value"] for label in (HEAR, INTERVIEWED, MAJOR)],
            ["Other...", "No", "Electrical Engineering"],
        )
        self.assertTrue(all(got[label].get("edited") for label in (HEAR, INTERVIEWED, MAJOR)))
        self.assertEqual(row["apply_status"], "approved")
        self.assertEqual(row["approved_at"], "2026-09-30T20:00:00+00:00")
        self.assertEqual(self.fetched, [JOB_POSTE])
        self.assertIn(JOB_STAGE, " ".join(self.logs))  # l'écart est dit, pas tu

    def rebuilt_on(self, job: str, previous: dict) -> dict:
        return self.planner.build(SCHEMAS[job], token="janestreet", job_id=job, previous=previous)

    def test_the_form_itself_changed_answers_follow_their_question(self) -> None:
        # Questions recréées (autres identifiants) : la réponse suit le LIBELLÉ de sa question.
        before = self.validated_by_ben(JOB_POSTE)["dossier"]
        got = by_label(self.rebuilt_on(JOB_STAGE, before))
        self.assertEqual(
            [got[label]["value"] for label in (HEAR, INTERVIEWED, MAJOR)],
            ["Other...", "No", "Electrical Engineering"],
        )
        self.assertTrue(all(got[label].get("edited") for label in (HEAR, INTERVIEWED, MAJOR)))
        self.assertTrue(got[HEAR]["key"].startswith("question_369"))  # clé du NOUVEAU formulaire

    def test_a_dry_run_made_on_another_form_says_nothing_about_this_one(self) -> None:
        # État de la prod au 01/10 : dossier du stage, rapport d'essai hérité du formulaire
        # du poste (clés question_122…). Reporté, il daterait un essai qui n'a jamais eu lieu.
        mine = self.planner.build(SCHEMAS[JOB_STAGE], token="janestreet", job_id=JOB_STAGE)
        own = {"at": "2026-09-30T10:00:00+00:00", "ok": True, "fields": {"first_name": {}}}
        self.assertEqual(self.rebuilt_on(JOB_STAGE, mine | {"runner": own})["runner"], own)
        foreign = {"at": "2026-09-28T19:53:34+00:00", "ok": False, "fields": {}}
        foreign["fields"] = {"first_name": {}, "question_12293077002": {"status": "no_option"}}
        self.assertNotIn("runner", self.rebuilt_on(JOB_STAGE, mine | {"runner": foreign}))

    def test_an_answer_whose_question_is_gone_is_kept_and_comes_back(self) -> None:
        only_there = "What is your off-cycle availability?"  # absente du formulaire du stage
        before = self.validated_by_ben(JOB_POSTE)["dossier"]
        answer(before, only_there, "January to June 2027")
        moved = self.rebuilt_on(JOB_STAGE, before)
        self.assertNotIn(only_there, by_label(moved))
        self.assertEqual(
            [(u["label"], u["value"]) for u in moved["unplaced"]],
            [(only_there, "January to June 2027")],
        )
        back = self.rebuilt_on(JOB_POSTE, moved)
        self.assertEqual(by_label(back)[only_there]["value"], "January to June 2027")
        self.assertTrue(by_label(back)[only_there]["edited"])
        self.assertNotIn("unplaced", back)

    def test_a_replan_that_changes_the_dossier_keeps_a_copy_of_the_previous_one(self) -> None:
        app = self.validated_by_ben(JOB_POSTE)
        before = json.loads(json.dumps(app["dossier"]))
        self.planner = Planner(PROFILE | {"identity": {"first_name": "Autre"}}, {})
        row = self.replan(app, catalogue_job=JOB_POSTE)
        self.assertEqual(by_label(row["dossier"])["First Name"]["value"], "Autre")
        copy = row["dossier_previous"]
        self.assertEqual(copy["dossier"], before)
        self.assertEqual(copy["apply_status"], "approved")
        self.assertEqual(copy["dossier_hash"], before["hash"])
        self.assertEqual(copy["approved_at"], "2026-09-30T20:00:00+00:00")
        self.assertRegex(copy["replaced_at"], r"^\d{4}-\d\d-\d\dT")

    def test_a_replan_that_changes_nothing_leaves_the_last_copy_alone(self) -> None:
        app = self.validated_by_ben(JOB_POSTE) | {"dossier_previous": {"dossier": "plus ancien"}}
        row = self.replan(app, catalogue_job=JOB_POSTE)
        self.assertEqual(row["dossier_previous"], {"dossier": "plus ancien"})
        self.assertEqual(row["apply_status"], "approved")

    def test_without_the_backup_column_the_copy_goes_to_a_local_file(self) -> None:
        # Migration 027 pas encore appliquée : la copie n'est pas perdue pour autant.
        app = self.validated_by_ben(JOB_POSTE)
        before = json.loads(json.dumps(app["dossier"]))
        self.planner = Planner(PROFILE | {"identity": {"first_name": "Autre"}}, {})
        opp = opportunity(JOB_POSTE)
        db = FakeDb(
            {"application": [app], "my_opportunity": [opp]}, missing_columns={"dossier_previous"}
        )
        with (
            tempfile.TemporaryDirectory() as tmp,
            mock.patch.object(apply_plan, "BACKUPS", Path(tmp)),
        ):
            apply_plan.plan_one(db, opp, planner=self.planner, force=False, log=self.logs.append)
            saved = [json.loads(p.read_text(encoding="utf-8")) for p in Path(tmp).glob("*.json")]
        self.assertEqual([s["dossier"] for s in saved], [before])
        row = db.store["application"][0]
        self.assertEqual(by_label(row["dossier"])["First Name"]["value"], "Autre")
        self.assertNotIn("dossier_previous", row)

    def test_a_validated_dossier_sent_back_to_validation_says_so_in_the_timeline(self) -> None:
        # Sinon la fiche passe de « validé » à « à valider » sans dire pourquoi (01/10).
        app = self.validated_by_ben(JOB_POSTE)
        self.planner = Planner(PROFILE | {"identity": {"first_name": "Autre"}}, {})
        opp = opportunity(JOB_POSTE)
        db = FakeDb({"application": [app], "my_opportunity": [opp]})
        apply_plan.plan_one(db, opp, planner=self.planner, force=False, log=self.logs.append)
        events = db.store["application_event"]
        self.assertEqual(
            [(e["application_id"], e["step"], e["source"]) for e in events],
            [(APP_ID, "prep_drafted", "runner")],  # le profil de test laisse des requis vides
        )
        self.assertIn("re-préparé", events[0]["note"])
        self.assertEqual(db.store["application"][0]["apply_status"], "drafted")
        self.assertEqual(db.store["application"][0]["current_step"], "prep_drafted")

    def test_a_replan_that_keeps_the_validation_adds_nothing_to_the_timeline(self) -> None:
        opp = opportunity(JOB_POSTE)
        db = FakeDb({"application": [self.validated_by_ben(JOB_POSTE)], "my_opportunity": [opp]})
        apply_plan.plan_one(db, opp, planner=self.planner, force=False, log=self.logs.append)
        self.assertNotIn("application_event", db.store)

    def test_an_unreachable_form_leaves_the_dossier_untouched(self) -> None:
        app = self.validated_by_ben(JOB_POSTE)
        before = json.loads(json.dumps(app))
        opp = opportunity(JOB_POSTE)
        db = FakeDb({"application": [app], "my_opportunity": [opp]})
        with mock.patch.object(apply_plan, "fetch_schema", side_effect=OSError("404")):
            got = apply_plan.plan_one(
                db, opp, planner=self.planner, force=False, log=self.logs.append
            )
        self.assertEqual(got, "unreachable")
        self.assertEqual(db.store["application"][0], before)

    def test_the_planner_never_touches_the_application_of_another_account(self) -> None:
        # service_role voit toutes les candidatures : le dossier d'un autre compte, sur la même
        # offre, ne doit être ni relu ni réécrit avec le profil local de Ben.
        theirs = self.validated_by_ben(JOB_POSTE) | {"id": "app-other", "user_id": "user-other"}
        before = json.loads(json.dumps(theirs))
        opp = opportunity(JOB_POSTE)
        db = FakeDb({"application": [theirs], "my_opportunity": [opp]})
        self.planner = Planner(PROFILE | {"identity": {"first_name": "Autre"}}, {})
        apply_plan.plan_one(db, opp, planner=self.planner, force=True, log=self.logs.append)
        self.assertEqual(db.store["application"][0], before)
        mine = [a for a in db.store["application"] if a["id"] != "app-other"]
        self.assertEqual([a["user_id"] for a in mine], [FakeDb.kairo_user_id])
        self.assertFalse(apply_plan.restore_previous(db, "app-other", log=self.logs.append))

    def test_the_previous_dossier_can_be_put_back_and_the_swap_undone(self) -> None:
        app = self.validated_by_ben(JOB_POSTE)
        validated = json.loads(json.dumps(app["dossier"]))
        self.planner = Planner(PROFILE | {"identity": {"first_name": "Autre"}}, {})
        row = self.replan(app, catalogue_job=JOB_POSTE)
        replanned = json.loads(json.dumps(row["dossier"]))
        db = FakeDb({"application": [row]})
        self.assertTrue(apply_plan.restore_previous(db, APP_ID, log=self.logs.append))
        self.assertEqual(row["dossier"], validated)
        self.assertEqual(row["apply_status"], "approved")
        self.assertEqual(row["dossier_hash"], validated["hash"])
        self.assertEqual(row["dossier_previous"]["dossier"], replanned)
        self.assertFalse(apply_plan.restore_previous(FakeDb({"application": []}), "x", log=print))

    def test_a_dry_run_report_does_not_overwrite_an_answer_ben_fixed_meanwhile(self) -> None:
        # L'essai dure une minute : il écrivait le dossier lu AU DÉPART, rapport en plus.
        import apply_runner

        app = self.validated_by_ben(JOB_POSTE)
        read_at_start = json.loads(json.dumps(app))
        answer(app["dossier"], MAJOR, "Mathematics")  # Ben corrige dans l'app pendant l'essai
        db = FakeDb({"application": [app]})
        apply_runner.save_report(db, read_at_start, {"at": "2026-10-01T12:00:00+00:00", "ok": True})
        saved = db.store["application"][0]["dossier"]
        self.assertEqual(by_label(saved)[MAJOR]["value"], "Mathematics")
        self.assertEqual(saved["runner"]["ok"], True)

    def test_nothing_ben_typed_ever_disappears(self) -> None:
        # Invariant : après un aller-retour entre les deux formulaires, chaque réponse de Ben
        # est dans un champ ou dans `unplaced` — jamais remplacée par du vide.
        for start, other in ((JOB_POSTE, JOB_STAGE), (JOB_STAGE, JOB_POSTE)):
            first = self.planner.build(SCHEMAS[start], token="janestreet", job_id=start)
            mine = {}
            for f in first["fields"]:
                if f["kind"] in ("unknown", "known", "choice") and f["type"] != "input_file":
                    many = f["type"] == "multi_value_multi_select"
                    mine[f["label"]] = [f"ben {f['key']}"] if many else f"ben {f['key']}"
                    answer(first, f["label"], mine[f["label"]])
            for dossier in (
                self.rebuilt_on(other, first),
                self.rebuilt_on(start, self.rebuilt_on(other, first)),
            ):
                kept = {f["label"]: f["value"] for f in dossier["fields"] if f.get("edited")}
                kept |= {u["label"]: u["value"] for u in dossier.get("unplaced", [])}
                self.assertEqual(kept, mine, f"{start} → {other}")


if __name__ == "__main__":
    unittest.main()
