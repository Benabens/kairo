"""L'empreinte d'upsert d'une offre (`dedupe.offer_hash`) : pour une annonce d'une page
carrière, son identifiant d'annonce en fait partie.

Avant, deux annonces distinctes de même titre, même société et même lieu partageaient
l'empreinte : la seconde n'entrait jamais au catalogue (13 annonces NVIDIA sur 215 et 5
Microsoft sur 72 à la répétition du 12/10/2026)."""

from __future__ import annotations

import unittest

import ingest
import score
from dedupe import content_hash, offer_hash, posting_hash
from run import dedupe
from sources.base import RawOpportunity
from sources.boards import posting_id_of

NVIDIA = "ats:workday:nvidia/NVIDIAExternalCareerSite"
WD = "https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite/job/US-CA-Santa-Clara"


class PostingIdTests(unittest.TestCase):
    """L'identifiant d'une annonce, lu dans son adresse, toutes plateformes confondues."""

    def test_connecteurs(self) -> None:
        self.assertEqual(
            posting_id_of("https://campusjobs.mlp.com/careers/job/755957778850"), "755957778850"
        )
        self.assertEqual(posting_id_of(f"{WD}/Software-Engineer-Intern_JR2027251"), "JR2027251")
        self.assertEqual(posting_id_of("https://careers.sig.com/jobs/11620"), "11620")
        self.assertEqual(
            posting_id_of("https://www.amazon.jobs/en/jobs/10575291/supply-chain"), "10575291"
        )

    def test_greenhouse_lever_ashby(self) -> None:
        for url in (
            "https://job-boards.greenhouse.io/drweng/jobs/7284341002",
            "https://boards.greenhouse.io/spacex/jobs/7284341002?gh_jid=7284341002",
            "https://www.optiver.com/join-us/jobs/7284341002/?gh_jid=7284341002",
        ):
            self.assertEqual(posting_id_of(url), "7284341002", url)
        lever = "https://jobs.lever.co/spotify/4d9a3c2e-1b7f-4a6d-9c1e-2f3a4b5c6d7e"
        self.assertEqual(posting_id_of(lever), "4d9a3c2e-1b7f-4a6d-9c1e-2f3a4b5c6d7e")
        ashby = "https://jobs.ashbyhq.com/openai/0f1e2d3c-4b5a-6978-8a9b-0c1d2e3f4a5b/application"
        self.assertEqual(posting_id_of(ashby), "0f1e2d3c-4b5a-6978-8a9b-0c1d2e3f4a5b")

    def test_adresse_sans_identifiant(self) -> None:
        self.assertIsNone(posting_id_of("https://www.linkedin.com/jobs/view/4312345678"))
        self.assertIsNone(posting_id_of("https://example.com/careers"))
        self.assertIsNone(posting_id_of(""))


class OfferHashTests(unittest.TestCase):
    def test_deux_annonces_homonymes_d_une_page_carriere_ont_deux_empreintes(self) -> None:
        """Même titre, même société, même lieu, deux numéros de réquisition : deux offres."""
        one = offer_hash("Software Engineer Intern", "NVIDIA", "US, CA, Santa Clara",
                         NVIDIA, f"{WD}/Software-Engineer-Intern_JR2027251")
        other = offer_hash("Software Engineer Intern", "NVIDIA", "US, CA, Santa Clara",
                           NVIDIA, f"{WD}/Software-Engineer-Intern_JR2027260")
        self.assertNotEqual(one, other)

    def test_coherente_avec_posting_hash(self) -> None:
        """La même clé que `add_postings.py` : une annonce ajoutée à la main par son
        identifiant et la même annonce collectée par le scan sont une seule ligne."""
        source = "ats:greenhouse:pinterest"
        url = "https://www.pinterestcareers.com/jobs/?gh_jid=8214745"
        self.assertEqual(
            offer_hash("Software Engineer Intern", "Pinterest", "San Francisco", source, url),
            posting_hash(
                source, "8214745", "Software Engineer Intern", "Pinterest", "San Francisco"
            ),
        )

    def test_une_reprise_garde_l_empreinte_de_contenu(self) -> None:
        """LinkedIn, Indeed : pas d'identifiant d'annonce fiable, l'empreinte ne change pas."""
        args = ("Quant Intern", "Acme", "Paris, France")
        for source, url in (
            ("linkedin", "https://www.linkedin.com/jobs/view/4312345678"),
            ("indeed", "https://fr.indeed.com/viewjob?jk=abc123"),
            ("custom:mlh", "https://mlh.io/events/hack"),
            ("ats:greenhouse:acme", "https://acme.com/careers"),  # page carrière sans identifiant
            ("ats:greenhouse:acme", ""),
        ):
            self.assertEqual(offer_hash(*args, source, url), content_hash(*args), source)

    def test_l_identifiant_est_lu_par_le_connecteur_de_la_source(self) -> None:
        """Le fournisseur est dans la source : c'est SON connecteur qui lit l'adresse. Une
        adresse `/jobs/<nom>` ressemble à une annonce Jibe ; sur un board Greenhouse, elle ne
        porte aucun identifiant."""
        args = ("Senior Accountant", "Acme", "Paris")
        url = "https://example.org/jobs/senior-accountant"
        self.assertEqual(offer_hash(*args, "ats:greenhouse:acme", url), content_hash(*args))
        self.assertEqual(
            offer_hash(*args, "ats:jibe:example.org", url),
            posting_hash("ats:jibe:example.org", "senior-accountant", *args),
        )


