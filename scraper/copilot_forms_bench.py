"""Banc des 30 vrais formulaires — quelle part d'un formulaire Greenhouse le copilote remplit.

    uv run python copilot_forms_bench.py record            # schémas et listes publics → bench/
    uv run python copilot_forms_bench.py run [--llm] [--rules all] --out mesure.json
    uv run python copilot_forms_bench.py report "libellé=mesure.json" …   # docs/COPILOT-BENCH.md

Les annonces sont dans `bench/forms.json` (choisies dans le catalogue Kairo). Pour chacune, le
banc garde deux fichiers PUBLICS : `schema.json` (API des job boards de Greenhouse) et
`survey.json` (le relevé que le script de page de l'extension fait du formulaire vide —
`extension/bench/survey.mjs`) ; par board, les listes de son bloc « Education »
(`bench/education/<board>.json`). Rien n'est envoyé, jamais ; aucune donnée d'une vraie
personne : le compte joué est fictif (`bench/ada/`).
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import time
import urllib.error
from datetime import UTC, datetime
from pathlib import Path

import yaml

import copilot_worker
from apply import attestation as att
from apply import copilot, greenhouse
from apply import profile as prof
from apply.greenhouse import apply_urls, fetch_education, fetch_schema
from apply.planner import _SELECT_TYPES, Planner, is_closed_sensitive

BENCH = Path(__file__).resolve().parent / "bench"
FORMS = BENCH / "forms"
EDUCATION = BENCH / "education"
# Rythme des appels à l'API publique : un toutes les demi-secondes.
PACE_S = 0.5


def manifest(path: Path = BENCH / "forms.json") -> list[dict]:
    return json.loads(path.read_text(encoding="utf-8"))["forms"]


def ref(form: dict) -> str:
    return f"{form['board']}/{form['id']}"


def form_dir(form: dict, root: Path = FORMS) -> Path:
    return root / f"{form['board']}-{form['id']}"


def record_schemas(forms: list[dict], root: Path = FORMS, *, fetch=fetch_schema) -> list[str]:
    """Écrit le schéma public de chaque annonce ; rend celles que l'API ne sert plus (404),
    sans rien écrire pour elles. Toute autre panne remonte : une annonce n'est jamais dite
    disparue sur une coupure de réseau."""
    gone: list[str] = []
    for form in forms:
        try:
            schema = fetch(form["board"], form["id"])
        except urllib.error.HTTPError as e:
            if e.code != 404:
                raise
            gone.append(ref(form))
            continue
        out = form_dir(form, root)
        out.mkdir(parents=True, exist_ok=True)
        (out / "schema.json").write_text(
            json.dumps(schema, ensure_ascii=False, indent=1) + "\n", encoding="utf-8"
        )
    return gone


def education_lists(form: dict, root: Path = EDUCATION) -> dict | None:
    """Les listes relevées du bloc « Education » du board de cette annonce, s'il en a un."""
    path = root / f"{form['board']}.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else None


def record_education(
    forms: list[dict],
    root: Path = EDUCATION,
    *,
    forms_root: Path = FORMS,
    profile: dict,
    fetch=fetch_education,
) -> list[str]:
    """Écrit, une fois par board dont une page pose le bloc « Education », les listes que le
    worker lirait pour ce compte (diplômes, disciplines, écoles trouvées pour les noms d'école
    du profil) — par la même fonction que lui. Rend les boards relevés."""
    done: list[str] = []
    for form in forms:
        if form["board"] in done:
            continue
        survey = json.loads((form_dir(form, forms_root) / "survey.json").read_text("utf-8"))
        lists = copilot_worker._education_lists(survey, form["board"], profile, fetch)
        if lists is None:
            continue
        root.mkdir(parents=True, exist_ok=True)
        (root / f"{form['board']}.json").write_text(
            json.dumps(lists, ensure_ascii=False, indent=1) + "\n", encoding="utf-8"
        )
        done.append(form["board"])
    return done


# --------------------------------------------------------------------------- #
# Le compte joué : « Ada Martin », fictive, profil complet
# --------------------------------------------------------------------------- #
ADA = BENCH / "ada"
# Documents fictifs que le profil du banc désigne par un repère (jamais un chemin de machine).
_DOCUMENTS = {
    "__CV__": prof.ROOT / "extension" / "tests" / "e2e" / "ada" / "ada-martin-cv.pdf",
    "__TRANSCRIPT__": ADA / "ada-martin-transcript.pdf",
}


def bench_profile(path: Path = ADA / "profile.yaml") -> dict:
    """Le profil fictif du banc, admis par la liste blanche (`closed_profile`), ses documents
    résolus vers les fichiers fictifs du dépôt."""
    profile = yaml.safe_load(path.read_text(encoding="utf-8"))
    documents = profile.get("documents") or {}
    for name, value in documents.items():
        if value in _DOCUMENTS:
            documents[name] = str(_DOCUMENTS[value])
    return prof.closed_profile(profile)


