"""Client HTTP poli des connecteurs « page carrière » : débit, robots.txt, identité."""

from __future__ import annotations

import unittest

import httpx

from sources.boards.http import USER_AGENT, Blocked, PoliteHttp

ROBOTS_MLP = """User-agent: *
Disallow: /
Allow: /$
Allow: /careers
Allow: /api/apply
"""


class FakeTime:
    """Horloge et sommeil factices : le test ne dort pas, il compte."""

    def __init__(self) -> None:
        self.now = 1000.0
        self.slept: list[float] = []

    def clock(self) -> float:
        return self.now

    def sleep(self, seconds: float) -> None:
        self.slept.append(seconds)
        self.now += seconds


def polite(handler, fake: FakeTime | None = None, **kwargs) -> PoliteHttp:
    fake = fake or FakeTime()
    return PoliteHttp(
        transport=httpx.MockTransport(handler), clock=fake.clock, sleep=fake.sleep, **kwargs
    )


class PoliteHttpTests(unittest.TestCase):
    def test_une_requete_par_seconde_et_par_hote(self) -> None:
        fake = FakeTime()
        http = polite(lambda request: httpx.Response(200, json={"ok": True}), fake)

        http.get("https://a.example/api/1")
        http.get("https://a.example/api/2")
        self.assertGreaterEqual(sum(fake.slept), 1.0)

        # Un autre hôte n'attend pas le premier : seul son robots.txt l'a précédé.
        before = sum(fake.slept)
        http.get("https://b.example/api/1")
        self.assertLess(sum(fake.slept) - before, 1.01)

    def test_se_presente_sous_un_nom_identifiable(self) -> None:
        seen: list[str] = []

        def handler(request: httpx.Request) -> httpx.Response:
            seen.append(request.headers["user-agent"])
            return httpx.Response(200, text="ok")

        polite(handler).get("https://a.example/x")
        self.assertEqual(set(seen), {USER_AGENT})
        self.assertIn("KairoBot/1.0", USER_AGENT)
        self.assertIn("https://kairocareer.app", USER_AGENT)

    def test_robots_la_regle_la_plus_precise_gagne(self) -> None:
        """`Disallow: /` puis `Allow: /careers` : /careers est permis (RFC 9309), /admin non."""
        fetched: list[str] = []

        def handler(request: httpx.Request) -> httpx.Response:
            fetched.append(request.url.path)
            if request.url.path == "/robots.txt":
                return httpx.Response(200, text=ROBOTS_MLP)
            return httpx.Response(200, text="page")

        http = polite(handler)
        self.assertEqual(http.get("https://campus.example/careers/job/1").text, "page")
        self.assertEqual(http.get("https://campus.example/api/apply/v2/jobs").text, "page")
        with self.assertRaises(Blocked):
            http.get("https://campus.example/admin")
        # La page interdite n'a jamais été demandée, et robots.txt une seule fois.
        self.assertNotIn("/admin", fetched)
        self.assertEqual(fetched.count("/robots.txt"), 1)

    def test_robots_illisible_cote_serveur_vaut_interdiction(self) -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(503 if request.url.path == "/robots.txt" else 200, text="x")

        with self.assertRaises(Blocked):
            polite(handler, retries=0).get("https://a.example/jobs")

    def test_robots_absent_tout_est_permis(self) -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(404 if request.url.path == "/robots.txt" else 200, text="x")

        self.assertEqual(polite(handler).get("https://a.example/jobs").status_code, 200)

    def test_reessaie_une_erreur_passagere(self) -> None:
        calls = {"n": 0}

        def handler(request: httpx.Request) -> httpx.Response:
            if request.url.path == "/robots.txt":
                return httpx.Response(404)
            calls["n"] += 1
            return httpx.Response(503 if calls["n"] == 1 else 200, json={"n": calls["n"]})

        self.assertEqual(polite(handler).json("https://a.example/api"), {"n": 2})

    def test_un_defi_anti_robot_n_est_jamais_contourne(self) -> None:
        calls = {"n": 0}

        def handler(request: httpx.Request) -> httpx.Response:
            if request.url.path == "/robots.txt":
                return httpx.Response(404)
            calls["n"] += 1
            return httpx.Response(403, text="<title>Just a moment...</title> cf-chl-bypass")

        with self.assertRaises(Blocked):
            polite(handler).get("https://a.example/jobs")
        self.assertEqual(calls["n"], 1)  # pas de second essai, pas d'autre identité

    def test_garde_appliquee_a_chaque_requete_redirections_comprises(self) -> None:
        """Une adresse donnée par un compte : la garde voit AUSSI l'hôte d'une redirection."""
        asked: list[str] = []

        def handler(request: httpx.Request) -> httpx.Response:
            asked.append(request.url.host)
            if request.url.path == "/robots.txt":
                return httpx.Response(404)
            if request.url.host == "public.example":
                return httpx.Response(302, headers={"location": "https://intranet.example/admin"})
            return httpx.Response(200, text="secret")

        def guard(url: str) -> None:
            if "intranet" in url:
                raise Blocked("hôte interne")

        fake = FakeTime()
        http = PoliteHttp(
            transport=httpx.MockTransport(handler), clock=fake.clock, sleep=fake.sleep, guard=guard
        )
        with self.assertRaises(Blocked):
            http.get("https://public.example/careers")
        self.assertNotIn("intranet.example", asked)

    def test_compte_les_requetes_par_hote(self) -> None:
        http = polite(lambda request: httpx.Response(200, text="ok"))
        http.get("https://a.example/1")
        http.get("https://a.example/2")
        self.assertEqual(http.requests["a.example"], 3)  # robots.txt + 2 pages


if __name__ == "__main__":
    unittest.main()
