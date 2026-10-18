"""Copilote — le cerveau du jalon S1 : relevé d'une page (extension) → dossier.

Le copilote relève le formulaire dans le navigateur de la personne (structure seulement :
libellés, natures, options, requis — jamais une valeur) et le dépose dans `copilot_task`.
Ici, ce relevé rejoint le planificateur existant : mêmes règles du profil, mêmes règles
« sans perte » (`keep_ben_values`), même correction par la page (`apply_survey`). Rien n'est
réinventé ; ce module ajoute seulement :

- la CORRESPONDANCE entre une question du dossier (nom de l'API : `first_name`,
  `question_123`, `demographic_29784`) et le contrôle de la page (clé du relevé) — l'inverse
  de `FormFiller._candidates` (apply_runner.py) ;
- les annotations du dossier version 2 (spec § 6.1) : `survey_key`, `widget`, `step`,
  `rank` (rang dans la page), `class`, `hints` (alias du profil pour une liste, pays pour
  une ville), `mirrors` (contrôles qui répètent la réponse : confirmation d'e-mail) ;
- le report de `reviewed_at` tant que la valeur relue n'a pas changé (spec § 9.5) ;
- les cases de consentement (spec § 7.5, migration 083) : cochées ou laissées seulement par la
  règle écrite de la personne pour LEUR type, posées sinon — voir `_apply_consent` ;
- « que ça remplisse tout » (décision du 09/10) : le bloc « Education », la moyenne et son
  échelle, puis le choix au jugement des listes restantes — `apply/fill.py`. Tout ce qui n'est
  pas un fait du profil y est « à vérifier », avec sa raison et ses alternatives (`advice`).

- « il ne devine plus : il demande, il retient » (décision du 13/10) : un fait que le profil
  ne dit pas est demandé à la personne ; ce qu'elle demande de retenir (`apply/retained.py`)
  complète son profil et répond aux mêmes questions la fois suivante.

Sans API (annonce retirée, ATS sans API) : les questions viennent du relevé lui-même.
Le modèle ne sert qu'à deux choses : adapter un texte libre (planificateur) et dire un fait du
profil dans les mots d'une liste (`fill.judge`) — jamais un sensible, une attestation, un
diplôme, jamais sans fait à lire.
"""

from __future__ import annotations

import re
from datetime import UTC, datetime

from apply import attestation as att
from apply import expects, fill, skills
from apply import profile as prof
from apply import retained as kept
from apply.greenhouse import Question, apply_urls, job_summary, questions
from apply.planner import (
    _RX_ATTESTATION,
    _SELECT_TYPES,
    MAX_OPTIONS,
    Planner,
    dossier_hash,
    hand_written,
)

DOSSIER_VERSION = 2
# Nature d'un champ relevé, dans le vocabulaire de `apply_survey` (planner.PAGE_TYPES).
_PAGE_KIND = {
    "multi_value_single_select": "list",
    "multi_value_multi_select": "multi",
    "textarea": "textarea",
    "input_text": "text",
    "date": "text",
    "checkbox": "checkbox",
    "input_file": "file",
}
# Types que le planificateur connaît (hérités de Greenhouse).
_PLANNER_TYPES = {"input_text", "textarea", "input_file", *_SELECT_TYPES}
# Contrôles remplis AVEC un autre (jamais une question à part) : confirmation d'e-mail.
_DERIVED = {"email": ("email_confirmation",)}
# Pilotes d'une LISTE : la page peut en poser une là où l'API annonce un texte libre
# (« college » de Jane Street) — c'est la page qui dit comment la réponse s'écrit.
_LIST_WIDGETS = frozenset(
    {"native_select", "radio_group", "react_select", "combobox_remote", "chosen", "dropdown_custom"}
)


def _role_aliases() -> dict[str, tuple[str, ...]]:
    from apply_runner import ROLE_ALIASES  # import tardif : apply_runner charge Playwright

    return ROLE_ALIASES


