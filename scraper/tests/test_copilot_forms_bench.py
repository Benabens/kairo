"""Banc des 30 vrais formulaires (`copilot_forms_bench.py`, docs/COPILOT-BENCH.md).

Le banc passe de vrais formulaires Greenhouse (schéma public de l'API + relevé de la page par
le script de l'extension) dans le VRAI cerveau du copilote, pour un profil fictif complet, et
compte ce qui est rempli. Les attendus de ces tests viennent des formulaires eux-mêmes et de
la spec (docs/COPILOT-SPEC.md § 7.4 : sûr / à vérifier / à toi), jamais d'un recalcul.
"""

from __future__ import annotations

import json
import urllib.error
from pathlib import Path

import copilot_forms_bench as bench


def test_record_ecrit_le_schema_public_de_chaque_annonce_et_nomme_celles_qui_ont_disparu(
    tmp_path: Path,
):
    forms = [{"board": "acme", "id": "11"}, {"board": "acme", "id": "12"}]
    served = {("acme", "11"): {"title": "Intern", "questions": []}}

    def fetch(board: str, job_id: str) -> dict:
        if (board, job_id) not in served:
            raise urllib.error.HTTPError("u", 404, "Not Found", None, None)
        return served[(board, job_id)]

    gone = bench.record_schemas(forms, tmp_path, fetch=fetch)

    assert gone == ["acme/12"]
    written = json.loads((tmp_path / "acme-11" / "schema.json").read_text(encoding="utf-8"))
    assert written == {"title": "Intern", "questions": []}
    assert not (tmp_path / "acme-12").exists()


# --------------------------------------------------------------------------- #
# Mesure d'un formulaire : le vrai cerveau, un vrai formulaire (Pinterest 7838577, schéma de
# l'API + relevé de l'extension), le profil fictif « Ada Martin » des tests du copilote.
# --------------------------------------------------------------------------- #
from tests.test_copilot_resolve import ADA, ALL_CHECK, SCHEMA, SURVEY  # noqa: E402

PINTEREST = {"board": "pinterest", "id": "7838577"}
CONSENT = "page:gdpr_demographic_data_consent_given"


def measured(**over) -> dict:
    return bench.measure(PINTEREST, schema=SCHEMA, survey=SURVEY, profile=ADA, bank={}, **over)


def state(result: dict, key: str) -> str:
    return next(r["state"] for r in result["rows"] if r["key"] == key)


def test_chaque_champ_du_formulaire_est_sur_a_verifier_ou_vide():
    result = measured()

    assert state(result, "first_name") == "sure"  # un fait du profil, tel quel
    # « By June 2029, will you obtain a Bachelor's…? » : déduit de l'année de fin → à vérifier
    assert state(result, "question_65859387") == "check"
    # « What type of engineering are you primarily interested in? » : rien dans le profil
    assert state(result, "question_65859390") == "empty"
    assert state(result, "resume") == "empty"  # ce profil de test n'a pas de CV
    # type de soutien demandé (sensible OUVERT) : sa réponse ne vit pas dans le dossier
    assert state(result, "question_66419499") == "empty"


def test_les_comptes_d_un_formulaire_ignorent_les_champs_caches():
    counts = measured()["counts"]

    # 26 questions dont 2 cachées (longitude, latitude) ; comptées à la main sur le formulaire.
    assert counts == {
        "fields": 24,
        "sure": 9,
        "check": 1,
        "empty": 14,
        "optional": 2,
        "required": 20,
        "required_filled": 9,
    }


def test_un_facultatif_laisse_vide_n_est_plus_a_regler():
    result = measured()
    rows = {r["key"]: r for r in result["rows"]}

    # Comme le panneau (contrat du 09/10) : rien à régler pour un facultatif sans réponse.
    assert rows["question_65859383"]["optional"] is True  # « Website », rien dans ce profil
    assert rows["cover_letter"]["optional"] is True  # lettre de motivation facultative
    assert rows["question_65859390"]["optional"] is False  # requis : à régler
    # Sensible ouvert : sa réponse vit hors du dossier, il reste à la personne même facultatif.
    assert rows["question_66419499"]["optional"] is False
    assert rows["first_name"]["optional"] is False  # rempli