def bench_bank(path: Path = ADA / "answers.md") -> dict:
    return prof.load_answer_bank(path)


# --------------------------------------------------------------------------- #
# Mesure : un formulaire dans le vrai cerveau
# --------------------------------------------------------------------------- #
def _you_reason(f: dict) -> str | None:
    """Pourquoi un champ est « à toi », ou None s'il porte une réponse à écrire. Miroir de
    `youReason` (app/src/lib/copilot.ts, spec § 7.4) — à tenir d'accord avec lui."""
    kind, value = f.get("kind"), f.get("value")
    blank = value in ("", None, [])
    if kind == "attestation":
        journal = f.get("attestation") or {}
        ruled = (
            journal.get("rule") in ("check", "leave")
            and any(t in att.TYPES for t in journal.get("types") or [])
            and not f.get("edited")
        )
        unticked_by_person = bool(f.get("edited")) and value is not True and not value
        return None if ruled or unticked_by_person else "attestation"
    if kind == "sensitive":
        if not is_closed_sensitive(f):
            return "local"  # ouverte : sa réponse ne vit pas dans le dossier
        answered = isinstance(value, str) and value in (f.get("options") or [])
        return None if answered else "no_answer"
    if kind == "file":
        return "no_file" if blank and not f.get("filename") else None
    return "no_answer" if blank else None


def state_of(f: dict) -> str:
    """L'état d'un champ tel que le panneau le montrera : « sure », « check » (à vérifier) ou
    « empty » (« à toi » : rien à écrire, ou réservé à la personne). Miroir de `fieldState`."""
    if _you_reason(f):
        return "empty"
    # Un document que le cerveau dit « à valider » (formulaire inconnu) n'est jamais tenu pour sûr.
    if f.get("kind") == "file" and f.get("flag") == "a_valider" and not f.get("edited"):
        return "check"
    # Une réponse sensible fermée déduite (confiance moyenne, ex. droit au travail tiré des pays
    # déclarés, apply/work_rights.py) n'est pas sa réponse à CETTE question : à vérifier.
    if f.get("kind") == "sensitive" and f.get("confidence") == "medium" and not f.get("edited"):
        return "check"
    if f.get("kind") in ("sensitive", "file", "attestation") or f.get("edited"):
        return "sure"
    if f.get("kind") == "free_text":
        return "check"
    return "sure" if f.get("confidence") == "high" and f.get("flag") != "a_valider" else "check"


def optional_of(f: dict) -> bool:
    """Facultatif laissé vide : le panneau le sort du compte « à régler » (contrat du 09/10,
    `panelFields`). Jamais une question sensible, une case de consentement ni un document."""
    return _you_reason(f) == "no_answer" and not f.get("required") and f.get("kind") != "sensitive"


def tally(rows: list[dict]) -> dict:
    by_state = {s: sum(1 for r in rows if r["state"] == s) for s in ("sure", "check", "empty")}
    required = [r for r in rows if r["required"]]
    return {
        "fields": len(rows),
        **by_state,
        "optional": sum(1 for r in rows if r.get("optional")),
        "required": len(required),
        "required_filled": sum(1 for r in required if r["state"] != "empty"),
    }


def measure(
    form: dict,
    *,
    schema: dict | None,
    survey: dict,
    profile: dict,
    bank: dict,
    llm=None,
    rules: dict | None = None,
    education: dict | None = None,
) -> dict:
    """Un formulaire passé dans le cerveau du copilote (`copilot.resolve`) : une ligne par
    champ non caché du dossier, son état, et les comptes du formulaire. `rules` : les règles
    de cases de consentement du compte joué (aucune : aucune case cochée). `education` : les
    listes du bloc « Education » du board. `llm` : le modèle, pour les textes libres et le
    choix au jugement des listes (aucun : ni l'un ni l'autre)."""
    url = form.get("form_url") or apply_urls(form["board"], form["id"])[1]
    dossier = copilot.resolve(
        Planner(profile, bank, llm=llm),
        survey=survey,
        schema=schema,
        token=form["board"],
        job_id=str(form["id"]),
        url=url,
        attestation=rules,
        education=education,
    )
    rows = [
        {
            "key": f["key"],
            "label": f.get("label") or "",
            "type": f.get("type") or "",
            "kind": f.get("kind") or "",
            "class": f.get("class") or "",
            "required": bool(f.get("required")),
            "state": state_of(f),
            "optional": optional_of(f),
            "on_page": bool(f.get("survey_key")),
            "options": len(f.get("options") or []),
            "source": str(f.get("source") or ""),
            # Pour la relecture à la main seulement (`review`) : jamais dans le fichier gardé.
            "_value": f.get("value"),
            "_why": (f.get("advice") or {}).get("why"),
        }
        for f in dossier["fields"]
        if f.get("kind") != "hidden"
    ]
    for r in rows:
        r["motif"] = motif(r) if r["state"] == "empty" else None
    job = dossier.get("job") or {}
    return {
        "ref": ref(form),
        "company": str(job.get("company") or "").strip(),
        "title": str(job.get("title") or "").strip(),
        "location": job.get("location"),
        "rows": rows,
        "counts": tally(rows),
    }