def _candidates(f: dict) -> list[str]:
    """Clés de relevé possibles pour une question du dossier, de la plus sûre à la moins sûre."""
    # Le nom EXACT d'abord : quand les questions viennent du relevé lui-même (formulaire sans
    # API), chaque question est son propre contrôle. Puis le nom sans le « [] » final d'un
    # choix multiple de Greenhouse (`question_1[]`) — ce suffixe-là seulement : `rstrip("[]")`
    # rognait aussi le crochet de `cards[…][field1]` (Lever).
    name = str(f.get("field_name") or "")
    base = name.removesuffix("[]")
    out = [name, base, f"job_application[{base}]"] if base else []
    if base.startswith("demographic_"):
        # Formulaire React de Greenhouse : l'id du champ est le numéro de la question.
        out.insert(0, base.split("_", 1)[1])
    out += list(_role_aliases().get(f.get("role") or "", ()))
    return [c for c in out if c]


def match_questions(fields: list[dict], survey: dict) -> dict[str, str]:
    """Clé de dossier → clé de relevé. Par nom / id, puis par rôle (formulaires
    personnalisés), puis par libellé — seulement s'il désigne UNE question de part et
    d'autre. Jamais deviné : une question sans contrôle reste sans correspondance."""
    keys = [q["key"] for q in survey.get("questions") or []]
    known = set(keys)
    by_label: dict[str, list[str]] = {}
    for q in survey.get("questions") or []:
        by_label.setdefault(prof.normalize(q.get("label") or ""), []).append(q["key"])
    labels = [prof.normalize(f.get("label") or "") for f in fields]
    out: dict[str, str] = {}
    for f, label in zip(fields, labels, strict=True):
        if f.get("kind") == "hidden":
            continue
        hit = next((c for c in _candidates(f) if c in known), None)
        if hit is None:
            base = str(f.get("field_name") or "").removesuffix("[]")
            starts = [k for k in keys if base and k.startswith(base)]
            hit = starts[0] if len(starts) == 1 else None
        if hit is None and label and labels.count(label) == 1 and len(by_label.get(label, [])) == 1:
            hit = by_label[label][0]
        if hit is not None:
            out[f["key"]] = hit
    return out


def _shape(q: dict) -> dict:
    """Une question du relevé, dans la forme que lit `apply_survey`."""
    options = list(q.get("options") or [])[:MAX_OPTIONS]
    out = {
        "name": q["key"],
        "kind": _PAGE_KIND.get(q.get("type") or "", "text"),
        "required": bool(q.get("required")),
        "visible": bool(q.get("visible")),
        "label": q.get("label") or q["key"],
        "options": options,
    }
    if q.get("optionsState") == "truncated":
        out["truncated"] = True
    return out


def to_page(survey: dict, fields: list[dict], matches: dict[str, str], *, gh_id, url) -> dict:
    """Le relevé du copilote au format `dossier.page` (clé de dossier → structure du champ
    de la page, None = absent ; `extra` = questions que seule la page pose)."""
    by_key = {q["key"]: q for q in survey.get("questions") or []}
    claimed = set(matches.values())
    for f in fields:
        if f["key"] in matches:
            claimed.update(_DERIVED.get(f.get("role") or "", ()))
    return {
        "at": datetime.now(UTC).isoformat(timespec="seconds"),
        "gh_id": str(gh_id),
        "url": url,
        "fields": {
            f["key"]: (_shape(by_key[matches[f["key"]]]) if f["key"] in matches else None)
            for f in fields
            if f.get("kind") != "hidden"
        },
        "extra": [
            {**_shape(q), "key": f"page:{q['key']}"}
            for q in survey.get("questions") or []
            if q["key"] not in claimed and q.get("visible")
        ],
    }


def survey_questions(survey: dict) -> list[Question]:
    """Les questions VISIBLES d'un relevé, pour un formulaire sans API. Une case à cocher
    n'en fait pas partie : elle rejoint le dossier par la page (`extra`), comme attestation."""
    return [
        Question(
            label=q.get("label") or q["key"],
            name=q["key"],
            type=q["type"]
            if q.get("type") in _PLANNER_TYPES and not _suggests(q)
            else "input_text",
            required=bool(q.get("required")),
            options=list(q.get("options") or []),
            description=q.get("help") or "",
            section=q.get("group") or "",
        )
        for q in survey.get("questions") or []
        if q.get("visible") and q.get("type") != "checkbox"
    ]