class UrlKeyAgreementTests(unittest.TestCase):
    """L'identifiant d'annonce lu par le scraper (empreinte, audit) et la clé d'annonce écrite
    par la base (`kairo_url_key`) rangent les adresses de la même façon : deux adresses d'une
    même clé n'ont pas deux identifiants, deux clés n'ont pas le même identifiant."""

    def test_un_identifiant_par_cle_et_une_cle_par_identifiant(self) -> None:
        from tests.url_key_cases import URL_KEY_CASES

        ids_of: dict[str, set[str]] = {}
        key_of: dict[tuple[str, str], str] = {}
        for url, key in URL_KEY_CASES:
            posting = posting_id_of(url)
            if posting is None:
                continue
            ids_of.setdefault(key, set()).add(posting)
            site = key.split("/")[0].split(":")[0]
            self.assertEqual(key_of.setdefault((site, posting), key), key, url)
        self.assertEqual({k: v for k, v in ids_of.items() if len(v) > 1}, {})
        self.assertGreater(len(ids_of), 12)  # toutes les plateformes y passent


class OneKeyEverywhereTests(unittest.TestCase):
    """Le scan, la mémoire de notation et l'ingestion parlent de la même empreinte : sinon
    une note déjà posée ne retrouverait plus son offre."""

    ROW = {
        "title": "Software Engineer Intern", "company": "NVIDIA",
        "location": "US, CA, Santa Clara", "source": NVIDIA,
        "url": f"{WD}/Software-Engineer-Intern_JR2027251", "kind": "internship",
    }

    def test_ingestion_et_notation(self) -> None:
        expected = offer_hash(
            "Software Engineer Intern", "NVIDIA", "US, CA, Santa Clara", NVIDIA, self.ROW["url"]
        )
        self.assertEqual(ingest.to_payload(dict(self.ROW))["dedupe_hash"], expected)
        self.assertEqual(score._identity(dict(self.ROW)), (expected, self.ROW["url"]))
        self.assertNotEqual(
            expected, content_hash("Software Engineer Intern", "NVIDIA", "US, CA, Santa Clara")
        )

    def test_une_reprise_ne_change_pas(self) -> None:
        row = {**self.ROW, "source": "linkedin", "url": "https://www.linkedin.com/jobs/view/1"}
        expected = content_hash("Software Engineer Intern", "NVIDIA", "US, CA, Santa Clara")
        self.assertEqual(ingest.to_payload(row)["dedupe_hash"], expected)
        self.assertEqual(score._identity(row)[0], expected)


def raw(title: str, source: str, url: str, *, location: str = "US, CA, Santa Clara",
        company: str = "NVIDIA", description: str = "texte") -> RawOpportunity:
    return RawOpportunity(
        title=title, company=company, location=location, remote=False, url=url,
        description=description, salary_min=None, salary_max=None, currency=None,
        source=source, posted_at=None, kind="internship",
    )