# --------------------------------------------------------------------------- #
# Motifs : pourquoi un champ reste vide, et ce qu'il faudrait
# --------------------------------------------------------------------------- #
# identifiant → (titre, où en est le copilote et ce qu'il faudrait) — état au lot 2 (190bffe) :
# le rapport montre les comptes de chaque mesure à côté.
MOTIFS: dict[str, tuple[str, str]] = {
    "education_block": (
        "Bloc « Education » de Greenhouse (école, diplôme, discipline, dates)",
        "Fermé par le premier lot : école par la recherche du board (alias du profil), diplôme "
        "et discipline dans les listes du board, mois et années depuis le profil. À surveiller : "
        "ces listes viennent d'une API à part ; si elle ne répond pas, le bloc redevient vide.",
    ),
    "employment_block": (
        "Bloc « Expérience » de Greenhouse (employeur, poste, dates)",
        "Même gabarit que le bloc Education, pas encore traité. `employment.current` est une "
        "phrase libre (« EPFL — Teaching Assistant ») : il faut la rubrique structurée que "
        "kcop-s1 propose (`employment.positions` : employeur, intitulé, dates), puis le même "
        "remplissage par règle. Premier motif de requis vide qui ne dépend que d'une décision.",
    ),
    "cover_letter": (
        "Lettre de motivation (fichier)",
        "Presque toujours facultative, et hors du compte « à régler ». Requise (1 formulaire) : "
        "une rubrique `documents.cover_letter`, ou la zone « Enter manually » remplie par un "
        "texte rédigé, à vérifier.",
    ),
    "documents": (
        "Relevé de notes et autres documents à déposer",
        "Depuis le lot 2, un champ de fichier ne reçoit plus jamais un texte. Reste à brancher "
        "`documents.transcript` (dans le profil, lu par aucune règle) sur les questions de "
        "fichier « transcript / academic record ».",
    ),
    "followup": (
        "Précisions conditionnelles (« If other, please specify »)",
        "Hors du compte « à régler » depuis le premier lot, plus jamais remplies d'office "
        "depuis le second. Reste à les relier à leur question mère, pour les poser seulement si "
        "« Other » ou « Yes » y a été choisi.",
    ),
    "eeo": (
        "Questions démographiques hors des cinq réponses du profil",
        "Le lot 2 reconnaît « Are you Hispanic/Latino? » (9 formulaires) et y met la réponse du "
        "profil. Restent le statut militaire et « LGBTQ+ » (Robinhood) : une réponse fermée par "
        "défaut dans le profil.",
    ),
    "work_auth": (
        "Droit au travail et visa non résolus",
        "Le lot 2 lit les options en phrases, « eligible / permission to work in… » et le pays "
        "nommé dans la question. Restent les annonces dont le lieu ne dit pas le pays (« In-"
        "Office », « San Francisco - SF9 », « Hybrid - San Francisco, CA », « Chicago; New "
        "York »), les listes à trois branches et le statut de citoyenneté. Jamais deviné, jamais "
        "confié au modèle : le pays du poste pourrait venir de l'offre du catalogue.",
    ),
    "identity": (
        "Identité d'usage (prénom d'usage, pronoms, nom légal, prononciation)",
        "Le lot 2 reprend le prénom du profil quand le prénom d'usage est requis (à vérifier). "
        "Restent les pronoms et le nom d'usage : des rubriques facultatives du profil, jamais "
        "déduites.",
    ),
    "consent": (
        "Consentements, accusés de lecture, politiques à accepter",
        "Posés à la personne par conception, cochés seulement par la règle de son compte. Avec "
        "le onzième type du lot 2 (« accusé de lecture »), les règles en ferment 24 sur 36 ; le "
        "modèle en tranche 2, qui sont en fait des déclarations. Restent 10 : des Oui / Non de "
        "certification, un enregistrement d'entretien, des conditions générales, une clause "
        "d'arbitrage — hors des règles par conception.",
    ),
    "grades": (
        "Notes : GPA, échelle, mention, SAT / ACT",
        "Le premier lot convertit la moyenne vers une tranche et son échelle, avec la raison "
        "affichée (HRT, IMC). Restent : les mentions (« academic performance rating » d'Optiver "
        "et d'IMC), les trois GPA de SpaceX (un par diplôme), et SAT / ACT — une rubrique du "
        "profil, et l'option « did not take » sinon. Jamais le modèle.",
    ),
    "studies": (
        "Études demandées par une liste maison (année de diplôme, année d'étude, diplôme, école)",
        "Le lot 2 les remplit par règle écrite, sans modèle : année, mois, saison ou période de "
        "fin d'études, diplôme préparé. Le modèle garde l'année d'étude, le lieu du lycée et "
        "l'école à reconfirmer. Reste la liste de 400 écoles de Jump Trading, tronquée.",
    ),
    "hear_about": (
        "« Comment as-tu connu l'entreprise ? »",
        "Choisi par le modèle, qui le dit (« Ton profil ne le dit pas ») et répond la même "
        "chose d'un formulaire à l'autre depuis le lot 2. La source reste inventée : la rubrique "
        "`application.source_default` proposée par kcop-s1 en ferait un fait.",
    ),
    "location_pref": (
        "Bureau ou lieu préféré",
        "Le modèle prend le lieu de l'annonce quand il est dans la liste ; les choix suivants "
        "sont des estimations dites comme telles. Une liste ordonnée de villes dans le profil "
        "en ferait des faits.",
    ),
    "availability": (
        "Disponibilité : date de début, durée, cohorte, présence au bureau",
        "Le modèle répond d'après `earliest_start` et les fenêtres du profil, y compris quand "
        "la réponse élimine la candidature (« None of these dates work for me ») : à vérifier, "
        "à juste titre. Restent les « I confirm my availability… », tenues pour des attestations.",
    ),
    "residence": (
        "Lieu de résidence (pays, région, État, code postal)",
        "Le lot 2 répond par règle au pays de résidence et à « located in the EU / in London ». "
        "Restent le code postal (à ajouter au profil) et les listes d'États américains sans "
        "option « hors des États-Unis » : le modèle y choisit un État, ce qui est faux pour qui "
        "n'y vit pas — à laisser à la personne.",
    ),
    "other_offers": (
        "Autres offres, échéances, processus en cours",
        "Le modèle répond « No » en le disant sans appui. Une réponse par défaut réglable dans "
        "le profil en ferait un fait ; le texte libre associé reste vide.",
    ),
    "prior_relationship": (
        "Déjà candidat, déjà employé, déjà passé en entretien ici",
        "Le modèle répond « No », d'après `employment` quand il le peut. Kairo sait mieux : les "
        "candidatures du Pipeline pour cette entreprise diraient « déjà candidat » par règle.",
    ),
    "employer": (
        "Employeur actuel ou précédent, intitulé du poste, expérience de stage",
        "`employment.current` existe mais « current or previous employer », « current company » "
        "et « job title » ne sont pas reconnues. La rubrique `employment.positions` proposée "
        "par kcop-s1 les fermerait avec le bloc Expérience.",
    ),
    "declaration": (
        "Déclarations (conflit d'intérêts, proche d'un officiel, âge, non-concurrence, salaire)",
        "Au jugement du modèle, en « à vérifier », par décision de Ben du 09/10 : c'est la "
        "personne qui relit et envoie. Chaque réponse dit qu'elle est sans appui. Restent les "
        "choix multiples de conformité (Databricks) et le texte libre de non-concurrence (Jump "
        "Trading).",
    ),
    "skills": (
        "Compétences : langages de programmation, niveaux, langues parlées, affiliations",
        "Le lot 2 lit `spoken_languages`. Pour le reste le profil n'a aucune rubrique : le "
        "modèle estime des mois d'expérience par langage, en le disant, et pas de façon stable "
        "d'une mesure à l'autre. La rubrique `skills` proposée par kcop-s1 calculerait la durée.",
    ),
    "interest": (
        "Préférences de poste : équipe, domaine, 1er / 2e / 3e choix",
        "Du jugement : le modèle choisit d'après l'intitulé de l'offre, ou « No preference » "
        "quand la liste l'offre. Une rubrique d'intérêts dans le profil en ferait des faits.",
    ),
    "links": (
        "Liens supplémentaires",
        "Facultatif, hors du compte « à régler » : proposer un lien du profil qui n'est pas déjà "
        "demandé ailleurs dans le formulaire.",
    ),
    "free_text": (
        "Questions ouvertes propres à l'employeur (aucun bloc de réponse ne correspond)",
        "Rédaction par le modèle à partir du CV et de l'annonce, toujours « à vérifier » ; vide "
        "quand la question demande un avis que le profil ne contient pas.",
    ),
    "degree_gate": (
        "Offre réservée master / doctorat (le formulaire exige un diplôme au-dessus du profil)",
        "Rien à remplir : le copilote ne déclare jamais un diplôme que le profil n'a pas, et le "
        "dossier le signale déjà. À sortir du catalogue d'un compte bachelor en amont.",
    ),
    "other": ("Autres", "À lire une par une."),
}

