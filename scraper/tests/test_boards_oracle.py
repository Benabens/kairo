"""Connecteur Oracle Recruiting Cloud, contre les réponses enregistrées de JPMorganChase."""

from __future__ import annotations

import unittest

import httpx

from sources.boards import oracle
from sources.boards.core import BoardTarget, collect, is_student
from tests.boards_fixtures import load_json, replay

SEASONAL = "selectedCategoriesFacet=300000086144116"  # Job category : Seasonal Employee
PROGRAMS = "selectedTitlesFacet=PAA"  # Job family : Program Analysts & Associate
JPMC = BoardTarget(
    provider="oracle",
    name="JPMorganChase",
    slug="jpmc/CX_1001",
    params={
        "host": "jpmc.fa.oraclecloud.com",
        "site": "CX_1001",
        "student_facets": [SEASONAL],
        "facets": [PROGRAMS],
    },
)
JPMC_PLAIN = BoardTarget(
    provider="oracle",
    name="JPMorganChase",
    slug="jpmc/CX_1001",
    params={"host": "jpmc.fa.oraclecloud.com", "site": "CX_1001"},
)
EMPTY = {"items": [{"TotalJobsCount": 0, "requisitionList": []}]}


def finder(request: httpx.Request) -> dict[str, str]:
    """`finder=findReqs;siteNumber=CX_1001,limit=200,…` -> {siteNumber: CX_1001, …}."""
    _, _, rest = request.url.params["finder"].partition(";")
    return dict(part.split("=", 1) for part in rest.split(",") if "=" in part)


def jpmc(request: httpx.Request) -> httpx.Response | None:
    if request.url.host != "jpmc.fa.oraclecloud.com":
        return None
    path = request.url.path
    if path.endswith("/recruitingCEJobRequisitions"):
        asked = finder(request)
        if asked.get("offset") != "0":  # une page enregistrée par filtre
            return httpx.Response(200, json=EMPTY)
        if asked.get("selectedCategoriesFacet") == "300000086144116":
            return httpx.Response(200, json=load_json("oracle/jpmc_reqs_seasonal_0.json"))
        if asked.get("selectedTitlesFacet") == "PAA":
            return httpx.Response(200, json=load_json("oracle/jpmc_reqs_paa_0.json"))
        return httpx.Response(200, json=EMPTY)
    if path.endswith("/recruitingCEJobRequisitionDetails"):
        return httpx.Response(200, json=load_json("oracle/jpmc_req_210765547.json"))
    return None


class OracleListingTests(unittest.TestCase):
    def test_facettes_du_registre(self) -> None:
        http, _ = replay(jpmc)
        stubs = oracle.listing(http, JPMC)

        self.assertEqual(len(stubs), 16)
        seasonal = [stub for stub in stubs if stub.student]
        self.assertEqual(len(seasonal), 8)  # « Seasonal Employee » : tout y est étudiant
        intern = seasonal[0]
        self.assertTrue(intern.title.endswith("Summer Internship"))
        self.assertEqual(
            intern.url,
            f"https://jpmc.fa.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1001/job/{intern.id}",
        )
        self.assertRegex(intern.posted_at, r"^2026-\d\d-\d\d$")

    def test_la_famille_programmes_reste_filtree_par_titre(self) -> None:
        """« Program Analysts & Associate » mêle premiers postes et postes confirmés."""
        http, _ = replay(jpmc)
        errors: list[str] = []
        offers = collect(oracle, http, JPMC, wanted=is_student, errors=errors)
        titles = {stub.title for stub in oracle.listing(http, JPMC) if not stub.student}

        self.assertIn("CCB Risk Modeling Senior Associate - Fraud Prevention", titles)
        self.assertEqual(len(offers), 9)  # 8 saisonniers + « 2027 Operations Analyst Program »
        self.assertEqual(errors, [])

    def test_sans_facette_recherche_par_mots(self) -> None:
        http, seen = replay(jpmc)
        oracle.listing(http, JPMC_PLAIN)
        keywords = [finder(r).get("keyword") for r in seen]
        self.assertIn('"intern"', keywords)
        self.assertIn('"graduate"', keywords)


class OracleDetailTests(unittest.TestCase):
    def test_annonce_complete_avec_date_limite(self) -> None:
        http, _ = replay(jpmc)
        stub = oracle.Stub(
            id="210765547",
            title="2027 Internal Audit Analyst Program - Summer Intern Opportunity",
            location="Jersey City, NJ, United States",
            url="https://jpmc.fa.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1001/job/210765547",
        )
        offer = oracle.detail(http, JPMC, stub)

        self.assertEqual(offer.company, "JPMorganChase")
        self.assertEqual(offer.location, "Jersey City, NJ, United States")
        self.assertEqual(offer.posted_at, "2026-07-08")
        self.assertEqual(offer.deadline, "2026-10-31")  # la date de fin de publication
        self.assertEqual(offer.kind, "internship")
        self.assertEqual(offer.source, "ats:oracle:jpmc/CX_1001")
        self.assertIn("evaluating the effectiveness of controls", offer.description)
        # Les autres lieux du poste restent lisibles.
        self.assertIn("Aussi : ", offer.description)
        self.assertIn("Plano, TX, United States", offer.description)


class OracleDetectTests(unittest.TestCase):
    def test_url_d_annonce(self) -> None:
        found = oracle.detect(
            "https://jpmc.fa.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1001"
            "/job/210765547/?utm_medium=jobshare",
            "",
        )
        self.assertEqual(found, {
            "slug": "jpmc/CX_1001",
            "params": {"host": "jpmc.fa.oraclecloud.com", "site": "CX_1001"},
        })

    def test_lien_oracle_dans_une_page_carriere(self) -> None:
        html = (
            '<a href="https://jpmc.fa.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1001">'
        )
        found = oracle.detect("https://www.jpmorganchase.com/careers", html)
        self.assertEqual(found["slug"], "jpmc/CX_1001")

    def test_identifiant_d_annonce(self) -> None:
        self.assertEqual(
            oracle.posting_id(
                "https://jpmc.fa.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1001"
                "/job/210765547/?utm_medium=jobshare"
            ),
            "210765547",
        )
        self.assertIsNone(oracle.posting_id("https://jpmc.fa.oraclecloud.com/hcmUI/"))


class StudentTitleTests(unittest.TestCase):
    """Les titres réels du site : qui est étudiant, qui ne l'est pas."""

    def test_titres_de_programmes_de_debut_de_carriere(self) -> None:
        self.assertTrue(
            is_student("2027 Operations Analyst Program – Full-Time Analyst – March Cohort")
        )
        self.assertTrue(is_student("2027 Spring Insights: Analyse & Trade at JPMorganChase"))
        self.assertFalse(is_student("CCB Risk Modeling Senior Associate - Fraud Prevention"))
        self.assertFalse(is_student("USPB - Lending Solutions, Analyst"))


if __name__ == "__main__":
    unittest.main()