def _suggests(q: dict) -> bool:
    """Un champ TEXTE qui propose des suggestions venues du réseau (la ville chez Lever) : pas
    de liste d'options dans la page, donc rien à choisir d'ici — la réponse s'écrit comme un
    texte. (La ville et l'école de Greenhouse, elles, ont leur pilote : leur relevé vient avec
    le schéma de l'API, jamais par ici.)"""
    return q.get("optionsState") == "remote" and not q.get("options")


WHY_SUGGESTED = (
    "Kairo choisit dans la liste de la page la première ville qui porte ce nom. "
    "Vérifie que c'est bien la tienne."
)


_RX_WORK_AUTH = re.compile(
    r"authori[sz]|sponsor|\bvisa\b|permit|permission|right to work|eligib\w* to work|citizen|"
    r"immigra|nationalit",
    re.I,
)
# Listes STANDARD de Greenhouse que le relevé d'un formulaire React ne donne pas (ses listes ne
# s'ouvrent qu'au clic) : sans elles, une question fermée serait prise pour un texte libre.
_STANDARD_OPTIONS = (
    (re.compile(r"hispanic|latino", re.I), ["Yes", "No", "Decline To Self Identify"]),
)


def field_class(f: dict) -> str:
    """Classe d'un champ : décide qui a le droit d'y répondre (spec § 6.1). Une question
    sensible que le profil ne sait pas ranger suit son sujet : le droit au travail s'il en
    parle, sinon la démographie (statut militaire, LGBTQ+…)."""
    if f.get("kind") == "attestation":
        return "attestation"
    if f.get("kind") == "sensitive":
        label = f.get("label") or ""
        key = f.get("profile_key") or prof.sensitive_key(label) or ""
        if key:
            return "eeo" if key.startswith("eeo.") else "work_auth"
        return "work_auth" if _RX_WORK_AUTH.search(label) else "eeo"
    return "free_text" if f.get("kind") == "free_text" else "plain"


def _hints(f: dict, profile: dict) -> dict:
    """Ce que le pilote doit savoir pour écrire juste : alias du profil pour une liste
    (jamais une réponse sensible), noms du pays du profil pour départager une ville."""
    role = f.get("role") or ""
    out: dict = {}
    listed = f.get("type") in _SELECT_TYPES or f.get("widget") in _LIST_WIDGETS
    if listed and f.get("kind") != "sensitive":
        aliases = prof.aliases_for(role, profile)
        if aliases:
            out["variants"] = aliases
    if role == "city":
        country, _ = prof.get(profile, "identity.country")
        names = prof.COUNTRY_NAMES.get(prof.country_code(str(country or "")) or "", ())
        if names:
            out["country_names"] = list(names)
    return out


def _protect_page_field(f: dict, q: dict, probe: Planner, job: dict) -> None:
    """Une question que SEULE la page pose n'a pas été classée par le planificateur (constat du
    banc : « Are you Hispanic/Latino? » sur 9 formulaires). Si c'est une question sensible, elle
    le devient ici : servie par la réponse du profil, protégée comme les autres, jamais posée à
    un modèle. Rien d'autre n'est repris de cette lecture — une question ordinaire reste telle."""
    if f.get("kind") != "unknown" or f.get("edited") or hand_written(f):
        return
    label = str(q.get("label") or "")
    options = list(q.get("options") or f.get("options") or [])
    if not options and f.get("type") in _SELECT_TYPES:
        options = next((list(o) for rx, o in _STANDARD_OPTIONS if rx.search(label)), [])
    asked = probe.field_for(
        Question(
            label=label,
            name=str(f.get("field_name") or ""),
            type=str(f.get("type") or "input_text"),
            required=bool(f.get("required")),
            options=options,
            description="",
        ),
        job,
    )
    if asked.get("kind") != "sensitive":
        return
    keep = ("kind", "value", "source", "confidence", "flag", "answered", "profile_key", "advice")
    f.update({k: asked[k] for k in keep if k in asked})
    if options:
        f["options"] = options


def _fix_page_field(f: dict, q: dict) -> None:
    """Question que seule la page pose : `_page_field` (planner) la suppose requise ; ici le
    relevé dit ce qu'il en est. Une case qui n'est pas un consentement n'est pas une attestation."""
    f["required"] = bool(q.get("required") and q.get("visible"))
    if f.get("kind") == "attestation" and not (
        f["required"] or _RX_ATTESTATION.search(f.get("label") or "")
    ):
        f.update(kind="unknown", flag="optionnel", confidence="low")
    if f.get("kind") == "unknown" and f.get("value") in ("", None, []):
        f["flag"] = "a_remplir" if f["required"] else "optionnel"


