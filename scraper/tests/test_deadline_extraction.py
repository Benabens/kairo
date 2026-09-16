"""Deadline de candidature extraite des descriptions — jamais inventée."""

from __future__ import annotations

import unittest
from datetime import date

from backfill_deadlines import plan_backfill
from deadlines import extract_deadline, fill_missing_deadlines
from sources.base import RawOpportunity

TODAY = date(2026, 9, 17)


def _raw(**kw) -> RawOpportunity:
    base = dict(
        title="ML Intern", company="Acme", location="Paris", remote=False,
        url="https://acme.example/1", description=None, salary_min=None, salary_max=None,
        currency=None, source="indeed", posted_at="2026-09-10", kind="internship",
    )
    base.update(kw)
    return RawOpportunity(**base)


class ExplicitPhrasesTests(unittest.TestCase):
    """Formulations réellement rencontrées dans les annonces en base."""

    def check(self, text: str, expected: str | None, posted_at: str | None = "2026-09-10"):
        self.assertEqual(extract_deadline(text, posted_at=posted_at, today=TODAY), expected, text)

    def test_english_forms(self) -> None:
        self.check("* **Deadline to apply: September 30, 2026** * What you can expect",
                   "2026-09-30")
        self.check("the formal application deadline is September 20, 2026\\. Should you",
                   "2026-09-20")
        self.check("Application deadline – **Friday, 25th September 2026**  **To apply,**",
                   "2026-09-25")
        self.check("Please apply by July 24, 2026 Main Role", "2026-07-24", "2026-07-16")
        self.check("**Date Posted:** 16 July 2026 **Closing Date:** 16 August 2026 23:59 CET",
                   "2026-08-16", "2026-07-16")
        self.check("Please apply no later than 23 October 2026 upload the following",
                   "2026-10-23")
        self.check("**Applications Close:** Sunday 27th September 2026, 11:55pm AEST",
                   "2026-09-27")
        self.check("The anticipated application window is open until **February 26, 2027**, but",
                   "2027-02-26")
        self.check("Applications must be submitted no later than Sept 15, 2026\\. Eligibility",
                   "2026-09-15")
        self.check("Applications will close on **Friday, 11th September, 2026**. *At Canvas8",
                   "2026-09-11", "2026-09-02")
        self.check("**Application Closes:** Closes Sep 30, 2026 2026\\-09\\-01 You've",
                   "2026-09-30")
        self.check("Work Term Length: 4 months Application Deadline: October 2nd, 2026 The",
                   "2026-10-02")
        self.check("**Application Deadline:** Monday, October 5, 2026, at 9:30 AM PDT",
                   "2026-10-05")
        self.check("Application Deadline: October 02, 2026 Ready to Start", "2026-10-02")
        self.check("Application deadline is : 09/17/2026", "2026-09-17")
        self.check("Closing date: 2026-10-30 at 23:59", "2026-10-30")
        self.check("Deadline: 30th of October 2026", "2026-10-30")

    def test_french_and_other_languages(self) -> None:
        self.check("Date limite de candidature : mardi 6 octobre 2026 23:59 **Description",
                   "2026-10-06")
        self.check("Informations diverses : Date limite de candidature : **31 août 2026** Type",
                   "2026-08-31", "2026-07-20")
        self.check("Candidatures ouvertes jusqu'au 15 novembre 2026.", "2026-11-15")
        self.check("Clôture des candidatures le 3 déc. 2026", "2026-12-03")
        self.check("Merci de postuler avant le 01/11/2026.", "2026-11-01")
        self.check("* Sluitingsdatum: 12 augustus 2026 * Vragen over de functie?",
                   "2026-08-12", "2026-07-21")
        self.check("Bewerbungsfrist: 31.10.2026", "2026-10-31")

    def test_no_phrase_or_no_date_gives_nothing(self) -> None:
        self.check("Ability to manage multiple tasks and meet tight deadlines.", None)
        self.check("We recruit on a rolling basis, so although there is no application "
                   "deadline, the advert will close once all spaces have been filled.", None)
        self.check("Must be available to accept future full-time employment by July 2028.", None)
        self.check("Applications close 15 November.", None)  # pas d'année : pas deviné
        self.check("Start date: January 4, 2027. Length: 8 months.", None)
        self.check(None, None)
        self.check("", None)

    def test_date_must_stay_in_the_same_sentence(self) -> None:
        self.check("There is a strict application deadline. Start date: 5 January 2027.", None)
        self.check("Application deadline; start on 5 January 2027", None)
        self.check("Application deadline\nStart date: 5 January 2027", None)

    def test_ambiguous_numeric_dates_are_resolved_only_by_posting_date(self) -> None:
        # 8 décembre ou 12 août ? Les deux sont après la publication → on ne devine pas.
        self.check("**Closing Date:** 8/12/2026 (11:59pm UTC)", None, "2026-07-14")
        # 10 août est AVANT la publication du 8 septembre : seule lecture, 8 octobre.
        self.check("Application deadline is : 10/08/2026", "2026-10-08", "2026-09-08")
        self.check("Closing date: 5/5/2027", "2027-05-05")
        # Point = notation européenne, jamais ambiguë.
        self.check("Closing date: 08.12.2026", "2026-12-08", "2026-07-14")

    def test_implausible_dates_are_ignored(self) -> None:
        self.check("Application deadline: 1 January 2026", None, "2026-09-10")  # bien avant
        self.check("Application deadline: 1 January 2030", None, "2026-09-10")  # > 2 ans
        self.check("Closing date: 30 February 2026", None)  # date invalide
        # Sans date de publication : référence = aujourd'hui.
        self.check("Application deadline: 30 September 2026", "2026-09-30", None)
        self.check("Application deadline: 30 September 2025", None, None)

    def test_phrase_without_date_is_skipped_but_a_bad_date_stops(self) -> None:
        # Formule sans date : on regarde la suivante.
        self.check("Closing date for applications is above. Please apply no later than "
                   "12 October 2026.", "2026-10-12")
        # Formule suivie d'une non-date (« open until filled », « TBC ») : rien
        # à lire ici, et la date qui suit n'est pas une clôture.
        self.check("CLOSING DATE\n\nOpen until filled with review of resumes to begin on "
                   "or after September 22, 2026.", None)
        self.check("Deadline: TBC. Start date 12 October 2026.", None)
        self.check("Closing date: rolling. Interviews from 12 October 2026.", None)
        # Date incohérente ou ambiguë : le texte n'est pas fiable, on s'arrête.
        self.check("Application deadline: 1 January 2026. Apply by 20 October 2026.", None)

    def test_negation_only_counts_on_the_same_line(self) -> None:
        self.check("DBS Check: No \n\n Closing Date: 14/08/2026 at 23:00 \n\n Reference: 1",
                   "2026-08-14", "2026-07-14")
        self.check("Candidates: no closing date, we hire on a rolling basis.", None)


