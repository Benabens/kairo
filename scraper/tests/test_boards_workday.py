"""Connecteur Workday, contre les réponses enregistrées du site carrière de NVIDIA."""

from __future__ import annotations

import json
import unittest

import httpx

from sources.boards import workday
from sources.boards.core import BoardTarget, Stub
from tests.boards_fixtures import load_json, replay

NVIDIA = BoardTarget(
    provider="workday",
    name="NVIDIA",
    slug="nvidia/NVIDIAExternalCareerSite",
    params={
        "host": "nvidia.wd5.myworkdayjobs.com",
        "tenant": "nvidia",
        "site": "NVIDIAExternalCareerSite",
    },
)
JOBS = "/wday/cxs/nvidia/NVIDIAExternalCareerSite/jobs"
# Identifiants des valeurs de facette du site (réponse enregistrée).
FACET_FILES = {
    "0c40f6bd1d8f10adf6dae42e46d44a17": "intern",  # Job Type : Intern (Fixed Term)
    "ab40a98049581037a3ada55b087049b7": "new",  # Job Type : New College Graduate
    "0c40f6bd1d8f10ae43ffda1e8d447e94": "univ",  # Job Category : Univ Employment
}


def nvidia(request: httpx.Request, *, facets: bool = True) -> httpx.Response | None:
    if request.url.host != "nvidia.wd5.myworkdayjobs.com":
        return None
    path = request.url.path
    if path == JOBS and request.method == "POST":
        body = json.loads(request.content)
        offset = body["offset"]
        applied = [i for ids in body["appliedFacets"].values() for i in ids]
        if applied:
            (facet_id,) = applied  # une valeur de facette par requête
            if offset >= 40:  # deux pages enregistrées par facette
                return httpx.Response(200, json={"total": 0, "jobPostings": []})
            page = load_json(f"workday/nvidia_jobs_{FACET_FILES[facet_id]}_{offset}.json")
            if offset == 0:  # le total annoncé est ramené à ce qui est rejoué : 40 annonces
                page = {**page, "total": 40}
            return httpx.Response(200, json=page)
        if body["searchText"]:
            page = load_json("workday/nvidia_jobs_search_intern_0.json")
            page = {**page, "total": len(page["jobPostings"])}  # une page rejouée
            if offset:
                page = {"total": 0, "jobPostings": []}
            return httpx.Response(200, json=page)
        first = load_json("workday/nvidia_jobs_all_0.json")
        if not facets:
            first = {**first, "facets": []}
        return httpx.Response(200, json=first)
    if path.endswith("_JR2027251") and request.method == "GET":
        return httpx.Response(200, json=load_json("workday/nvidia_job_JR2027251.json"))
    return None


def nvidia_without_facets(request: httpx.Request) -> httpx.Response | None:
    return nvidia(request, facets=False)


class WorkdayListingTests(unittest.TestCase):
    def test_les_facettes_etudiantes_du_site_font_le_tri(self) -> None:
        """« Intern (Fixed Term) », « New College Graduate », « Univ Employment » : ce que le
        site lui-même range chez les étudiants, quel que soit le titre."""
        http, seen = replay(nvidia)
        stubs = workday.listing(http, NVIDIA)

        self.assertEqual(len(stubs), 80)  # 40 stages + 40 jeunes diplômés ; « Univ » les recoupe
        self.assertEqual(len({stub.id for stub in stubs}), 80)
        self.assertTrue(all(stub.student for stub in stubs))
        # Un titre sans aucun mot « étudiant » est tout de même retenu.
        graduate = next(s for s in stubs if s.title == "Software QA Engineer")
        self.assertEqual(graduate.raw["employment_type"], "New College Graduate")
        # 1 page d'ouverture (facettes) + 3 facettes × 2 pages : liste complète, lue une fois.
        self.assertEqual(len(seen), 7)

    def test_adresse_et_identifiant_d_une_annonce(self) -> None:
        http, _ = replay(nvidia)
        stub = next(s for s in workday.listing(http, NVIDIA) if s.id == "JR2026406")
        self.assertTrue(
            stub.url.startswith("https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite/job/")
        )
        self.assertTrue(stub.url.endswith("_JR2026406"))

    def test_sans_facette_etudiante_recherche_par_mots(self) -> None:
        """Repli : recherche plein texte, le filtre de titres fait le tri ensuite (la
        recherche « intern » rend aussi « Director, International Tax Planning »)."""
        http, seen = replay(nvidia_without_facets)
        stubs = workday.listing(http, NVIDIA)

        titles = {stub.title for stub in stubs}
        self.assertIn("CPU Compiler Intern - 2027", titles)
        self.assertIn("Director, International Tax Planning", titles)
        self.assertTrue(all(stub.student is None for stub in stubs))
        searched = [json.loads(r.content)["searchText"] for r in seen[1:]]
        self.assertIn("intern", searched)
        self.assertIn("graduate", searched)