_EDUCATION_KEY = re.compile(r"^page:(school|degree|discipline|(start|end)-(month|year))--\d+$")
_EMPLOYMENT_KEY = re.compile(
    r"^page:(company-name|title|(start|end)-date-(month|year)|current-role)-\d+$"
)
_TEXT_TYPES = ("input_text", "textarea")
# Dans l'ordre : le premier motif dont la règle lit le libellé l'emporte.
_BY_LABEL: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "eeo",
        re.compile(
            r"hispanic|latino|gender|\brace\b|ethnic|veteran|military|disabilit|lgbtq|"
            r"sexual orientation"
        ),
    ),
    (
        "identity",
        re.compile(
            r"pronoun|preferred (first |last )?name|legal name|name pronunciation|whole selves"
        ),
    ),
    (
        "work_auth",
        re.compile(
            r"eligible to work|authori[sz]ed to work|right to work|permission to work|"
            r"sponsor|\bvisa\b|citizenship|immigration"
        ),
    ),
    ("availability", re.compile(r"confirm my availability|when would you be (able|available) to")),
    (
        "declaration",
        re.compile(
            r"government official|close relative|financial interest|senior leader|"
            r"personal/familial|essential functions|18 years|non-compete|notice period|"
            r"salary|compensation|whether any of the (below|following)"
        ),
    ),
    (
        "consent",
        re.compile(
            r"privacy|terms and conditions|code of conduct|conduct policy|notice at collection|"
            r"processing of personal data|ai policy|\bi (understand|acknowledge|certify|consent)|"
            r"confirm receipt|check & confirm|confirm and agree|one role/location at a time"
        ),
    ),
    (
        "grades",
        re.compile(
            r"\bgpa\b|grade point|academic performance|\bsat\b|\bact\b|standardized test|"
            r"grading system"
        ),
    ),
    (
        "hear_about",
        re.compile(r"how did you (first )?(hear|connect|learn)|hear about|where have you learned"),
    ),
    (
        "location_pref",
        re.compile(
            r"location preference|preferred .{0,20}office|office location|other locations|"
            r"two office locations"
        ),
    ),
    (
        "other_offers",
        re.compile(
            r"\boffers?\b|deadline|interview process|in process with other|recruiting timeline"
        ),
    ),
    (
        "prior_relationship",
        re.compile(
            r"previously (applied|worked|been employed)|have you (ever )?(worked|applied|"
            r"interviewed)|employment history|worked (for|at)|applied to (this|and completed)|"
            r"interviewed (with|for)"
        ),
    ),
    ("degree_gate", re.compile(r"\b(master.?s|ms) or ph\.?d")),
    (
        "studies",
        re.compile(
            r"graduat|year of (your )?stud|enrollment status|degree are you|final year|majoring|"
            r"current school|university you currently attend|high school|secondary school|"
            r"secondary major|further education|academic requirements|field of study|"
            r"\bdegree\b"
        ),
    ),
    (
        "availability",
        re.compile(
            r"availab|start (your|an) internship|able to start|cohort|term\(s\)|intern season|"
            r"which dates|winter 2027 or summer|able to work|able and willing|work out of|"
            r"on-site|relocat|full-time role"
        ),
    ),
    (
        "residence",
        re.compile(
            r"resid|located in|zip code|what country|currently situated|state or canadian province"
        ),
    ),
    (
        "employer",
        re.compile(
            r"employer|current company|job title|internship or co-op experience|first internship"
        ),
    ),
    (
        "skills",
        re.compile(
            r"programming language|coding language|languages you speak|experience (in|with)|"
            r"proficient|ai tools|student groups"
        ),
    ),
    (
        "interest",
        re.compile(
            r"interested in|most excited|area of interest|second choice|third choice|"
            r"primary team|program preference|important factors|considered for"
        ),
    ),
    ("links", re.compile(r"additional link|other links|website|portfolio")),
)
# Motifs qu'une case ou une attestation peut porter malgré sa forme : son libellé dit un fait.
_FACTS = ("eeo", "work_auth", "availability", "declaration", "consent")
_FOLLOWUP = re.compile(
    r"^if (other|yes|\(f\) other|applicable|residing|current year|latest field)\b|"
    r"^if you (selected|said|answered)\b|^please specify$|^other student group|"
    r"\bif you (do|did) not see your \w+ listed"
)