def test_une_case_de_consentement_n_est_remplie_que_par_la_regle_du_compte():
    assert state(measured(), CONSENT) == "empty"
    ruled = measured(rules={"choices": ALL_CHECK, "wordings": {}})
    assert state(ruled, CONSENT) == "sure"


# --------------------------------------------------------------------------- #
# `state_of` est le miroir, à la main, de `fieldState` (app/src/lib/copilot.ts, § 7.4) —
# à revérifier à chaque fois que `fieldState` change (docs/COPILOT-BENCH.md, « Limites »).
# --------------------------------------------------------------------------- #
def test_un_document_que_le_cerveau_dit_a_valider_est_a_verifier_jamais_sur():
    # fieldState : "if (f.kind === 'file' && f.flag === 'a_valider' && !f.edited) return 'check';"
    f = {"kind": "file", "value": "", "filename": "cv.pdf", "flag": "a_valider", "edited": False}
    assert bench.state_of(f) == "check"


def test_une_reponse_sensible_fermee_de_confiance_moyenne_est_a_verifier():
    # fieldState : "if (f.kind === 'sensitive' && f.confidence === 'medium' && !f.edited) return 'check';"
    # (droit au travail déduit des pays déclarés, apply/work_rights.py — jamais tenu pour sûr)
    f = {
        "kind": "sensitive",
        "type": "multi_value_single_select",
        "options": ["Yes", "No"],
        "value": "Yes",
        "confidence": "medium",
        "edited": False,
    }
    assert bench.state_of(f) == "check"


# --------------------------------------------------------------------------- #
# Le profil du banc : fictif, admis par la liste blanche, et COMPLET
# --------------------------------------------------------------------------- #
def _leaves(node: object, prefix: str = "") -> set[str]:
    if not isinstance(node, dict):
        return {prefix}
    return set().union(*(_leaves(v, f"{prefix}.{k}" if prefix else str(k)) for k, v in node.items()))


def test_le_profil_du_banc_est_fictif_et_remplit_toutes_les_rubriques_du_modele():
    import yaml

    from apply import profile as prof

    profile = bench.bench_profile()

    assert profile["identity"]["first_name"] == "Ada"
    assert profile["identity"]["email"].endswith("@example.org")
    example = yaml.safe_load(prof.EXAMPLE_PATH.read_text(encoding="utf-8"))
    assert _leaves(example) <= _leaves(profile)  # aucune rubrique du modèle n'est oubliée
    assert prof.missing_fields(profile) == []  # aucune n'est laissée « À REMPLIR »
    assert all(profile[k] for k in ("spoken_languages",))
    assert profile["education"]["coursework"] and profile["education"]["school_aliases"]
    for name in ("cv_general", "cv_tech", "transcript"):
        assert Path(profile["documents"][name]).is_file()


# --------------------------------------------------------------------------- #
# Motif d'un champ vide : de vrais libellés des 30 formulaires, rangés à la main
# --------------------------------------------------------------------------- #
LIST, MULTI, TEXT, AREA, FILE = (
    "multi_value_single_select",
    "multi_value_multi_select",
    "input_text",
    "textarea",
    "input_file",
)


def row(label: str, type_: str = LIST, *, key: str = "question_1", options: int = 0, **over):
    base = {"key": key, "label": label, "type": type_, "kind": "unknown", "class": "plain"}
    return {**base, "required": True, "optional": False, "options": options, **over}