def _answer_the_page(f: dict, q: dict, probe: Planner, job: dict) -> None:
    """La page pose, sur le contrôle relié, un AUTRE fait du profil que l'API (Jane Street :
    l'API demande l'année de fin du lycée, la page l'année de début du bachelor) : c'est la
    question que la personne LIT qui reçoit sa réponse, sous son libellé, et jamais « sûre ».
    Seulement quand les deux libellés nomment chacun un fait du profil et que ces faits
    diffèrent ; une valeur de la personne n'est jamais touchée."""
    label, source = q.get("label") or "", str(f.get("source") or "")
    if not q.get("visible") or not label or label == q["key"]:
        return
    if f.get("edited") or hand_written(f) or f.get("kind") == "sensitive":
        return
    if not source.startswith("profile:"):
        return
    asked = probe.field_for(
        Question(
            label=label,
            name=str(f.get("field_name") or ""),
            type=str(f.get("type") or "input_text"),
            required=bool(f.get("required")),
            options=list(f.get("options") or []),
            description="",
        ),
        job,
    )
    theirs = str(asked.get("source") or "")
    if asked.get("kind") == "sensitive" or not theirs.startswith("profile:") or theirs == source:
        return
    f.update(
        {k: asked[k] for k in ("value", "source", "kind", "flag", "role") if k in asked},
        label=label,
        confidence="medium" if asked.get("confidence") == "high" else asked.get("confidence"),
    )


def _consent_text(f: dict, q: dict) -> tuple[str, str | None] | None:
    """Ce contrôle a-t-il la FORME d'une case de consentement ? Rend son texte et, pour une
    liste à une seule option (« Acknowledge/Confirm »), cette option. Une question Oui / Non ou
    un choix à plusieurs options n'en est pas une : leur réponse est un fait, que la personne
    donne (mémoire des réponses, S2) — jamais déduit d'une règle de type."""
    if f.get("type") == "checkbox":
        return str(f.get("label") or ""), None
    options = [str(o) for o in (q.get("options") or f.get("options") or [])]
    if f.get("type") in _SELECT_TYPES and len(options) == 1:
        return f"{f.get('label') or ''} — {options[0]}", options[0]
    return None


def _apply_consent(f: dict, q: dict, was: dict | None, rules: dict) -> None:
    """Une case de consentement : cochée ou laissée par la règle de la personne pour SON type,
    posée sinon (inconnue, clause étrangère, sens incertain, pas de règle). Le dossier garde
    de quoi relire ce qui a été accepté en son nom : le texte de la case (`label`), ses types,
    la règle appliquée (`attestation`). Ce qu'elle a coché ou décoché elle-même ne bouge pas."""
    shape = _consent_text(f, q)
    if shape is None:
        return
    text, option = shape
    reading = att.read(text, rules.get("wordings"))
    if option is not None:
        # Une liste à UNE option : par sa forme, un accusé de lecture (onzième type, 088) —
        # jamais « choisie » par défaut ni par un modèle : la règle de la personne, ou posée.
        reading = att.as_acknowledgment(reading)
    if not reading.types and f.get("kind") != "attestation":
        return  # une case ordinaire (« Remote ») : pas un consentement
    many = f.get("type") != "multi_value_single_select"
    ticked: object = True if option is None else ([option] if many else option)
    unticked: object = False if option is None else ([] if many else "")
    if was and was.get("kind") == "attestation" and was.get("edited"):
        mine = was.get("value") in (True, [option], option)
        stamp = {"edited_at": was["edited_at"]} if was.get("edited_at") else {}
        f.update(
            kind="attestation",
            value=ticked if mine else unticked,
            source=was.get("source") or "ben",
            confidence="high",
            flag=None if mine else "attestation",
            edited=True,
            **stamp,
        )
        return
    decision = att.decide(reading, rules.get("choices") or {})
    f.pop("edited", None)
    if decision.action == "ask":
        clause = {"clause": decision.clause} if decision.clause else {}
        f.update(
            kind="attestation",
            value=unticked if option is not None else "",
            confidence="high",
            flag="attestation",
            attestation={"types": list(decision.types), "ask": decision.why, **clause},
        )
        return
    f.update(
        kind="attestation",
        value=ticked if decision.value else unticked,
        source=f"rule:{decision.types[0]}",
        confidence="high",
        flag=None,
        attestation={
            "types": list(decision.types),
            "rule": decision.action,
            "sense": reading.sense,
        },
    )