def motif(row: dict) -> str:
    """Le motif d'un champ que le copilote n'a pas rempli (clé de `MOTIFS`). Par règles
    écrites sur la clé, la nature et le libellé du champ — dans cet ordre."""
    key, label = str(row.get("key") or ""), str(row.get("label") or "").lower()
    if _EDUCATION_KEY.match(key):
        return "education_block"
    if _EMPLOYMENT_KEY.match(key):
        return "employment_block"
    if row.get("type") == "input_file":
        return "cover_letter" if "cover" in f"{key} {label}" else "documents"
    if _FOLLOWUP.search(label) and (row.get("type") in _TEXT_TYPES or not row.get("required")):
        return "followup"
    if row.get("class") == "eeo" or key.startswith("demographic_"):
        return "eeo"
    # Une case, une liste à UNE option, ou ce que le cerveau tient pour une attestation : un
    # accusé de lecture, sauf si son libellé dit un fait (disponibilité, déclaration…).
    box = row.get("kind") == "attestation" or (
        row.get("type") in _SELECT_TYPES and row.get("options") == 1
    )
    for name, rx in _BY_LABEL:
        if box and name not in _FACTS:
            continue
        if rx.search(label):
            return name
    if box:
        return "consent"
    if row.get("class") == "work_auth":
        return "work_auth"
    if row.get("type") == "textarea" or row.get("kind") == "free_text":
        return "free_text"
    return "other"


