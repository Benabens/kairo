"""« Candidater » — les 12 stages Pinterest 2027 (brief du 05/10/2026).

Fixtures : les 12 schémas RÉELS de l'API publique Greenhouse (board `pinterest`, relevés le
05/10, texte de l'annonce retiré). Le planificateur doit y répondre comme Ben l'a décidé :
droit au travail et sponsoring PAR PAYS du poste, pays de résidence, inscription en cours,
diplôme obtenu « d'ici juin 20XX » déduit de l'année de fin du bachelor — jamais de master
ni de doctorat inventé —, présence au bureau ; le terme du stage, le type d'ingénierie et
la disponibilité restent à choisir par Ben.
"""

from __future__ import annotations

import json
import unittest
from pathlib import Path

from apply.planner import Planner, dossier_hash, is_closed_sensitive, job_country, status_for

FIXTURES = Path(__file__).parent / "fixtures" / "pinterest"
SCHEMAS = {
    p.stem: json.loads(p.read_text(encoding="utf-8")) for p in sorted(FIXTURES.glob("*.json"))
}
# Pays du poste de chaque annonce (ISO-2), tel que le dit `location.name`.
COUNTRY = {
    "8138080": "CA", "8214757": "CH", "8138097": "US", "8138090": "US", "8140169": "US",
    "8140140": "US", "8138034": "IE", "8138039": "CA", "8214745": "CH", "7838577": "US",
    "8140210": "US", "8140217": "US",
}  # fmt: skip
SUPPORT = "Work permit / visa sponsorship for the internship period"
PROGRAM = (
    "I am currently a BSc student in Communication Systems at EPFL (Lausanne); "
    "I plan to start an MSc in Computer Science / Data Science in 2028."
)
PROFILE = {
    "identity": {
        "first_name": "Test",
        "last_name": "Candidat",
        "email": "t@example.com",
        "phone": "+33 7 00 00 00 00",
        "city": "Lausanne",
        "country": "CH",
    },
    "education": {
        "school": "EPFL",
        "degree": "Bachelor of Science",
        "field": "Communication Systems",
        "start_year": 2024,
        "graduation_year": 2028,
    },
    "work_authorization": {
        "CH": {"authorized": "yes", "sponsorship_required": "no"},
        "EU": {"authorized": "yes", "sponsorship_required": "no"},
        "CA": {"authorized": "no", "sponsorship_required": "yes"},
        "US": {"authorized": "no", "sponsorship_required": "yes"},
        "sponsorship_support": SUPPORT,
    },
    "availability": {"earliest_start": "2027-02", "relocation": "yes", "onsite": "yes"},
    "eeo": {
        "gender": "Decline to self-identify",
        "race": "Decline to self-identify",
        "veteran": "I don't wish to answer",
    },
}
BANK = {"degree_program": {"title": "degree_program", "text": PROGRAM, "sources": ["ben"]}}
RESERVED = {"8138080", "8214757", "8138097", "8138090", "8140169", "8140140", "8140217"}


def build(job_id: str, profile: dict = PROFILE) -> dict:
    return Planner(profile, BANK).build(SCHEMAS[job_id], token="pinterest", job_id=job_id)


def field(dossier: dict, start: str) -> dict:
    hits = [f for f in dossier["fields"] if f["label"].startswith(start)]
    assert len(hits) == 1, (start, [f["label"] for f in hits])
    return hits[0]


class CountryOfTheRoleTests(unittest.TestCase):
    def test_the_twelve_real_forms_are_the_fixtures(self) -> None:
        self.assertEqual(set(SCHEMAS), set(COUNTRY))
        for job_id, schema in SCHEMAS.items():
            self.assertEqual(job_country({"location": schema["location"]["name"]}), COUNTRY[job_id])

    def test_work_authorization_follows_the_country_of_the_role(self) -> None:
        expected = {
            "CH": ("Yes", "No"),
            "IE": ("Yes", "No"),
            "CA": ("No", "Yes"),
            "US": ("No", "Yes"),
        }
        for job_id, country in COUNTRY.items():
            with self.subTest(job=job_id, country=country):
                d = build(job_id)
                auth = field(d, "Are you legally authorized to work in the country")
                spons = field(d, "Will you now or in the future require employer sponsorship")
                self.assertEqual((auth["value"], spons["value"]), expected[country])
                self.assertTrue(is_closed_sensitive(auth) and is_closed_sensitive(spons))
                self.assertTrue(auth["answered"] and spons["answered"])
                # L'Irlande n'a pas d'entrée propre : celle de l'UE (dont elle est membre).
                where = "EU" if country == "IE" else country
                self.assertEqual(auth["profile_key"], f"work_authorization.{where}.authorized")

    def test_an_unknown_country_is_never_guessed(self) -> None:
        profile = {**PROFILE, "work_authorization": {"US": PROFILE["work_authorization"]["US"]}}
        auth = field(build("8214745", profile), "Are you legally authorized to work")
        self.assertEqual((auth["value"], auth["answered"]), ("", False))

    def test_the_support_text_stays_out_of_the_dossier(self) -> None:
        for job_id, country in COUNTRY.items():
            with self.subTest(job=job_id):
                d = build(job_id)
                f = field(d, "If you do require employee sponsorship")
                self.assertEqual(f["kind"], "sensitive")
                self.assertFalse(is_closed_sensitive(f))  # question ouverte : hors base
                self.assertNotIn(SUPPORT, json.dumps(d))
                # Rien à saisir quand aucun sponsoring n'est demandé (Suisse, Irlande) : sans objet.
                self.assertEqual(f["answered"], country in ("CA", "US"))
                self.assertEqual(f["flag"], "sensitive" if country in ("CA", "US") else "optionnel")
                self.assertEqual(f["profile_key"], "work_authorization.sponsorship_support")