class WorkdayShiftedPagesTests(unittest.TestCase):
    """Une annonce publiée pendant la lecture décale les pages : une annonce passe deux fois,
    une autre jamais. Constaté le 12/10/2026 : 206 annonces lues chez NVIDIA pour 215
    annoncées. Réponses fabriquées (un décalage ne s'enregistre pas sur commande)."""

    CAMPUS = BoardTarget(
        provider="workday",
        name="Acme",
        slug="acme/Campus",
        params={"host": "acme.wd1.myworkdayjobs.com", "tenant": "acme", "site": "Campus"},
        all_titles=True,
    )

    @staticmethod
    def posting(number: int) -> dict[str, str]:
        return {
            "title": f"Intern {number}",
            "externalPath": f"/job/Paris/Intern-{number}_JR{number}",
            "locationsText": "Paris",
        }

    def shifting(self, *, settles: bool):
        """21 annonces, 20 par page. Première lecture : la page 2 rend de nouveau la n° 20.
        Relecture : la n° 21 est là — ou pas, si le site ne se stabilise pas."""
        reads = {"second_page": 0}

        def route(request: httpx.Request) -> httpx.Response | None:
            if request.url.host != "acme.wd1.myworkdayjobs.com":
                return None
            offset = json.loads(request.content)["offset"]
            if offset == 0:
                jobs = [self.posting(n) for n in range(1, 21)]
                return httpx.Response(200, json={"total": 21, "jobPostings": jobs})
            reads["second_page"] += 1
            last = 21 if settles and reads["second_page"] > 1 else 20
            return httpx.Response(200, json={"total": 0, "jobPostings": [self.posting(last)]})

        return route

    def test_liste_relue_quand_elle_rend_moins_que_le_total_annonce(self) -> None:
        http, seen = replay(self.shifting(settles=True))
        stubs = workday.listing(http, self.CAMPUS)

        self.assertEqual(len(stubs), 21)
        self.assertIn("JR21", {stub.id for stub in stubs})
        self.assertEqual(len(seen), 4)  # deux pages, puis les deux mêmes une seconde fois

    def test_une_seule_relecture(self) -> None:
        """Un total que le site n'atteint jamais ne fait pas tourner la lecture en rond."""
        http, seen = replay(self.shifting(settles=False))
        stubs = workday.listing(http, self.CAMPUS)

        self.assertEqual(len(stubs), 20)
        self.assertEqual(len(seen), 4)

    def test_liste_complete_lue_une_fois(self) -> None:
        def complete(request: httpx.Request) -> httpx.Response | None:
            offset = json.loads(request.content)["offset"]
            jobs = [self.posting(n) for n in range(1, 21)] if offset == 0 else [self.posting(21)]
            total = 21 if offset == 0 else 0
            return httpx.Response(200, json={"total": total, "jobPostings": jobs})

        http, seen = replay(complete)
        self.assertEqual(len(workday.listing(http, self.CAMPUS)), 21)
        self.assertEqual(len(seen), 2)


