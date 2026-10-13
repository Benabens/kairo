"""Un formulaire SANS API, tel que le relève l'extension (Lever, Ashby, mode générique) : de quoi
écrire en trois lignes une question de la page et lire ce que le cerveau en fait. Sert les tests
du test réel du 13/10 (points 23 à 27) ; le profil est celui, fictif, des autres tests."""

from __future__ import annotations

from apply import copilot
from apply.planner import Planner

URL = "https://jobs.lever.co/acme/42/apply"


def question(key: str, label: str, options: list[str] | None = None, **more) -> dict:
    """Une question du relevé : une liste si elle a des options, un champ texte sinon.
    `more` : ce que le relevé dit en plus (`type`, `widget`, `help`, `group`, `required`)."""
    listed = options is not None
    out = {
        "key": key,
        "label": label,
        "help": "",
        "type": "multi_value_single_select" if listed else "input_text",
        "widget": "native_select" if listed else "text",
        "optionsState": "complete" if listed else "none",
        "required": True,
        "visible": True,
        "group": None,
        "dependsOn": None,
        "prefilled": False,
        "from": ["dom"],
    }
    if listed:
        out["options"] = list(options)
    return {**out, **more}


def resolve(
    profile: dict,
    questions: list[dict],
    *,
    llm=None,
    bank: dict | None = None,
    provider: str = "lever",
    previous: dict | None = None,
    job: dict | None = None,
) -> dict[str, dict]:
    """Le dossier de ce formulaire, par clé de question."""
    survey = {
        "provider": provider,
        "step": {"index": 0, "count": 1, "title": None},
        "questions": questions,
    }
    dossier = copilot.resolve(
        Planner(profile, bank or {}, llm=llm),
        survey=survey,
        schema=None,
        token="acme",
        job_id="42",
        url=URL,
        provider=provider,
        form_urls=[URL],
        previous=previous,
        job_hint=job,
    )
    return {f["key"]: f for f in dossier["fields"]}


def one(profile: dict, q: dict, **kwargs) -> dict:
    """Le champ d'UNE question posée seule."""
    (f,) = resolve(profile, [q], **kwargs).values()
    return f
