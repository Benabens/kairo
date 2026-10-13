"""Capture du Réseau — la note lue par le worker quand Gemini n'a pas répondu.

L'app (Vercel) n'appelle qu'une IA, Gemini, et seulement pour la Capture. Gemini saturé
(incident du 13/10/2026), elle met la note en file : un job `capture_extract` (migration 115)
que `llm_worker.py` exécute — le Mac du propriétaire sur son abonnement, le worker Railway
pour tout autre compte, quota et plafonds vérifiés avant l'appel.

Ce module ne fait que LIRE : le prompt, l'appel, l'objet JSON rendu. Il ne décide de rien
d'autre et n'écrit rien. Ce que le modèle rend repart à l'app, qui le passe par les mêmes
garde-fous que la réponse de Gemini (`parseExtraction` : citations vérifiées ;
`groundExtraction` : un champ n'est rempli que s'il est dans la note).

Le prompt est le MIROIR de `app/src/lib/reseau/capture.ts` (`systemPrompt`,
`EXTRACTION_SCHEMA`) : toute règle changée là-bas se reporte ici, et le fichier témoin
`tests/fixtures/capture/prompt.json` — écrit par l'app, relu par `test_capture_extract.py` —
dit quand les deux divergent. Du job ne viennent que la note et son contexte (date, contacts
connus, tags), bornés par la RPC `capture_job_enqueue` : jamais une règle, jamais un modèle.
"""

from __future__ import annotations

import json
import re

KIND = "capture_extract"
# Borne la sortie facturée ; le JSON attendu tient largement dans ce budget (comme côté app).
MAX_OUTPUT_TOKENS = 2000
# Quelqu'un attend devant son écran, une minute au plus (`WAIT_MS`, capture-flow.tsx) : passé
# trois minutes, lire la note serait payer une réponse que personne ne lira.
STALE_AFTER_S = 180
# Durée d'UN appel : l'écran n'attend pas davantage.
CALL_TIMEOUT_S = 45.0

ORG_KINDS = ["entreprise", "école", "club", "event"]
RELATION_KINDS = ["current", "intern", "past", "knows_someone"]
FACT_KINDS = ["topic", "info", "preference", "family", "joke", "event_mentioned"]

_TEXT = {"type": ["string", "null"]}
# Collé tel quel dans le prompt. Il n'est PAS imposé à l'API (`output_config.format`) : il
# porte 18 champs « texte ou vide », la sortie structurée en admet 16 par requête (400
# « Schema is too complex for compilation »). Comme Gemini, le modèle répond en JSON sur
# consigne et l'app lit sa réponse avec tolérance.
SCHEMA: dict = {
    "type": "object",
    "additionalProperties": False,
    "properties": {
        "is_existing_contact": {"type": "boolean"},
        "matched_slug": _TEXT,
        "is_interaction": {"type": "boolean"},
        "summary_clean": {"type": "string"},
        "first_name": _TEXT,
        "last_name": _TEXT,
        "descriptor": _TEXT,
        "title": _TEXT,
        "phone": _TEXT,
        "phone_country_hint": _TEXT,
        "email": _TEXT,
        "met_context": _TEXT,
        "birthday": _TEXT,
        "city": _TEXT,
        "organizations": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "properties": {
                    "name": {"type": "string"},
                    "kind": {"type": "string", "enum": ORG_KINDS},
                    "relation": {"type": ["string", "null"], "enum": [*RELATION_KINDS, None]},
                    "role": _TEXT,
                    "start": _TEXT,
                    "end": _TEXT,
                    "new_position": {"type": "boolean"},
                    "quote": _TEXT,
                },
                "required": [
                    "name", "kind", "relation", "role", "start", "end", "new_position", "quote",
                ],
            },
        },
        "facts": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "properties": {
                    "kind": {"type": "string", "enum": FACT_KINDS},
                    "content": {"type": "string"},
                },
                "required": ["kind", "content"],
            },
        },
        "events": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "properties": {"content": {"type": "string"}, "date": _TEXT, "reminder": _TEXT},
                "required": ["content", "date", "reminder"],
            },
        },
        "suggested_tags": {"type": "array", "items": {"type": "string"}},
    },
    "required": [
        "is_existing_contact", "matched_slug", "is_interaction", "summary_clean", "first_name",
        "last_name", "descriptor", "title", "phone", "phone_country_hint", "email", "met_context",
        "birthday", "city", "organizations", "facts", "events", "suggested_tags",
    ],
}  # fmt: skip