# --------------------------------------------------------------------------- #
# Vue d'ensemble
# --------------------------------------------------------------------------- #
MAX_EXAMPLES = 3
_NATURE = {
    "multi_value_single_select": "liste",
    "multi_value_multi_select": "choix multiple",
    "input_text": "texte",
    "textarea": "texte long",
    "input_file": "fichier",
    "checkbox": "case",
}


def _example(company: str, r: dict) -> str:
    label = r["label"] if len(r["label"]) <= 140 else r["label"][:137].rstrip() + "…"
    nature = _NATURE.get(r["type"], r["type"])
    if r.get("options"):
        nature += f", {r['options']} option" + ("s" if r["options"] > 1 else "")
    return f"{company} — « {label} » ({nature})"


def _examples(found: list[tuple[str, dict]]) -> list[str]:
    """Quelques exemples d'un motif : d'abord une entreprise ET un libellé différents à chaque
    fois, puis seulement un libellé différent."""
    picked: list[tuple[str, dict]] = []
    for distinct_company in (True, False):
        for company, r in found:
            if len(picked) == MAX_EXAMPLES:
                break
            if any(r["label"] == seen["label"] for _, seen in picked):
                continue
            if distinct_company and any(company == c for c, _ in picked):
                continue
            picked.append((company, r))
    return [_example(company, r) for company, r in picked]


def aggregate(results: list[dict]) -> dict:
    """Les comptes de tous les formulaires, et les motifs des champs vides du plus fréquent au
    plus rare, chacun avec quelques exemples."""
    # (Une mesure d'avant le contrat des facultatifs n'a pas ce compte : zéro.)
    totals = {k: sum(r["counts"].get(k, 0) for r in results) for k in tally([])}
    ready = sum(1 for r in results if r["counts"]["required_filled"] == r["counts"]["required"])
    by_motif: dict[str, dict] = {}
    for res in results:
        for r in res["rows"]:
            if r["state"] != "empty":
                continue
            # Reclassé avec les règles du jour : une mesure gardée suit le classement courant.
            name = motif(r)
            m = by_motif.setdefault(
                name, {"motif": name, "count": 0, "required": 0, "forms": set(), "examples": []}
            )
            m["count"] += 1
            m["required"] += int(r["required"])
            m["forms"].add(res["ref"])
            m["examples"].append((res.get("company") or res["ref"], r))
    motifs = sorted(by_motif.values(), key=lambda m: (-m["count"], m["motif"]))
    for m in motifs:
        m["forms"] = len(m["forms"])
        m["examples"] = _examples(m["examples"])
    return {"totals": {"forms": len(results), **totals, "forms_ready": ready}, "motifs": motifs}


# --------------------------------------------------------------------------- #
# Rapport : une colonne par mesure
# --------------------------------------------------------------------------- #
TOP = 15
BEGIN, END = "<!-- banc:début -->", "<!-- banc:fin -->"


def _pct(part: int, whole: int) -> str:
    return f"{100 * part / whole:.1f}".replace(".", ",") + " %" if whole else "—"