MOTIFS = [
    # Blocs que seule la page pose (gabarit React de Greenhouse)
    (row("School", key="page:school--0"), "education_block"),
    (row("End date year", TEXT, key="page:end-year--0"), "education_block"),
    (row("Company name", TEXT, key="page:company-name-0"), "employment_block"),
    (row("Start date month", key="page:start-date-month-0"), "employment_block"),
    # Fichiers
    (row("Cover Letter", FILE, key="cover_letter", required=False), "cover_letter"),
    (row("Please provide a recent transcript of your undergraduate studies", FILE), "documents"),
    # Précisions conditionnelles : vides à juste titre tant que la réponse d'avant ne les appelle pas
    (row("If other, please specify", TEXT, required=False), "followup"),
    (row("If yes, please select the firm your offer is from", options=206, required=False), "followup"),
    (row("If you selected Datadog employee in the question above, please add their name below.", TEXT, required=False), "followup"),
    (row("We are always aiming to keep our school list inclusive of all institutions. If you do not see your University listed in the previous question, please choose \"other\" and let us know your school name here.", TEXT, required=False), "followup"),
    # Sensibles
    (row("Are you Hispanic/Latino?", key="page:hispanic_ethnicity", required=False), "eeo"),
    (row("What is your military status?", key="demographic_1259", kind="sensitive", options=7, **{"class": "work_auth"}), "eeo"),
    (row("Are you currently eligible to work in Canada?", options=2), "work_auth"),
    (row("Citizenship Status", kind="sensitive", options=6, **{"class": "work_auth"}), "work_auth"),
    # Identité d'usage
    (row("Preferred First Name", TEXT, kind="known"), "identity"),
    (row("Pronouns", options=6), "identity"),
    # Consentements et accusés de lecture
    (row("Privacy Statement", kind="attestation", options=1, **{"class": "attestation"}), "consent"),
    (row("Interview Code of Conduct", options=1), "consent"),
    (row("I understand that this position requires me to work on-site.", MULTI, options=1), "consent"),
    (row("By checking this box, I consent to IMC collecting, storing, and processing my responses", "checkbox", key="page:gdpr_demographic_data_consent_given", kind="attestation"), "consent"),
    (row("Reminder that you can only apply for one role. The system will not allow you to apply for more than one. Please ensure that you are applying to the role you are most interested in.", options=1), "consent"),
    (row("To ensure we can focus fully on our conversation, we use BrightHire to record and transcribe interviews. This helps us through the interview process.", kind="attestation", options=2), "consent"),
    # Notes
    (row("What is your overall college/university GPA?", options=14), "grades"),
    (row("Please select the corresponding GPA scale:", options=3), "grades"),
    (row("SAT Score", options=156), "grades"),
    (row("What is your undergraduate academic performance rating?", options=10), "grades"),
    # Études demandées autrement que par le bloc Education
    (row("When is your expected year of graduation?", options=10), "studies"),
    (row("What is the current year of your studies?", options=7), "studies"),
    (row("Please select your current school from the list below:", options=400), "studies"),
    (row("If you are currently enrolled in university or a program, what is your expected graduation date?", kind="choice", options=10), "studies"),
    (row("Where did you attend high school/secondary school?", options=6), "studies"),
    # Le formulaire exige un diplôme au-dessus de celui du profil
    (row("By June 2029, will you have obtained, or do you expect to obtain, a Master’s or PhD in Computer Science or a related field?", options=2), "degree_gate"),
    (row("In 1–2 sentences, please describe your Masters or PhD program, including your research focus.", AREA, kind="free_text"), "degree_gate"),
    # Comment as-tu connu l'entreprise
    (row("How did you hear about HRT?", options=14), "hear_about"),
    (row("How did you first learn about Affirm as an employer?", options=21), "hear_about"),
    (row("How did you connect with us?", options=5), "hear_about"),
    # Bureau préféré, disponibilité, résidence
    (row("Please select your top preferred HRT office location. Return offers will be specific to the office that you complete your internship in.", options=5), "location_pref"),
    (row("Second location preference:", options=5), "location_pref"),
    (row("When are you available to start an internship?", options=6), "availability"),
    (row("Internship Information: Please choose which cohort works best for you.", options=2), "availability"),
    (row("I confirm my availability for a Summer 2027 (June/July starts) internship", kind="attestation", options=2), "availability"),
    (row("If you were offered full-time employment with Datadog, when would you be able to start?", options=10), "availability"),
    (row("A successful internship may lead to consideration for a full-time opportunity. If you were to receive a full-time offer, when would you be available to start?", options=2), "availability"),
    (row("What country are you currently residing?", options=46), "residence"),
    (row("What is the zip code of your primary residence?", TEXT), "residence"),
    (row("If located in the US, in what city and state do you reside?", TEXT), "residence"),
    # Autres offres, relations passées, employeur, déclarations
    (row("Do you have any upcoming offer deadlines?", options=4, required=False), "other_offers"),
    (row("Recruiting Timelines", options=2), "other_offers"),
    (row("Have you interviewed with Jane Street before?", options=2), "prior_relationship"),
    (row("Have you previously been employed by Coinbase in any capacity?", options=2), "prior_relationship"),
    (row("Who is your current or previous employer?", TEXT), "employer"),
    (row("Please list your current or most recent employer.", options=63), "employer"),
    (row("Are you a close relative of a government official (i.e., child/step-child, spouse/partner)?", options=2), "declaration"),
    (row("Non-compete/Notice period comments", TEXT), "declaration"),
    (row("Are you at least 18 years of age?", options=2), "declaration"),
    (row("If you selected a response to the prior question other than “none of the above,” please confirm whether any of the following also applies to you.", MULTI, options=9), "declaration"),
    (row("Please confirm whether any of the below applies to you. Select all that apply.", MULTI, kind="attestation", options=4), "declaration"),
    # Compétences, préférences de poste
    (row("How much experience in C++ programming language do you have?", options=4), "skills"),
    (row("Please select all the languages you speak fluently.", MULTI, options=39), "skills"),
    (row("Which opportunity are you most interested in?", options=10), "interest"),
    (row("Select the primary team you'd like to be considered for:", options=8), "interest"),
    # Liens, textes libres, et ce que rien ne range
    (row("Additional Link", TEXT, required=False), "links"),
    (row("Please name a news item that has recently driven the financial markets? Please elaborate why.", AREA, kind="free_text", **{"class": "free_text"}), "free_text"),
    (row("Second example:", AREA, kind="free_text"), "free_text"),
    (row("Favourite colour", TEXT), "other"),
]


