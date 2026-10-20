"""Échéances — le bilan collé, lu par le worker (migration 161, job `agenda_extract`).

La personne colle un bilan libre dans la page Échéances (« Fait / Mardi 20/10 : 13h00–13h30
entretien Teams… / En attente de réponse : … / Refus : … »). Vercel n'appelle jamais de modèle :
le bilan part en file, ce module le fait lire — le Mac du propriétaire sur son abonnement, le
worker Railway pour tout autre compte, quota et plafonds vérifiés avant l'appel (`llm_worker`).

Le modèle ne fait que CITER. Chaque champ de sa réponse est un extrait du bilan, copié mot pour
mot, ou null : il ne calcule aucune date, ne convertit aucune heure, ne complète aucun nom.
L'app retrouve chaque citation dans le texte (sinon l'élément est écarté), calcule les dates
dans le fuseau du compte (`app/src/lib/agenda/when.ts`) et rattache les entreprises par alias
explicites (`app/src/lib/agenda/bilan.ts`). Ce module n'écrit rien et ne décide de rien.

Le prompt n'existe qu'ici (rien ne l'appelle côté app) : pas de copie à tenir en miroir.
"""

from __future__ import annotations

import json
import re

KIND = "agenda_extract"
# Un bilan de 8 000 caractères au plus ; ~40 éléments de 13 champs tiennent dans ce budget.
MAX_OUTPUT_TOKENS = 4000
# Quelqu'un attend devant son écran (`WAIT_MS`, app/src/components/agenda/paste-dialog.tsx) :
# passé trois minutes, lire le bilan serait payer une réponse que personne ne lira.
STALE_AFTER_S = 180
# Durée d'UN appel.
CALL_TIMEOUT_S = 60.0

STATUSES = ["a_venir", "fait", "en_attente", "refus"]
KINDS = ["interview", "test", "candidature", "relance", "autre"]

_QUOTE = {"type": ["string", "null"]}
# Collé tel quel dans le prompt ; pas imposé à l'API (le backend CLI ne le prend pas, et la
# réponse est de toute façon validée par l'app, citation par citation).
SCHEMA: dict = {
    "type": "object",
    "additionalProperties": False,
    "properties": {
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "properties": {
                    "status": {"type": "string", "enum": STATUSES},
                    "kind": {"type": ["string", "null"], "enum": [*KINDS, None]},
                    "title": _QUOTE,
                    "company": _QUOTE,
                    "quote": {"type": "string"},
                    "date": _QUOTE,
                    "time": _QUOTE,
                    "duration": _QUOTE,
                    "plan": _QUOTE,
                    "advice": _QUOTE,
                    "platform": _QUOTE,
                    "language": _QUOTE,
                    "link": _QUOTE,
                },
                "required": [
                    "status", "kind", "title", "company", "quote", "date", "time", "duration",
                    "plan", "advice", "platform", "language", "link",
                ],
            },
        }
    },
    "required": ["items"],
}  # fmt: skip


