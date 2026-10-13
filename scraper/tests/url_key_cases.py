"""Adresses d'annonces et leur clé d'annonce attendue (`kairo_url_key`, migrations 096 et 105).

Lues par le test SQL (`test_sources_db.py` : la base rend bien cette clé) et par le test du
scraper (`test_offer_hash.py` : l'identifiant d'annonce lu par les connecteurs range les
adresses de la même façon que la base)."""

URL_KEY_CASES: list[tuple[str, str]] = [
    # Eightfold : titre en clair et paramètres ne font pas l'annonce.
    (
        "https://campusjobs.mlp.com/careers/job/755957778850",
        "campusjobs.mlp.com/careers/job/755957778850",
    ),
    (
        "https://campusjobs.mlp.com/careers/job/755957778850-2027-quantitative-researcher"
        "-intern-paris-paris-france?domain=mlp.com",
        "campusjobs.mlp.com/careers/job/755957778850",
    ),
    (
        "https://campusjobs.mlp.com/careers?pid=755957778850&domain=mlp.com&sort_by=relevance",
        "campusjobs.mlp.com/careers/job/755957778850",
    ),
    # Greenhouse : le même identifiant, où que l'annonce soit affichée.
    ("https://job-boards.greenhouse.io/janestreet/jobs/8589868002", "greenhouse:8589868002"),
    (
        "https://boards.greenhouse.io/spacex/jobs/8589868002?gh_jid=8589868002",
        "greenhouse:8589868002",
    ),
    (
        "https://www.janestreet.com/join-jane-street/apply/8589868002?gh_jid=8589868002",
        "greenhouse:8589868002",
    ),
    ("https://www.janestreet.com/join-jane-street/position/8589868002/", "greenhouse:8589868002"),
    ("https://www.optiver.com/join-us/jobs/8589868002/?gh_jid=8589868002", "greenhouse:8589868002"),
    # Workday (105) : le numéro de réquisition — ni la langue, ni la provenance, ni le lieu,
    # ni le titre en clair, qu'un recruteur retouche.
    (
        "https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/job/UK-Cambridge"
        "/CPU-Compiler-Intern---2027_JR2027251?source=jobboardlinkedin",
        "nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite/job/JR2027251",
    ),
    (
        "https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite/job/UK-Cambridge"
        "/CPU-Compiler-Intern---2027_JR2027251",
        "nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite/job/JR2027251",
    ),
    (
        "https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite/job/UK-Remote"
        "/Compiler-Engineering-Intern-2027_JR2027251",
        "nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite/job/JR2027251",
    ),
    # … deux annonces homonymes gardent deux clés (la séquence fait partie du numéro) …
    (
        "https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite/job/US-CA-Santa-Clara"
        "/NVIDIA-2027-Internships--Hardware-Engineering_JR2023508-1",
        "nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite/job/JR2023508-1",
    ),
    (
        "https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite/job/US-CA-Santa-Clara"
        "/NVIDIA-2027-Internships--Hardware-Engineering_JR2023508",
        "nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite/job/JR2023508",
    ),
    # … et une adresse Workday sans numéro garde son chemin.
    (
        "https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/jobs",
        "nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite/jobs",
    ),
    # Oracle : sans la langue du site.
    (
        "https://jpmc.fa.oraclecloud.com/hcmUI/CandidateExperience/fr/sites/CX_1001/job/210765547/"
        "?utm_medium=jobshare",
        "jpmc.fa.oraclecloud.com/sites/CX_1001/job/210765547",
    ),
    (
        "https://jpmc.fa.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1001/job/210765547",
        "jpmc.fa.oraclecloud.com/sites/CX_1001/job/210765547",
    ),
    # Lever, Ashby : l'annonce et son formulaire.
    ("https://jobs.lever.co/spotify/abc-123/apply", "jobs.lever.co/spotify/abc-123"),
    ("https://jobs.ashbyhq.com/openai/abc-123/application", "jobs.ashbyhq.com/openai/abc-123"),
    # LinkedIn : le numéro, quel que soit le pays.
    ("https://fr.linkedin.com/jobs/view/quant-intern-at-acme-4312345678", "linkedin:4312345678"),
    ("https://www.linkedin.com/jobs/view/4312345678/?trk=x", "linkedin:4312345678"),
    # Ailleurs : l'adresse, sans ce qui ne sert qu'à suivre le visiteur.
    (
        "https://WWW.Example.com/Careers/Job-42/?utm_source=x&team=quant&fbclid=abc#apply",
        "example.com/Careers/Job-42?team=quant",
    ),
    # Un paramètre qui peut désigner l'annonce reste dans la clé.
    ("https://example.com/jobs?ref=1234&utm_medium=x", "example.com/jobs?ref=1234"),
    ("https://example.com/apply?source=linkedin&id=7", "example.com/apply?source=linkedin&id=7"),
    # Un chemin qui ressemble à Eightfold sans en être un garde toute son adresse.
    (
        "https://example.com/careers/job/2026/quant-intern",
        "example.com/careers/job/2026/quant-intern",
    ),
    ("https://example.com/careers/job/42", "example.com/careers/job/42"),
    ("https://example.com/jobs?id=42", "example.com/jobs?id=42"),
    ("example.com/jobs/42", "example.com/jobs/42"),
    # 105 — Amazon : ni la langue du site ni le titre en clair.
    (
        "https://www.amazon.jobs/en/jobs/10575291/supply-chain-manager-intern-summer-2027",
        "amazon.jobs/jobs/10575291",
    ),
    ("https://www.amazon.jobs/fr/jobs/10575291/supply-chain?cmpid=x", "amazon.jobs/jobs/10575291"),
    ("https://amazon.jobs/en-gb/jobs/10575291", "amazon.jobs/jobs/10575291"),
    # 105 — tal.net : sans le jeton de visite.
    (
        "https://morganstanley.tal.net/vx/lang-en-GB/mobile-0/brand-2/xf-a699564fc6be/candidate"
        "/so/pm/1/pl/1/opp/21771-2027-Investment-Management-Off-Cycle-Internship/en-GB",
        "morganstanley.tal.net/opp/21771",
    ),
    (
        "https://morganstanley.tal.net/vx/lang-en-GB/mobile-0/brand-2/candidate/so/pm/1/pl/1"
        "/opp/21771-2027-Investment-Management-Off-Cycle-Internship/en-GB",
        "morganstanley.tal.net/opp/21771",
    ),
    # 105 — Avature : sans le titre en clair.
    (
        "https://careers.twosigma.com/careers/JobDetail/New-York-AI-Research-Scientist-Intern/14096",
        "careers.twosigma.com/JobDetail/14096",
    ),
    (
        "https://careers.twosigma.com/careers/JobDetail/Autre-titre/14096?source=x",
        "careers.twosigma.com/JobDetail/14096",
    ),
    # 105 — D. E. Shaw : le numéro, pas le titre en clair ni sa casse.
    (
        "https://www.deshaw.com/careers/quantitative-analyst-intern-new-york-summer-2027-5890",
        "deshaw.com/careers/5890",
    ),
    ("https://www.deshaw.com/careers/Quantitative-Analyst-Intern-5890/", "deshaw.com/careers/5890"),
    ("https://www.deshaw.com/careers/choose-your-path", "deshaw.com/careers/choose-your-path"),
    # 105 — Société Générale : la même offre en français et en anglais.
    (
        "https://careers.societegenerale.com/offres-d-emploi/analyste-support-aux-operations-de-trading-2600032A-fr",
        "careers.societegenerale.com/offer/2600032A",
    ),
    (
        "https://careers.societegenerale.com/en/job-offers/trade-support-analyst-2600032A-en?utm_source=x",
        "careers.societegenerale.com/offer/2600032A",
    ),
    ("https://careers.societegenerale.com/stages", "careers.societegenerale.com/stages"),
    # 105 — Google Careers : le numéro, pas le titre ni les filtres de la recherche.
    (
        "https://www.google.com/about/careers/applications/jobs/results/"
        "121103710599160518-mba-intern-summer-2027?target_level=INTERN_AND_APPRENTICE&sort_by=date",
        "google.com/careers/121103710599160518",
    ),
    (
        "https://careers.google.com/jobs/results/121103710599160518/",
        "google.com/careers/121103710599160518",
    ),
    ("https://www.google.com/maps/place/x", "google.com/maps/place/x"),
    # 105 — Apple : ni la langue du site ni l'équipe filtrée.
    (
        "https://jobs.apple.com/en-us/details/200688136/internship-modem-functional-test?team=SFTWR",
        "jobs.apple.com/details/200688136",
    ),
    ("https://jobs.apple.com/fr-fr/details/200688136", "jobs.apple.com/details/200688136"),
    # … et l'adresse que le site lie lui-même porte le code du lieu après le numéro.
    (
        "https://jobs.apple.com/en-us/details/200686080-3715/manufacturing-design-program-manager-intern?team=STDNT",
        "jobs.apple.com/details/200686080",
    ),
    (
        "https://jobs.apple.com/en-us/details/200686080-3435/manufacturing-design-program-manager-intern",
        "jobs.apple.com/details/200686080",
    ),
    # 107 — Talentsoft : le numéro de l'offre, ni son titre en clair, ni la langue, ni la
    # forme d'adresse des flux du site.
    (
        "https://www.emploi.cea.fr/offre-de-emploi/emploi-stage-suivi-experimental-du-"
        "metabolisme-de-vegetaux-par-spectroscopie-infrarouge-h-f_42102.aspx",
        "emploi.cea.fr/offre/42102",
    ),
    (
        "https://www.emploi.cea.fr/offre-de-emploi/emploi-stage-titre-retouche_42102.aspx?LCID=1036",
        "emploi.cea.fr/offre/42102",
    ),
    (
        "https://www.emploi.cea.fr/Pages/Offre/detailoffre.aspx?idOffre=42102&idOrigine=502"
        "&LCID=1036&offerReference=2026-42102",
        "emploi.cea.fr/offre/42102",
    ),
    (
        "https://www.emploi.cea.fr/job/job-internship-infrared-spectroscopy_42102.aspx?LCID=2057",
        "emploi.cea.fr/offre/42102",
    ),
    (
        "https://www.emploi.cea.fr/offre-de-emploi/emploi-stage-suivi-experimental_41650.aspx",
        "emploi.cea.fr/offre/41650",
    ),
    (
        "https://jobs.groupe-psa.com/offre-de-emploi/emploi-stage-distillation-de-modeles_19686.aspx",
        "jobs.groupe-psa.com/offre/19686",
    ),
    (
        "https://www.emploi.cea.fr/pages/offre/DetailOffre.aspx?idoffre=42102",
        "emploi.cea.fr/offre/42102",
    ),
    # … et la page de liste du site garde son adresse.
    (
        "https://www.emploi.cea.fr/offre-de-emploi/liste-offres.aspx",
        "emploi.cea.fr/offre-de-emploi/liste-offres.aspx",
    ),
    # Une adresse en `_<n>.aspx` qui n'a pas la forme d'une offre Talentsoft garde la sienne :
    # deux annonces d'un autre site ASP.NET ne se confondent pas, une actualité n'est pas une offre.
    (
        "https://careers.example.com/JobDetail_2.aspx?JobID=101",
        "careers.example.com/JobDetail_2.aspx?JobID=101",
    ),
    (
        "https://careers.example.com/JobDetail_2.aspx?JobID=102",
        "careers.example.com/JobDetail_2.aspx?JobID=102",
    ),
    ("https://www.example.com/news/article_15.aspx", "example.com/news/article_15.aspx"),
    ("https://www.example.com/vacancies/role_15.aspx", "example.com/vacancies/role_15.aspx"),
    # G-Research : pas de numéro, le nom de page fait l'annonce (règle générale).
    (
        "https://www.gresearch.com/vacancies/hr-placement-year/",
        "gresearch.com/vacancies/hr-placement-year",
    ),
    # 105 — Jibe et autres : la langue de la page ne fait pas l'annonce.
    ("https://careers.sig.com/jobs/11620?lang=en-us", "careers.sig.com/jobs/11620"),
    ("https://careers.sig.com/jobs/11620", "careers.sig.com/jobs/11620"),
]