def test_un_champ_vide_est_range_dans_son_motif():
    wrong = [(r["label"], bench.motif(r), want) for r, want in MOTIFS if bench.motif(r) != want]
    assert wrong == []


def test_chaque_motif_dit_ce_qu_il_faudrait():
    for name in {want for _, want in MOTIFS}:
        title, need = bench.MOTIFS[name]
        assert title and need


# --------------------------------------------------------------------------- #
# Vue d'ensemble : taux global, formulaires prêts, motifs des champs vides
# --------------------------------------------------------------------------- #
def result(ref: str, company: str, *rows: dict) -> dict:
    rows = [{**r, "motif": bench.motif(r) if r["state"] == "empty" else None} for r in rows]
    return {"ref": ref, "company": company, "title": "Intern", "rows": rows, "counts": bench.tally(rows)}


ACME = result(
    "acme/1",
    "Acme",
    row("First Name", TEXT, state="sure"),
    row("When do you expect to complete your degree?", TEXT, state="check"),
    row("How did you hear about us?", options=12, state="empty"),
    row("If other, please specify", TEXT, required=False, optional=True, state="empty"),
)
BOLT = result(
    "bolt/2",
    "Bolt",
    row("First Name", TEXT, state="sure"),
    row("How did you hear about Bolt?", options=8, state="empty"),
)
DONE = result("cora/3", "Cora", row("First Name", TEXT, state="sure"))