def system_prompt() -> str:
    """Le prompt système d'une lecture. Il ne dépend de rien : ni date, ni compte."""
    return "\n".join(
        [
            "Tu lis le bilan d'une recherche de stage ou d'emploi, écrit vite par la personne elle-même (abréviations, fautes, puces, titres de jours).",
            "Tu en tires la liste des éléments, en CITANT le bilan : chaque champ texte de ta réponse est un extrait EXACT du bilan, copié mot pour mot (mêmes accents, mêmes symboles comme « ~ » ou « – »), ou null.",
            "",
            "Règles :",
            "- Tu ne calcules AUCUNE date, tu ne convertis aucune heure, tu ne complètes aucun nom : tu recopies les mots. « Mardi 20/10 » reste « Mardi 20/10 », « ~11h50 » reste « ~11h50 ».",
            "- Un élément = une chose distincte : un entretien, un test en ligne, une date limite de candidature, une relance, une candidature en attente de réponse, un refus. Une liste « En attente de réponse : A, B, C » donne un élément par entreprise ; « Refus : A, B » aussi.",
            "- status : a_venir (à faire ou à venir), fait (section « Fait », ou dit fait / rendu / passé), en_attente (candidature envoyée, réponse attendue), refus (refusé).",
            "- kind (pour a_venir et fait) : interview (entretien, call, appel, superday, assessment center), test (test en ligne, OA, HackerRank, CodeSignal, Codility, épreuves, module, jeu), candidature (date limite pour postuler), relance (relancer quelqu'un), autre ; null pour en_attente et refus.",
            "- quote : le morceau du bilan qui décrit l'élément (en général sa ligne, sans le titre de section).",
            "- date : l'extrait qui donne le JOUR de l'élément — sur sa ligne, sinon le titre de section qui le précède (« Mardi 20/10 », « Jeudi 22/10 »), avec son « ~ » s'il y en a un ; null si aucun jour n'est écrit (« sans date limite », section « Plus tard » sans jour).",
            "- time : l'extrait qui donne l'heure, la plage ou la limite horaire (« 13h00–13h30 », « ~11h50 », « avant minuit », « 22h03 ») ; null sinon. Un créneau seulement conseillé (« idéalement 14h–16h30 ») n'est PAS l'heure : il va dans advice.",
            "- duration : l'extrait qui donne la durée (« 80 min », « 1h30 ») ; null sinon.",
            "- plan : le jour où la personne prévoit de le faire, s'il est écrit (« à faire mercredi ») ; null sinon.",
            "- advice : la contrainte ou le conseil écrit pour cet élément (« idéalement 14h–16h30 », « fin de prolongation », « résultats au fil de l'eau, faire tôt », « viser cette semaine ») ; null sinon.",
            "- title : quelques mots du bilan qui nomment la chose (« entretien Teams », « 5 épreuves en ligne », « HackerRank »), sans l'entreprise ni la date ; null pour en_attente et refus.",
            "- company : le nom de l'entreprise tel qu'il est écrit ; null si le bilan ne le dit pas pour cet élément.",
            "- platform : l'outil tel qu'écrit (Teams, Zoom, HackerRank, CodeSignal…) ; language : le langage tel qu'écrit (« C++ », « Python ») ; link : une adresse http(s) écrite. null sinon.",
            "- Ce qui n'est pas un élément (titres, commentaires généraux) n'est pas rendu.",
            "",
            "Réponds UNIQUEMENT avec UN objet JSON {\"items\": [...]}, chaque élément avec toutes ses clés. Aucun texte autour, pas de bloc markdown. Schéma :",
            json.dumps(SCHEMA, ensure_ascii=False, separators=(",", ":")),
        ]
    )  # fmt: skip


def parse_answer(text: str) -> dict:
    """Texte de la réponse (bloc ```json toléré) → l'objet `{"items": [...]}`. Toute autre
    forme est une erreur : une lecture partielle ne passe pas pour complète."""
    text = re.sub(r"^```(?:json)?\s*|\s*```$", "", (text or "").strip(), flags=re.IGNORECASE)
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end <= start:
        raise ValueError("réponse sans objet JSON")
    try:
        data = json.loads(text[start : end + 1])
    except ValueError as exc:
        raise ValueError("réponse JSON illisible") from exc
    return checked(data)


def checked(data: object) -> dict:
    """L'objet rendu doit porter sa liste `items` ; le reste est validé par l'app."""
    if not isinstance(data, dict) or not isinstance(data.get("items"), list):
        raise ValueError("réponse sans liste d'éléments")
    return {"items": data["items"]}


def extract(llm_client, payload: dict) -> dict:
    """UN appel : le bilan du job, lu avec ce prompt → `{"items": [...]}`, tel que le modèle
    l'a rendu (c'est l'app qui vérifie chaque citation). Une exception remonte à l'appelant."""
    comp = llm_client.complete_structured(
        system_prompt(), str(payload.get("text") or ""), max_out=MAX_OUTPUT_TOKENS
    )
    if isinstance(comp.structured, dict):
        return checked(comp.structured)
    return parse_answer(comp.text)