class FillMissingTests(unittest.TestCase):
    def test_fills_only_missing_non_event_rows(self) -> None:
        rows = [
            _raw(description="Application deadline: 30 September 2026"),
            _raw(description="Application deadline: 30 September 2026", deadline="2026-09-01"),
            _raw(description="Application deadline: 30 September 2026", kind="hackathon"),
            _raw(description="Application deadline: 30 September 2026", kind="conference"),
            _raw(description="Meet tight deadlines"),
            _raw(description=None),
        ]
        self.assertEqual(fill_missing_deadlines(rows, today=TODAY), 1)
        self.assertEqual(rows[0].deadline, "2026-09-30")
        self.assertEqual(rows[1].deadline, "2026-09-01")  # jamais écrasé
        self.assertIsNone(rows[2].deadline)  # événements : hors périmètre
        self.assertIsNone(rows[3].deadline)
        self.assertIsNone(rows[4].deadline)
        self.assertIsNone(rows[5].deadline)


class BackfillPlanTests(unittest.TestCase):
    def test_plan_groups_by_date_and_never_overwrites(self) -> None:
        rows = [
            {"id": "a", "kind": "internship", "source": "indeed", "posted_at": "2026-09-10",
             "scraped_at": "2026-09-11T06:00:00+00:00", "deadline": None,
             "description": "Application deadline: 30 September 2026"},
            {"id": "b", "kind": "job", "source": "indeed", "posted_at": None,
             "scraped_at": "2026-09-11T06:00:00+00:00", "deadline": None,
             "description": "Closing date: 30 September 2026"},
            {"id": "c", "kind": "internship", "source": "indeed", "posted_at": "2026-09-10",
             "scraped_at": "2026-09-11T06:00:00+00:00", "deadline": "2026-09-01",
             "description": "Application deadline: 30 September 2026"},
            {"id": "d", "kind": "hackathon", "source": "custom:mlh", "posted_at": None,
             "scraped_at": "2026-09-11T06:00:00+00:00", "deadline": None,
             "description": "Application deadline: 30 September 2026"},
            {"id": "e", "kind": "job", "source": "linkedin", "posted_at": "2026-09-10",
             "scraped_at": "2026-09-11T06:00:00+00:00", "deadline": None,
             "description": "meet deadlines"},
        ]
        groups, stats = plan_backfill(rows, today=TODAY)
        self.assertEqual(groups, {"2026-09-30": ["a", "b"]})
        self.assertEqual(stats["à remplir"], 2)
        self.assertEqual(stats["déjà renseignée"], 1)
        self.assertEqual(stats["événement (hors périmètre)"], 1)
        self.assertEqual(stats["sans date explicite (reste NULL)"], 1)


if __name__ == "__main__":
    unittest.main()