def resolve(
    planner: Planner,
    *,
    survey: dict,
    schema: dict | None,
    token: str,
    job_id: str,
    previous: dict | None = None,
    url: str | None = None,
    eligibility: dict | None = None,
    job_hint: dict | None = None,
    attestation: dict | None = None,
    education: dict | None = None,
    judge: object = fill,
    provider: str | None = None,
    form_urls: list[str] | None = None,
    retained: list[dict] | None = None,
) -> dict:
    """Le dossier de la candidature pour l'étape relevée. `schema` : la réponse de l'API
    Greenhouse, ou None (les questions viennent alors du relevé). `previous` : le dossier
    actuel — ce que la personne y a mis n'est jamais perdu. `attestation` : les règles de
    cases de consentement du compte (`{"choices": type → check | leave | ask, "wordings":
    empreinte → {type, checked_means}}`) ; sans elles, aucune case n'est jamais cochée.
    `education` : les listes du board pour le bloc « Education » (`degrees`, `disciplines`,
    `schools`). `judge` : le client du modèle pour le choix au jugement des listes restantes
    (par défaut celui du planificateur ; None : aucun choix au jugement). `retained` : les
    réponses que le compte a demandé de retenir (`copilot_answer`, `apply/retained.py`) — elles
    complètent le profil là où il est muet, puis répondent aux mêmes questions sans les reposer."""
    if retained:
        planner = Planner(
            kept.overlay(planner.profile, retained),
            planner.bank,
            llm=planner.llm,
            today=planner.today,
            documents=planner.documents,
            rights=planner.rights,
        )
    if schema is not None:
        job, qs = job_summary(schema), questions(schema)
    else:
        blank = ("title", "company", "location", "employment_type", "duration", "deadline")
        job = {**dict.fromkeys(blank), "url": url, **(job_hint or {})}
        qs = survey_questions(survey)
    # `board` / `gh_id` : la société et l'identifiant de l'annonce chez SA plateforme (les noms
    # datent de Greenhouse). `provider` et `form_urls` : dits par l'appelant, qui a reconnu
    # l'annonce à son adresse — jamais par le relevé, qui vient de la page.
    job |= {
        "provider": provider or "greenhouse",
        "board": token,
        "gh_id": str(job_id),
        "apply_urls": form_urls or apply_urls(token, str(job_id)),
    }
    # Passe sans modèle : elle ne sert qu'à relier chaque question à son contrôle.
    # Elle classe aussi les questions que SEULE la page pose : mêmes documents, mêmes pays
    # déclarés que la passe principale (une question sensible y suit la même règle).
    probe = Planner(
        planner.profile,
        planner.bank,
        llm=None,
        today=planner.today,
        documents=planner.documents,
        rights=planner.rights,
    )
    base = [probe.field_for(q, job) for q in qs]
    matches = match_questions(base, survey)
    page = to_page(survey, base, matches, gh_id=job_id, url=url)
    before = dict(previous or {})
    before.setdefault("fields", [])
    before["job"] = {**(before.get("job") or {}), "gh_id": str(job_id)}
    before["page"] = page
    dossier = planner.build_from(job, qs, eligibility=eligibility, previous=before)

    by_key = {q["key"]: q for q in survey.get("questions") or []}
    # Rang de chaque question dans la page : la vue « ordre de la page » du panneau (spec § 9.1).
    ranks = {q["key"]: i for i, q in enumerate(survey.get("questions") or [])}
    old = {str(f.get("key")): f for f in (previous or {}).get("fields") or []}
    step = (survey.get("step") or {}).get("index") or 0
    taken: set[str] = set()
    generic = provider == GENERIC
    # Formulaire inconnu : aucune case n'est cochée par règle (les consentements restent à la
    # personne).
    rules = {} if generic else (attestation or {})
    for f in dossier["fields"]:
        for stale in (
            "survey_key",
            "widget",
            "step",
            "rank",
            "hints",
            "mirrors",
            "reviewed_at",
            "attestation",
            "scope",
            "decides",
            "withdrawn",
        ):
            f.pop(stale, None)
        own = f["key"][5:] if f["key"].startswith("page:") else None
        key = matches.get(f["key"]) or own
        q = by_key.get(key) if key else None
        # Deux questions du dossier sur le même contrôle (« college » de Jane Street) : la
        # première l'écrit, l'autre n'y touche pas.
        if q is not None and key not in taken and f.get("kind") != "hidden":
            taken.add(key)
            f.update(
                survey_key=key, widget=q.get("widget") or "unknown", step=step, rank=ranks[key]
            )
            if own:
                _fix_page_field(f, q)
                _protect_page_field(f, q, probe, job)
            else:
                _answer_the_page(f, q, probe, job)
            if schema is None and _suggests(q) and f.get("value") and not fill.owned(f):
                # La page choisira parmi SES suggestions (pilote du champ) : juste, mais à relire.
                f.update(confidence="medium", flag="a_valider")
                f.setdefault("advice", {"why": WHY_SUGGESTED, "choices": []})
            _apply_consent(f, q, old.get(f["key"]), rules)
            # La page fait répéter cette réponse (confirmation d'e-mail) : même valeur, écrite avec.
            mirrors = [
                m
                for m in _DERIVED.get(f.get("role") or "", ())
                if (by_key.get(m) or {}).get("visible")
            ]
            if mirrors:
                f["mirrors"] = mirrors
    # « Que ça remplisse tout » : ce qu'une question seule ne tranche pas, puis le jugement.
    fill.education_block(dossier["fields"], planner.profile, education)
    fill.grades_block(dossier["fields"], planner.profile)
    skills.block(dossier["fields"], planner.profile)
    fill.explain_gaps(dossier["fields"], planner.profile)
    if not generic:
        # Ce qu'elle a demandé de retenir passe avant tout le reste : c'est sa réponse.
        kept.apply(dossier["fields"], retained, company=job.get("company"))
        fill.judge(
            dossier["fields"],
            profile=planner.profile,
            llm=planner.llm if judge is fill else judge,
            previous=previous,
        )
    # Le lieu qu'elle a choisi dans ce formulaire répond au droit au travail d'une offre à
    # plusieurs pays (point 37 du test réel).
    planner.rights_from_chosen_place(dossier["fields"], job)
    _keep_what_is_expected(dossier["fields"], by_key)
    for f in dossier["fields"]:
        f["class"] = field_class(f)
        # Une réponse propre à cet employeur (elle le nomme, ou demande un lien avec lui) : si
        # la personne la retient, elle ne vaudra que pour lui.
        if kept.employer_scoped(str(f.get("label") or ""), job.get("company")):
            f["scope"] = kept.EMPLOYER
        hints = {**_hints(f, planner.profile), **(f.get("hints") or {})}
        if hints:
            f["hints"] = hints
        # (Un brouillon qui n'est pas d'elle garde sa raison : les chiffres qu'il cite.)
        hers = f.get("edited") or hand_written(f)
        if (
            fill.owned(f)
            and f.get("kind") != "sensitive"
            and (hers or f.get("kind") != "free_text")
        ):
            f.pop("advice", None)
        was = old.get(f["key"])
        if was and was.get("reviewed_at") and was.get("value") == f.get("value"):
            f["reviewed_at"] = was["reviewed_at"]
    if generic:
        _generic_scope(dossier["fields"])
    dossier["version"] = DOSSIER_VERSION
    dossier["empty"] = [
        f["key"]
        for f in dossier["fields"]
        if f["kind"] == "unknown" or (f["kind"] == "free_text" and not f["value"])
    ]
    dossier["hash"] = dossier_hash(dossier)
    return dossier