def render(runs: list[dict]) -> str:
    """Le bloc chiffré du rapport pour une ou plusieurs mesures (`{"label", "results"}`), dans
    l'ordre donné : taux global, détail par formulaire, puis les motifs de champs vides —
    classés sur la PREMIÈRE mesure, pour qu'un avant / après garde les mêmes lignes. Une
    mesure marquée `summary_only` ne figure qu'au taux global."""
    head = (
        "| Mesure | Champs | Remplis | dont sûrs | dont à vérifier | Vides "
        "| dont facultatifs hors compte | Requis remplis | Formulaires prêts |"
    )
    out = ["### Taux global", "", head, "|---|---|---|---|---|---|---|---|---|"]
    for run in runs:
        t = aggregate(run["results"])["totals"]
        filled = t["sure"] + t["check"]
        out.append(
            f"| {run['label']} | {t['fields']} | {filled} ({_pct(filled, t['fields'])}) "
            f"| {t['sure']} | {t['check']} | {t['empty']} | {t['optional']} "
            f"| {t['required_filled']} / {t['required']} "
            f"({_pct(t['required_filled'], t['required'])}) | {t['forms_ready']} / {t['forms']} |"
        )

    runs = [run for run in runs if not run.get("summary_only")]
    labels = [run["label"] for run in runs]
    views = [aggregate(run["results"]) for run in runs]
    out += ["", "### Par formulaire", "", "Champs remplis / champs · requis remplis / requis.", ""]
    out.append(f"| Formulaire | Entreprise — poste | {' | '.join(labels)} |")
    out.append("|---|---|" + "---|" * len(runs))
    by_ref = [{res["ref"]: res for res in run["results"]} for run in runs]
    for first in runs[0]["results"]:
        cells = []
        for known in by_ref:
            c = (known.get(first["ref"]) or {}).get("counts")
            cells.append(
                f"{c['sure'] + c['check']} / {c['fields']} · requis "
                f"{c['required_filled']} / {c['required']}"
                if c
                else "—"
            )
        name = f"{first.get('company') or '?'} — {first.get('title') or '?'}"
        out.append(f"| {first['ref']} | {name} | {' | '.join(cells)} |")

    motifs = [{m["motif"]: m for m in view["motifs"]} for view in views]
    names = list(motifs[0])
    names += sorted({n for found in motifs[1:] for n in found} - set(names))
    out += ["", f"### Top {TOP} des motifs de champs vides", ""]
    out += ["Champs vides (dont requis) ; classés sur la première mesure.", ""]
    out.append(f"| # | Motif | {' | '.join(labels)} | Formulaires |")
    out.append("|---|---|" + "---|" * (len(runs) + 1))
    for rank, name in enumerate(names[:TOP], 1):
        cells = [
            f"{found[name]['count']} ({found[name]['required']})" if name in found else "0"
            for found in motifs
        ]
        forms = motifs[0].get(name, {}).get("forms", 0)
        out.append(f"| {rank} | {MOTIFS[name][0]} | {' | '.join(cells)} | {forms} |")
    for rank, name in enumerate(names[:TOP], 1):
        title, need = MOTIFS[name]
        examples = next(found[name]["examples"] for found in motifs if name in found)
        out += ["", f"#### {rank}. {title}", "", *(f"- {e}" for e in examples), ""]
        out.append(f"Ce qu'il faudrait : {need}")
    rest = [
        f"{MOTIFS[n][0]} ({' → '.join(str(f[n]['count'] if n in f else 0) for f in motifs)})"
        for n in names[TOP:]
    ]
    if rest:
        out += ["", "Motifs suivants : " + " ; ".join(rest) + "."]
    return "\n".join(out)


def splice(doc: str, block: str) -> str:
    """Le document, son bloc chiffré remplacé (entre les repères) ; le reste n'est pas touché."""
    head, _, tail = doc.partition(BEGIN)
    if not tail or END not in tail:
        raise ValueError(f"repères {BEGIN} … {END} absents du document")
    return f"{head}{BEGIN}\n{block}\n{END}{tail.partition(END)[2]}"


# --------------------------------------------------------------------------- #
# Commandes
# --------------------------------------------------------------------------- #
ALL_RULES = {"choices": dict.fromkeys(att.TYPES, "check"), "wordings": {}}


def run_all(forms: list[dict], *, llm=None, rules: dict | None = None, log=print) -> list[dict]:
    profile, bank = bench_profile(), bench_bank()
    results = []
    for form in forms:
        folder = form_dir(form)
        schema = json.loads((folder / "schema.json").read_text(encoding="utf-8"))
        survey = json.loads((folder / "survey.json").read_text(encoding="utf-8"))
        res = measure(
            form,
            schema=schema,
            survey=survey,
            profile=profile,
            bank=bank,
            llm=llm,
            rules=rules,
            education=education_lists(form),
        )
        res |= {"sector": form.get("sector"), "region": form.get("region")}
        c = res["counts"]
        log(
            f"  {res['ref']:24} {c['sure'] + c['check']:3} / {c['fields']:3} remplis "
            f"({c['sure']} sûrs, {c['check']} à vérifier) · requis "
            f"{c['required_filled']} / {c['required']}"
        )
        results.append(res)
    return results


def dump(meta: dict, results: list[dict]) -> str:
    """Le fichier d'une mesure. Seuls les champs qui ne sont pas « sûrs » gardent leur ligne
    (les autres sont dans les comptes), une ligne de fichier par champ : des libellés publics,
    jamais une valeur."""
    forms = []
    for res in results:
        head = json.dumps({k: v for k, v in res.items() if k != "rows"}, ensure_ascii=False)
        rows = [
            json.dumps({k: v for k, v in r.items() if not k.startswith("_")}, ensure_ascii=False)
            for r in res["rows"]
            if r["state"] != "sure"
        ]
        forms.append(head[:-1] + ', "rows": [\n   ' + ",\n   ".join(rows) + "\n  ]}")
    body = ",\n  ".join(forms)
    return f'{{"meta": {json.dumps(meta)},\n "results": [\n  {body}\n ]}}\n'


