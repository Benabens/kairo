"""Connecteur tal.net, contre des extraits réels du site campus de Morgan Stanley."""

from __future__ import annotations

import unittest

import httpx

from sources.boards import talnet
from sources.boards.core import BoardTarget
from tests.boards_fixtures import load, replay

BASE = "/vx/lang-en-GB/mobile-0/brand-2"
MS_CAMPUS = BoardTarget(
    provider="talnet",
    name="Morgan Stanley",
    slug="morganstanley.tal.net/1",
    params={"host": "morganstanley.tal.net", "base": BASE, "board": 1},
    all_titles=True,
)
EMPTY = "<html><body><table><tbody></tbody></table></body></html>"


def ms_campus(request: httpx.Request) -> httpx.Response | None:
    if request.url.host != "morganstanley.tal.net":
        return None
    path = request.url.path
    if path == f"{BASE}/candidate/jobboard/vacancy/1/adv/":
        start = request.url.params.get("start", "0")
        if start in ("0", "50"):
            return httpx.Response(200, text=load(f"talnet/ms_vacancy1_start{start}.html"))
        return httpx.Response(200, text=EMPTY)
    if "/opp/21771-" in path:
        return httpx.Response(200, text=load("talnet/ms_opp_21771.html"))
    return None


class TalnetListingTests(unittest.TestCase):
    def test_toutes_les_pages_du_board(self) -> None:
        http, seen = replay(ms_campus)
        stubs = talnet.listing(http, MS_CAMPUS)

        self.assertEqual([s.id for s in stubs], ["21771", "21769", "22355", "21766", "21765"])
        self.assertEqual([r.url.params.get("start") for r in seen], ["0", "50", "100"])

    def test_titre_lieu_et_adresse_sans_jeton_de_session(self) -> None:
        """Les liens du site portent un segment `xf-…` propre à la visite : il ne fait pas
        partie de l'adresse de l'annonce."""
        http, _ = replay(ms_campus)
        stub = talnet.listing(http, MS_CAMPUS)[0]

        self.assertEqual(
            stub.title,
            "2027 Investment Management Off-Cycle Internship - Global Sales & Marketing (Zurich)",
        )
        self.assertEqual(stub.location, "Zurich")
        self.assertEqual(
            stub.url,
            f"https://morganstanley.tal.net{BASE}/candidate/so/pm/1/pl/1/opp/21771-2027-Investment"
            "-Management-Off-Cycle-Internship-Global-Sales-Marketing-Zurich/en-GB",
        )
        self.assertNotIn("/xf-", stub.url)


class TalnetDetailTests(unittest.TestCase):
    def test_annonce_lue_champ_par_champ(self) -> None:
        http, _ = replay(ms_campus)
        stub = talnet.listing(http, MS_CAMPUS)[0]
        offer = talnet.detail(http, MS_CAMPUS, stub)

        self.assertEqual(offer.company, "Morgan Stanley")
        self.assertEqual(offer.location, "Zurich")
        self.assertEqual(offer.kind, "internship")  # « Job Level : Intern »
        self.assertEqual(offer.source, "ats:talnet:morganstanley.tal.net/1")
        self.assertTrue(offer.description.startswith("Since 1935, Morgan Stanley"))
        self.assertIn("Role and Responsibilities", offer.description)
        self.assertGreater(len(offer.description), 3000)
        # Seul le champ « Job description » : pas les autres champs de la fiche.
        self.assertNotIn("Education Level", offer.description)
        self.assertIsNone(offer.posted_at)  # le site ne la donne pas

    def test_detection_et_identifiant(self) -> None:
        found = talnet.detect(
            "https://morganstanley.tal.net/vx/lang-en-GB/mobile-0/brand-2/xf-a699564fc6be"
            "/candidate/jobboard/vacancy/1/adv/",
            "",
        )
        self.assertEqual(found, {
            "slug": "morganstanley.tal.net/1",
            "params": {"host": "morganstanley.tal.net", "base": BASE, "board": 1},
        })
        self.assertIsNone(talnet.detect("https://example.com/vx/candidate/jobboard/vacancy/1/", ""))
        self.assertIsNone(talnet.detect("https://morganstanley.tal.net/vx/candidate", ""))
        self.assertEqual(
            talnet.posting_id(
                f"https://morganstanley.tal.net{BASE}/xf-a699564fc6be/candidate/so/pm/1/pl/1"
                "/opp/21771-2027-Investment-Management-Off-Cycle-Internship/en-GB"
            ),
            "21771",
        )
        self.assertIsNone(talnet.posting_id("https://example.com/opp/21771-x"))


if __name__ == "__main__":
    unittest.main()