def test_la_vue_d_ensemble_additionne_les_formulaires_et_compte_ceux_qui_sont_prets():
    totals = bench.aggregate([ACME, BOLT, DONE])["totals"]

    assert totals == {
        "forms": 3,
        "fields": 7,
        "sure": 3,
        "check": 1,
        "empty": 3,
        "optional": 1,  # la précision conditionnelle d'Acme
        "required": 6,
        "required_filled": 4,
        "forms_ready": 1,  # Cora : tout le requis est rempli
    }


def test_les_motifs_sont_classes_par_frequence_avec_des_exemples_d_entreprises_differentes():
    motifs = bench.aggregate([ACME, BOLT, DONE])["motifs"]

    assert [(m["motif"], m["count"], m["required"], m["forms"]) for m in motifs] == [
        ("hear_about", 2, 2, 2),
        ("followup", 1, 0, 1),
    ]
    assert motifs[0]["examples"] == [
        "Acme — « How did you hear about us? » (liste, 12 options)",
        "Bolt — « How did you hear about Bolt? » (liste, 8 options)",
    ]
    assert motifs[1]["examples"] == ["Acme — « If other, please specify » (texte)"]


# --------------------------------------------------------------------------- #
# Rapport : une colonne par mesure (avant / après, sans / avec modèle)
# --------------------------------------------------------------------------- #
# Acme après un lot qui choisit « How did you hear about us? » au jugement (à vérifier).
ACME_AFTER = result(
    "acme/1",
    "Acme",
    row("First Name", TEXT, state="sure"),
    row("When do you expect to complete your degree?", TEXT, state="check"),
    row("How did you hear about us?", options=12, state="check"),
    row("If other, please specify", TEXT, required=False, optional=True, state="empty"),
)
BEFORE = {"label": "avant", "results": [ACME, BOLT, DONE]}
AFTER = {"label": "après", "results": [ACME_AFTER, BOLT, DONE]}


def test_le_rapport_donne_le_taux_global_de_chaque_mesure():
    text = bench.render([BEFORE, AFTER])

    # 7 champs ; avant : 3 sûrs + 1 à vérifier remplis, 3 vides dont 1 facultatif hors compte,
    # 4 requis remplis sur 6, 1 formulaire prêt.
    assert "| avant | 7 | 4 (57,1 %) | 3 | 1 | 3 | 1 | 4 / 6 (66,7 %) | 1 / 3 |" in text
    assert "| après | 7 | 5 (71,4 %) | 3 | 2 | 2 | 1 | 5 / 6 (83,3 %) | 2 / 3 |" in text


def test_une_mesure_peut_ne_figurer_qu_au_taux_global():
    rules = {"label": "avant, avec règles", "results": [ACME, BOLT, DONE], "summary_only": True}

    text = bench.render([BEFORE, rules, AFTER])

    assert "| avant, avec règles | 7 | 4 (57,1 %) |" in text
    assert "| Formulaire | Entreprise — poste | avant | après |" in text
    assert "| acme/1 | Acme — Intern | 2 / 4 · requis 2 / 3 | 3 / 4 · requis 3 / 3 |" in text


def test_une_mesure_d_avant_le_contrat_des_facultatifs_se_lit_encore():
    # Les mesures gardées de bf90bd2 n'ont ni `optional` par ligne ni compte des facultatifs.
    old = {**ACME, "counts": {k: v for k, v in ACME["counts"].items() if k != "optional"}}

    text = bench.render([{"label": "ancienne", "results": [old]}])

    assert "| ancienne | 4 | 2 (50,0 %) | 1 | 1 | 2 | 0 | 2 / 3 (66,7 %) | 0 / 1 |" in text


def test_le_rapport_compare_les_mesures_formulaire_par_formulaire():
    text = bench.render([BEFORE, AFTER])

    assert "| acme/1 | Acme — Intern | 2 / 4 · requis 2 / 3 | 3 / 4 · requis 3 / 3 |" in text
    assert "| cora/3 | Cora — Intern | 1 / 1 · requis 1 / 1 | 1 / 1 · requis 1 / 1 |" in text