def _keep_what_is_expected(fields: list[dict], questions: dict[str, dict]) -> None:
    """Dernier passage : un champ qui attend une vidéo ou un lien (`apply/expects.py`) ne garde
    jamais un texte, d'où qu'il vienne — brouillon, fait du profil, mémoire, modèle. Ce que la
    personne a saisi, corrigé, écrit à la main ou demandé de retenir n'est jamais touché.
    `questions` : le relevé, par clé — c'est lui qui porte l'aide et l'en-tête de section."""
    for f in fields:
        if f.get("edited") or hand_written(f) or f.get("source") == kept.SOURCE:
            continue
        if f.get("kind") in ("sensitive", "attestation", "hidden", "file"):
            continue
        q = questions.get(str(f.get("survey_key") or "")) or {}
        asked = expects.wanted(
            str(f.get("label") or ""), str(q.get("help") or ""), str(q.get("group") or "")
        )
        value = f.get("value")
        reason = expects.refused(str(f.get("type") or ""), asked, value)
        if reason is None:
            continue
        if not asked.strong and f.get("kind") != "free_text":
            continue  # l'aide ou l'explication n'écartent qu'un texte rédigé, jamais un fait
        if value in ("", None) and (f.get("advice") or {}).get("why"):
            continue  # déjà à elle, avec sa raison (le lien qui manque à son profil)
        own_link = str(f.get("source") or "").startswith("profile:links.")
        fill._ask(f, reason, None if own_link else "(aucune source)")
        for stale in ("sources", "wanted", "answered", "degree_gate"):
            f.pop(stale, None)