class ResidenceTests(unittest.TestCase):
    def test_country_of_residence_is_the_profile_country(self) -> None:
        for job_id in ("8138034", "8138039", "8138080", "8214745", "8214757"):
            f = field(build(job_id), "Please select your country of residence")
            self.assertEqual((f["value"], f["kind"]), ("Switzerland", "choice"))

    def test_us_state_for_someone_who_lives_abroad(self) -> None:
        for job_id in ("7838577", "8138090", "8138097", "8140140", "8140169", "8140210", "8140217"):
            f = field(build(job_id), "What U.S State do you currently reside in?")
            self.assertEqual(f["value"], "N/A - I do not reside in the above states")

    def test_city_for_the_location_search(self) -> None:
        f = field(build("8214745"), "Location")
        self.assertEqual(f["value"], "Lausanne")


class DegreeTests(unittest.TestCase):
    """Bachelor en 2028 : « d'ici juin 2029 » oui ; master / doctorat jamais inventés."""

    OBTAIN = "By June 2029, will you have obtained, or do you expect to obtain, "
    CASES = (
        ("7838577", "By June 2029, will you obtain a Bachelor", "Yes"),
        ("8214745", OBTAIN + "a Bachelor", "Yes"),
        ("8140210", "By June 2029, will you have your Bachelor", "Yes"),
        ("7838577", "Are you currently pursuing a Bachelor's or Master's degree?", "Bachelor's"),
        ("8214757", OBTAIN + "a Master", "No"),
        ("8138080", OBTAIN + "a Master", "No"),
        ("8138090", "Are you currently pursuing a Masters Degree?", "No"),
        ("8138097", "Are you currently pursuing a Masters degree?", "No"),
        ("8140140", "Are you currently pursuing a PhD Degree?", "No"),
        ("8140140", "By June 2030, will you have your PhD Degree", "No"),
        ("8140169", "By June 2030, will you have your PhD Degree", "No"),
        ("8140217", "By June 2029, will you have your PhD Degree", "No"),
    )  # fmt: skip

    def test_degree_questions(self) -> None:
        for job_id, start, expected in self.CASES:
            with self.subTest(job=job_id, question=start):
                f = field(build(job_id), start)
                self.assertEqual(f["value"], expected)
                self.assertEqual(f["kind"], "choice")

    def test_a_master_two_years_after_the_bachelor_is_for_ben_to_say(self) -> None:
        for job_id in ("8138090", "8138097"):
            f = field(build(job_id), "By June 2030, will you have your Masters Degree")
            self.assertEqual((f["value"], f["flag"]), ("", "a_remplir"))

    def test_without_a_graduation_year_nothing_is_answered(self) -> None:
        profile = {**PROFILE, "education": {"school": "EPFL", "degree": "Bachelor of Science"}}
        f = field(build("7838577", profile), "By June 2029, will you obtain a Bachelor")
        self.assertEqual(f["value"], "")

    def test_enrolled(self) -> None:
        for job_id in SCHEMAS:
            f = field(build(job_id), "This role applies only to students currently enrolled")
            self.assertEqual(f["value"], "Yes")

    def test_the_program_description_is_the_honest_draft_to_validate(self) -> None:
        for job_id in ("8138080", "8214757", "8138090", "8140140", "8140169"):
            f = field(build(job_id), "In 1–2 sentences, please describe your")
            self.assertEqual(
                (f["value"], f["kind"], f["flag"]), (PROGRAM, "free_text", "a_valider")
            )

    def test_reserved_for_graduate_students_is_said_in_the_dossier(self) -> None:
        for job_id in SCHEMAS:
            with self.subTest(job=job_id):
                reasons = " ".join(build(job_id)["eligibility"]["reasons"])
                self.assertEqual("réservée master / doctorat" in reasons, job_id in RESERVED)