class ScanDedupeTests(unittest.TestCase):
    """Le dédoublonnage du scan (`run.dedupe`), avant l'ingestion."""

    def test_deux_annonces_homonymes_d_un_meme_board_restent_deux(self) -> None:
        kept, removed = dedupe([
            raw("Software Engineer Intern", NVIDIA, f"{WD}/Software-Engineer-Intern_JR2027251"),
            raw("Software Engineer Intern", NVIDIA, f"{WD}/Software-Engineer-Intern_JR2027260"),
        ])
        self.assertEqual(len(kept), 2)
        self.assertEqual(removed, 0)

    def test_la_meme_annonce_listee_deux_fois_n_en_fait_qu_une(self) -> None:
        url = f"{WD}/Software-Engineer-Intern_JR2027251"
        kept, removed = dedupe([
            raw("Software Engineer Intern", NVIDIA, url),
            raw("Software Engineer Intern", NVIDIA, url),
        ])
        self.assertEqual((len(kept), removed), (1, 1))

    def test_la_reprise_d_une_annonce_directe_s_efface_devant_elle(self) -> None:
        """Même titre, même société, même ville : la page carrière reste, même si la reprise
        arrive avec un texte plus long, et son texte n'est pas retouché."""
        direct = raw("Software Engineer Intern", NVIDIA, f"{WD}/Software-Engineer-Intern_JR2027251",
                     location="Santa Clara, CA", description="le texte de la page carrière")
        copy = raw("Software Engineer Intern", "linkedin", "https://www.linkedin.com/jobs/view/1",
                   location="Santa Clara, California, United States",
                   description="un résumé LinkedIn beaucoup plus long " * 20)
        for order in ([direct, copy], [copy, direct]):
            kept, removed = dedupe(list(order))
            self.assertEqual([o.source for o in kept], [NVIDIA])
            self.assertEqual(kept[0].description, "le texte de la page carrière")
            self.assertEqual(removed, 1)

    def test_deux_homonymes_directs_et_leur_reprise(self) -> None:
        kept, removed = dedupe([
            raw("Software Engineer Intern", NVIDIA, f"{WD}/Software-Engineer-Intern_JR2027251"),
            raw("Software Engineer Intern", "linkedin", "https://www.linkedin.com/jobs/view/1"),
            raw("Software Engineer Intern", NVIDIA, f"{WD}/Software-Engineer-Intern_JR2027260"),
        ])
        self.assertEqual(sorted(o.url[-9:] for o in kept), ["JR2027251", "JR2027260"])
        self.assertEqual(removed, 1)

    def test_la_meme_annonce_sur_deux_boards_d_une_entreprise_n_en_fait_qu_une(self) -> None:
        """Deux boards d'une même entreprise chez un même fournisseur (les deux boards
        Greenhouse de Jump) peuvent lister la même annonce, sous le même numéro : c'est un
        poste, pas deux. Un autre numéro reste une autre annonce."""
        boards = "https://job-boards.greenhouse.io"
        kept, removed = dedupe([
            raw("Quant Intern", "ats:greenhouse:jumptrading", f"{boards}/jumptrading/jobs/700",
                company="Jump Trading", location="Chicago"),
            raw("Quant Intern", "ats:greenhouse:jumpcrypto", f"{boards}/jumpcrypto/jobs/700",
                company="Jump Trading", location="Chicago"),
            raw("Quant Intern", "ats:greenhouse:jumpcrypto", f"{boards}/jumpcrypto/jobs/701",
                company="Jump Trading", location="Chicago"),
        ])
        self.assertEqual(
            [o.url.rsplit("/", 3)[-3:] for o in kept],
            [["jumptrading", "jobs", "700"], ["jumpcrypto", "jobs", "701"]],
        )
        self.assertEqual(removed, 1)

    def test_le_meme_numero_chez_deux_fournisseurs_reste_deux_annonces(self) -> None:
        """Un numéro n'a de sens que chez son fournisseur."""
        kept, _ = dedupe([
            raw("Quant Intern", "ats:greenhouse:acme", "https://job-boards.greenhouse.io/acme/jobs/700",
                company="Acme", location="Paris"),
            raw("Quant Intern", "ats:amazon:amazon.jobs", "https://www.amazon.jobs/en/jobs/700/quant-intern",
                company="Acme", location="Paris"),
        ])
        self.assertEqual(len(kept), 2)

    def test_deux_reprises_sans_page_carriere_gardent_la_plus_complete(self) -> None:
        """Rien ne change pour LinkedIn / Indeed entre eux."""
        kept, removed = dedupe([
            raw("Quant Intern", "linkedin", "https://www.linkedin.com/jobs/view/1",
                company="Acme", location="Paris", description="court"),
            raw("Quant Intern", "indeed", "https://fr.indeed.com/viewjob?jk=a",
                company="Acme", location="Paris, France", description="bien plus complet"),
        ])
        self.assertEqual([o.description for o in kept], ["bien plus complet ⟲ Aussi : Paris"])
        self.assertEqual(removed, 1)


if __name__ == "__main__":
    unittest.main()