GENERIC = "generic"
# Ce que le copilote écrit sur un formulaire qu'il ne connaît pas : des faits du profil, de ces
# rubriques seulement (docs/COPILOT-PLATFORMS.md, « Mode générique »).
_GENERIC_SOURCES = (
    "profile:identity.",
    "profile:links.",
    "profile:education.",
    "profile:documents.",
)
WHY_UNKNOWN_FORM = (
    "Kairo ne connaît pas ce formulaire : il n'y remplit que ton identité, tes coordonnées, "
    "tes études, ton CV et tes liens. Cette question est à toi."
)
WHY_UNKNOWN_CHECK = "Kairo ne connaît pas ce formulaire : relis ce champ, un libellé peut tromper."


def _generic_scope(fields: list[dict]) -> None:
    """Formulaire inconnu : périmètre réduit, et rien de « sûr ». Ce que la personne a mis
    elle-même n'est jamais touché ; ce qui sort du périmètre est rendu vide, avec sa raison —
    y compris une réponse sensible ou un brouillon que le profil aurait su donner."""
    for f in fields:
        if f.get("kind") == "hidden" or f.get("edited") or hand_written(f):
            continue
        value = f.get("value")
        filled = value not in ("", None, [], False)
        in_scope = (
            filled
            and f.get("kind") in ("known", "choice", "file")
            and str(f.get("source") or "").startswith(_GENERIC_SOURCES)
        )
        if in_scope:
            choices = (f.get("advice") or {}).get("choices") or []
            f.update(confidence="medium", flag="a_valider")
            f["advice"] = {"why": WHY_UNKNOWN_CHECK, "choices": choices}
            continue
        if f.get("kind") == "attestation":
            continue  # une case : jamais cochée ici, elle dit déjà qu'elle est à la personne
        f["value"] = [] if isinstance(value, list) else ""
        f.update(confidence="low", flag="a_remplir" if f.get("required") else "optionnel")
        f["advice"] = {"why": WHY_UNKNOWN_FORM, "choices": []}
        f.pop("answered", None)


def summary(dossier: dict) -> dict:
    """Résumé CHIFFRÉ d'une résolution (`copilot_task.result`) : des comptes, aucune valeur."""
    fields = [f for f in dossier.get("fields") or [] if f.get("kind") != "hidden"]
    empty = [f for f in fields if f.get("value") in ("", None, [])]
    return {
        "fields": len(fields),
        "on_page": sum(1 for f in fields if f.get("survey_key")),
        "resolved": len(fields) - len(empty),
        "unknown": len(empty),
        "drafts": sum(1 for f in fields if f.get("kind") == "free_text" and f.get("value")),
    }


def log_line(dossier: dict) -> str:
    """Ligne de journal d'une résolution : l'offre et des comptes — jamais une réponse."""
    job, s = dossier.get("job") or {}, summary(dossier)
    title = re.sub(r"\\s+", " ", f"{job.get('company') or '?'} — {job.get('title') or '?'}")
    return (
        f"{title} : {s['fields']} champs, {s['on_page']} sur la page, "
        f"{s['resolved']} avec une réponse, {s['unknown']} à la personne"
    )