class OtherAnswersTests(unittest.TestCase):
    def test_in_office_attendance(self) -> None:
        for job_id, start in (
            ("8214745", "This role is hybrid and requires some in-office attendance"),
            ("7838577", "Our internship roles may be remote or hybrid"),
            ("8140210", "Our internship roles may be remote or hybrid"),
        ):
            self.assertEqual(field(build(job_id), start)["value"], "Yes")

    def test_what_ben_chooses_himself_stays_empty(self) -> None:
        for job_id, start in (
            ("8214745", "What type of engineering are you primarily interested in?"),
            ("8214745", "Please confirm your availability for the internship program"),
            ("8138039", "For which internship term should we consider your application?"),
            ("8138080", "Please select the one internship term"),
            ("7838577", "What is your preferred office location?"),
            ("7838577", "The start date for this role falls in 2027"),
        ):
            with self.subTest(job=job_id, question=start):
                f = field(build(job_id), start)
                self.assertEqual((f["value"], f["kind"], f["flag"]), ("", "unknown", "a_remplir"))
        self.assertEqual(status_for(build("8214745")), "drafted")

    def test_declining_picks_the_form_own_way_to_decline(self) -> None:
        d = build("7838577")
        self.assertEqual(field(d, "Gender")["value"], "I don't wish to answer")
        self.assertEqual(field(d, "Race/Ethnicity")["value"], "I don't wish to answer")
        self.assertEqual(field(d, "Veteran Status")["value"], "I don't wish to answer")

    def test_a_real_eeo_answer_is_only_an_exact_option(self) -> None:
        profile = {**PROFILE, "eeo": {"gender": "Male", "race": "Martian"}}
        d = build("7838577", profile)
        self.assertEqual(field(d, "Gender")["value"], "Male")
        self.assertEqual(field(d, "Race/Ethnicity")["value"], "")


class HandWrittenAnswersTests(unittest.TestCase):
    """Le 05/10, des réponses ont été écrites dans 9 dossiers sans passer par la fiche : pas de
    marque « saisi par Ben ». Une re-préparation les aurait remplacées par du vide. Une réponse
    posée sur un champ que le planificateur laissait VIDE vient forcément de quelqu'un : elle
    est gardée, quelle que soit la façon dont elle a été écrite."""

    TYPE = "What type of engineering are you primarily interested in?"

    def written_outside_the_app(self) -> dict:
        d = build("8214745")
        f = field(d, self.TYPE)
        self.assertEqual((f["kind"], f["value"]), ("unknown", ""))
        f.update(value="Backend", flag=None)  # ni `edited`, ni changement de `kind`
        return d

    def test_a_replan_keeps_it(self) -> None:
        previous = self.written_outside_the_app()
        again = Planner(PROFILE, BANK).build(
            SCHEMAS["8214745"], token="pinterest", job_id="8214745", previous=previous
        )
        f = field(again, self.TYPE)
        self.assertEqual(f["value"], "Backend")
        self.assertTrue(f["edited"])  # désormais protégée comme toute réponse de Ben
        # Aucune valeur n'a bougé : l'empreinte validée reste la bonne.
        self.assertEqual(again["hash"], dossier_hash(previous))

    def test_it_is_never_dropped_when_its_question_disappears(self) -> None:
        previous = self.written_outside_the_app()
        other = Planner(PROFILE, BANK).build(
            SCHEMAS["8138034"], token="pinterest", job_id="8214745", previous=previous
        )
        kept = {f["label"]: f["value"] for f in other["fields"] if f.get("edited")}
        kept |= {u["label"]: u["value"] for u in other.get("unplaced", [])}
        self.assertEqual(kept.get(self.TYPE), "Backend")

    def test_a_value_the_planner_wrote_itself_still_follows_the_profile(self) -> None:
        # Une valeur tirée du profil n'est pas « collante » : le profil change, elle suit.
        previous = build("8214745")
        moved = {**PROFILE, "identity": {**PROFILE["identity"], "city": "Zurich"}}
        again = Planner(moved, BANK).build(
            SCHEMAS["8214745"], token="pinterest", job_id="8214745", previous=previous
        )
        self.assertEqual(field(again, "Location")["value"], "Zurich")


if __name__ == "__main__":
    unittest.main()