def review(results: list[dict]) -> str:
    """Ce que le copilote écrirait, champ par champ, pour la relecture à la main (une ligne :
    annonce, état, source, libellé, valeur, raison). Profil fictif : rien de personnel — mais
    ce fichier ne se garde pas dans le dépôt."""
    lines = []
    for res in results:
        for r in res["rows"]:
            if r["state"] == "empty":
                continue
            value = " ".join(str(r.get("_value")).split())[:160]
            cells = (res["ref"], r["state"], r["source"], r["label"][:160], value, r.get("_why"))
            lines.append("\t".join(str(c or "") for c in cells))
    return "\n".join(lines) + "\n"


def _git_head() -> str:
    done = subprocess.run(  # noqa: S603, S607 — commande fixe
        ["git", "rev-parse", "--short", "HEAD"], capture_output=True, text=True, cwd=BENCH
    )
    return done.stdout.strip()


def main() -> None:
    ap = argparse.ArgumentParser(description="Banc des 30 vrais formulaires du copilote.")
    sub = ap.add_subparsers(dest="cmd", required=True)
    rec = sub.add_parser("record", help="relève les schémas publics et les listes Education")
    rec.add_argument("--what", choices=("all", "schemas", "education"), default="all")
    run = sub.add_parser("run", help="mesure : chaque formulaire dans le cerveau du copilote")
    run.add_argument("--out", type=Path, help="fichier JSON de la mesure")
    run.add_argument("--llm", action="store_true", help="avec le modèle (claude-cli, abonnement)")
    run.add_argument(
        "--rules", choices=("none", "all"), default="none", help="cases de consentement du compte"
    )
    run.add_argument("--only", help="<board>/<id> : un seul formulaire")
    run.add_argument("--review", type=Path, help="fichier de relecture (valeurs écrites)")
    rep = sub.add_parser("report", help="écrit le bloc chiffré de docs/COPILOT-BENCH.md")
    rep.add_argument(
        "runs",
        nargs="+",
        help="« libellé=fichier.json », dans l'ordre des colonnes ; « +libellé=… » : cette "
        "mesure ne figure qu'au taux global",
    )
    rep.add_argument("--doc", type=Path, default=prof.ROOT / "docs" / "COPILOT-BENCH.md")
    args = ap.parse_args()

    if args.cmd == "record":

        def paced(fn):
            def call(*a, **kw):
                time.sleep(PACE_S)
                return fn(*a, **kw)

            return call

        if args.what in ("all", "schemas"):
            gone = record_schemas(manifest(), fetch=paced(fetch_schema))
            print(f"schémas : {len(manifest()) - len(gone)} ; disparues : {gone or 'aucune'}")
        if args.what in ("all", "education"):
            get = paced(greenhouse._get_json)
            boards = record_education(
                manifest(),
                profile=bench_profile(),
                fetch=lambda token, names: fetch_education(token, names, get=get),
            )
            print(f"listes Education : {len(boards)} boards ({', '.join(boards)})")
    elif args.cmd == "run":
        client = None
        if args.llm:
            from scoring import llm

            # Le banc joue un compte fictif mais tourne sur le Mac du propriétaire : son
            # abonnement (claude-cli), jamais un backend facturé.
            client = llm.ClaudeCLIClient(llm.default_model())
        forms = [f for f in manifest() if not args.only or ref(f) == args.only]
        results = run_all(forms, llm=client, rules=ALL_RULES if args.rules == "all" else None)
        t = aggregate(results)["totals"]
        filled = t["sure"] + t["check"]
        print(
            f"{t['forms']} formulaires, {t['fields']} champs : {filled} remplis "
            f"({_pct(filled, t['fields'])}), requis {t['required_filled']} / {t['required']} "
            f"({_pct(t['required_filled'], t['required'])}), prêts {t['forms_ready']}"
        )
        if client:
            print(
                f"modèle {client.model} : {client.stats.calls} appels, "
                f"{len(client.stats.errors)} erreurs"
            )
        if args.review:
            args.review.write_text(review(results), encoding="utf-8")
        if args.out:
            meta = {
                "at": datetime.now(UTC).isoformat(timespec="seconds"),
                "head": _git_head(),
                "llm": client.model if client else None,
                "rules": args.rules,
            }
            if client:
                meta |= {"llm_calls": client.stats.calls, "llm_errors": len(client.stats.errors)}
            args.out.parent.mkdir(parents=True, exist_ok=True)
            args.out.write_text(dump(meta, results), encoding="utf-8")
    else:
        runs = []
        for spec in args.runs:
            label, _, path = spec.partition("=")
            data = json.loads(Path(path).read_text(encoding="utf-8"))
            runs.append(
                {
                    "label": label.removeprefix("+"),
                    "results": data["results"],
                    "summary_only": label.startswith("+"),
                }
            )
        args.doc.write_text(
            splice(args.doc.read_text(encoding="utf-8"), render(runs)), encoding="utf-8"
        )
        print(f"{args.doc} : bloc chiffré réécrit ({len(runs)} mesure(s))")


if __name__ == "__main__":
    main()