class WorkdayStudentFacetTests(unittest.TestCase):
    """Quelles valeurs de facette un site range chez les étudiants — et lesquelles non."""

    def facets(self, *values: tuple[str, str]) -> list[tuple[str, str, str]]:
        first = {"facets": [
            {"facetParameter": parameter, "values": [{"descriptor": label, "id": f"id-{label}"}]}
            for parameter, label in values
        ]}
        return workday._student_facets(first)

    def test_libelles_etudiants(self) -> None:
        found = self.facets(
            ("workerSubType", "Intern (Fixed Term)"), ("workerSubType", "New College Graduate"),
            ("jobFamilyGroup", "Univ Employment"), ("jobFamilyGroup", "Students & Graduates"),
            ("workerSubType", "Apprentice"), ("timeType", "Internship"),
        )
        self.assertEqual(len(found), 6)

    def test_ni_l_audit_interne_ni_l_international(self) -> None:
        self.assertEqual(self.facets(
            ("jobFamilyGroup", "Internal Audit"), ("jobFamilyGroup", "International Sales"),
            ("jobFamilyGroup", "Internal Communications"), ("workerSubType", "Regular Employee"),
        ), [])

    def test_une_facette_de_lieu_n_est_jamais_etudiante(self) -> None:
        """« University Park », « Campus Paris » sont des lieux, pas des contrats."""
        self.assertEqual(self.facets(
            ("locations", "University Park Campus"), ("locationCountry", "Student City"),
            ("locationHierarchy1", "Campus Paris"), ("primaryLocation", "Graduate Tower"),
        ), [])


class WorkdayDetailTests(unittest.TestCase):
    def test_annonce_complete(self) -> None:
        http, _ = replay(nvidia)
        # L'annonce enregistrée vient de la recherche plein texte, pas des pages de facette.
        stub = Stub(
            id="JR2027251",
            title="CPU Compiler Intern - 2027",
            location="UK, Cambridge",
            url="https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite"
            "/job/UK-Cambridge/CPU-Compiler-Intern---2027_JR2027251",
        )
        offer = workday.detail(http, NVIDIA, stub)

        self.assertEqual(offer.title, "CPU Compiler Intern - 2027")
        self.assertEqual(offer.company, "NVIDIA")
        self.assertEqual(offer.location, "UK, Cambridge")
        self.assertEqual(offer.posted_at, "2026-10-09")
        self.assertEqual(offer.kind, "internship")
        self.assertEqual(offer.source, "ats:workday:nvidia/NVIDIAExternalCareerSite")
        self.assertEqual(
            offer.url,
            "https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite"
            "/job/UK-Cambridge/CPU-Compiler-Intern---2027_JR2027251",
        )
        self.assertIn("Grace CPU compiler team", offer.description)
        self.assertNotIn("<p>", offer.description)


class WorkdayDetectTests(unittest.TestCase):
    def test_url_d_annonce_avec_langue(self) -> None:
        found = workday.detect(
            "https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite"
            "/job/UK-Cambridge/CPU-Compiler-Intern---2027_JR2027251?source=jobboardlinkedin",
            "",
        )
        self.assertEqual(found, {
            "slug": "nvidia/NVIDIAExternalCareerSite",
            "params": {
                "host": "nvidia.wd5.myworkdayjobs.com",
                "tenant": "nvidia",
                "site": "NVIDIAExternalCareerSite",
            },
        })

    def test_lien_workday_dans_une_page_carriere(self) -> None:
        html = '<a href="https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite">Jobs</a>'
        found = workday.detect("https://www.nvidia.com/en-us/about-nvidia/careers/", html)
        self.assertEqual(found["slug"], "nvidia/NVIDIAExternalCareerSite")

    def test_page_sans_workday(self) -> None:
        self.assertIsNone(workday.detect("https://example.com/careers", "<html></html>"))

    def test_identifiant_d_annonce(self) -> None:
        self.assertEqual(
            workday.posting_id(
                "https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite"
                "/job/India-Pune/CPU-Compiler-Intern---2027_JR2027260-1?source=x"
            ),
            "JR2027260-1",
        )
        self.assertIsNone(
            workday.posting_id("https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite")
        )

    def test_une_adresse_d_un_autre_site_n_est_pas_une_annonce_workday(self) -> None:
        """`/job/…_<quelque chose>` existe ailleurs (Talentsoft en anglais) : seul un hôte
        Workday porte un numéro de réquisition."""
        self.assertIsNone(
            workday.posting_id("https://www.emploi.cea.fr/job/job-internship-optics_42102.aspx")
        )
        # Le chemin seul, tel que la liste du site le donne, reste lu.
        self.assertEqual(workday.posting_id("/job/Toulouse/Stage-2027_JR10427672"), "JR10427672")


if __name__ == "__main__":
    unittest.main()