def system_prompt(context: dict) -> str:
    """Le prompt système d'une lecture — mot pour mot celui que l'app envoie à Gemini."""
    today_iso = str(context.get("today_iso") or "")
    today_label = str(context.get("today_label") or today_iso)
    return "\n".join(
        [
            "Tu es le moteur d'extraction de l'espace Réseau d'un CRM personnel (Kairo).",
            f"Nous sommes le {today_label} ({today_iso}). Résous les dates relatives (« hier », « vendredi », « en mars ») à partir de cette date.",
            "À partir d'une note en vrac (rencontre, message, profil collé, notification LinkedIn), tu produis une fiche structurée.",
            "",
            "Règles :",
            "- N'INVENTE JAMAIS rien. first_name / last_name UNIQUEMENT si un vrai prénom / nom de personne est écrit. Sinon null.",
            "- Sans nom, remplis TOUJOURS descriptor : titre court et identifiant (« Maire de Bougy-Villars », « Trader croisé au ski »). Jamais dans first_name. Avec un nom, descriptor = null.",
            "- summary_clean = reformulation propre (1 à 3 phrases) en français correct, fautes corrigées. PAS une copie du texte brut.",
            "- title = le poste ACTUEL seul (« Analyste quant »), sans l'organisation ni la ville.",
            "- organizations = une entrée par organisation citée (entreprise, école, club, événement), avec kind et le TYPE du lien de la personne :",
            "    current = y travaille / y étudie aujourd'hui ; past = y a travaillé ou étudié ; intern = y fait ou y a fait un STAGE ;",
            "    knows_someone = n'y est pas mais y connaît quelqu'un.",
            "  name = le nom tel qu'il est écrit dans la note (« QRT » reste « QRT » : ne développe pas un sigle, ne complète pas une raison sociale) ; pour une organisation d'un contact existant, son nom dans la liste.",
            "  quote = l'extrait EXACT de la note, copié mot pour mot, qui justifie ce type (« a fait son stage chez Pictet en 2025 »). Si rien dans la note ne justifie le type : relation = null et quote = null.",
            "  start / end = « AAAA », « AAAA-MM » ou « AAAA-MM-JJ » seulement si la note les donne, sinon null. role = le poste dans CETTE organisation si connu.",
            "  new_position = true seulement si la note annonce un NOUVEAU poste (« a commencé un nouveau poste », « vient de rejoindre », « started a new position »).",
            "- is_interaction = true si la note raconte un échange réel avec la personne (rencontre, appel, message) ; false pour une information lue ou rapportée (notification LinkedIn, profil collé).",
            "- phone, email, city : UNIQUEMENT s'ils sont écrits dans la note, sinon null. phone = le numéro tel qu'écrit. phone_country_hint = code pays à 2 lettres : mention explicite, sinon contexte géographique, sinon CH.",
            "- birthday = « AAAA-MM-JJ » si l'année est connue, « --MM-JJ » sinon, null si absent.",
            "- facts = les faits typés (joke, topic, preference, family, info) : ce qu'il faut garder en tête pour la relation.",
            "- events = les événements datés à venir (date ISO AAAA-MM-JJ résolue depuis aujourd'hui, null si inconnue), avec un angle de rappel (reminder) si pertinent.",
            "- suggested_tags = 3 à 5 tags CONCRETS en minuscules (affiliations, domaine : ubs, epfl, quant…). Interdit : « réseau », « contact », « important », « networking ». Réutilise en priorité les tags existants.",
            "- Si la personne est un contact existant de la liste, is_existing_contact = true et matched_slug = son slug exact.",
            "",
            f"Tags existants : {context.get('tags') or '(aucun)'}",
            "",
            "Contacts existants :",
            str(context.get("roster") or "(aucun)"),
            "",
            "Réponds UNIQUEMENT avec un objet JSON conforme à ce schéma (aucun texte autour, pas de bloc markdown) :",
            # Même texte que `JSON.stringify` côté app : sans espace, sans échappement d'accents.
            json.dumps(SCHEMA, ensure_ascii=False, separators=(",", ":")),
        ]
    )  # fmt: skip


def parse_answer(text: str) -> dict:
    """Texte de la réponse (bloc ```json toléré) → l'objet JSON. Autre chose qu'un objet : erreur."""
    body = re.sub(r"^```(?:json)?\s*|\s*```$", "", (text or "").strip(), flags=re.IGNORECASE)
    start, end = body.find("{"), body.rfind("}")
    if start < 0 or end <= start:
        raise ValueError("réponse sans objet JSON")
    try:
        data = json.loads(body[start : end + 1])
    except ValueError as exc:
        raise ValueError("réponse JSON illisible") from exc
    if not isinstance(data, dict):
        raise ValueError("réponse sans objet JSON")
    return data


def extract(llm_client, payload: dict) -> dict:
    """UN appel : la note du job, lue avec le prompt de la Capture → l'objet rendu par le
    modèle, tel quel (c'est l'app qui le valide). Une exception remonte à l'appelant."""
    comp = llm_client.complete_structured(
        system_prompt(payload), str(payload.get("note") or ""), max_out=MAX_OUTPUT_TOKENS
    )
    return comp.structured if isinstance(comp.structured, dict) else parse_answer(comp.text)