def test_le_rapport_classe_les_motifs_de_la_premiere_mesure_et_dit_ce_qu_il_faudrait():
    text = bench.render([BEFORE, AFTER])

    title, need = bench.MOTIFS["hear_about"]
    # rang, motif, vides (dont requis) avant puis après, formulaires touchés avant
    assert f"| 1 | {title} | 2 (2) | 1 (1) | 2 |" in text
    assert "Acme — « How did you hear about us? » (liste, 12 options)" in text
    assert need in text


def test_le_rapport_se_range_entre_ses_reperes_sans_toucher_au_reste_du_document():
    doc = "# Titre\n\nAnalyse écrite à la main.\n\n<!-- banc:début -->\nvieux\n<!-- banc:fin -->\n\nSuite.\n"

    out = bench.splice(doc, "NOUVEAU")

    assert out == (
        "# Titre\n\nAnalyse écrite à la main.\n\n<!-- banc:début -->\nNOUVEAU\n<!-- banc:fin -->"
        "\n\nSuite.\n"
    )


def test_les_exemples_d_un_motif_montrent_des_questions_differentes():
    # Le bloc Education revient à l'identique d'une entreprise à l'autre : trois fois « School »
    # n'apprendrait rien.
    acme = result(
        "acme/1",
        "Acme",
        row("School", key="page:school--0", state="empty"),
        row("Degree", key="page:degree--0", state="empty"),
    )
    bolt = result(
        "bolt/2",
        "Bolt",
        row("School", key="page:school--0", state="empty"),
        row("End date year", TEXT, key="page:end-year--0", state="empty"),
    )

    (block,) = bench.aggregate([acme, bolt])["motifs"]

    assert block["examples"] == [
        "Acme — « School » (liste)",
        "Bolt — « End date year » (texte)",
        "Acme — « Degree » (liste)",
    ]


# --------------------------------------------------------------------------- #
# Listes du bloc « Education » : celles du board, relevées une fois par board
# --------------------------------------------------------------------------- #
def test_record_releve_les_listes_education_des_seuls_boards_dont_la_page_pose_le_bloc(
    tmp_path: Path,
):
    forms = [{"board": "acme", "id": "11"}, {"board": "acme", "id": "12"}, {"board": "bolt", "id": "7"}]
    for form, keys in zip(forms, (["school--0"], ["degree--0"], ["first_name"]), strict=True):
        folder = bench.form_dir(form, tmp_path / "forms")
        folder.mkdir(parents=True)
        survey = {"questions": [{"key": k} for k in keys]}
        (folder / "survey.json").write_text(json.dumps(survey), encoding="utf-8")
    asked = []

    def fetch(board: str, names) -> dict:
        asked.append((board, list(names)))
        return {"degrees": ["Bachelor's Degree"], "disciplines": ["Computer Science"], "schools": []}

    profile = {"education": {"school": "EPFL", "school_aliases": ["Ecole Polytechnique"]}}
    bench.record_education(
        forms, tmp_path / "education", forms_root=tmp_path / "forms", profile=profile, fetch=fetch
    )

    # Une fois par board, avec les noms d'école du profil joué ; rien pour un board sans bloc.
    assert asked == [("acme", ["EPFL", "Ecole Polytechnique"])]
    written = json.loads((tmp_path / "education" / "acme.json").read_text(encoding="utf-8"))
    assert written["degrees"] == ["Bachelor's Degree"]
    assert not (tmp_path / "education" / "bolt.json").exists()


def test_le_fichier_d_une_mesure_ne_garde_aucune_valeur_la_relecture_si():
    result = measured()

    kept = bench.dump({"at": "2026-10-09"}, [result])
    review = bench.review([result])

    assert "ada.martin@example.org" not in kept and "Lausanne" not in kept
    # La relecture à la main, elle, montre ce que le copilote écrirait (profil fictif).
    assert "pinterest/7838577\tsure\tprofile:identity.city\tLocation\tLausanne" in review
