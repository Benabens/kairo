"""Essai RÉEL du prompt de la Capture — à la main, jamais en CI.

    uv run python capture_probe.py            # chaque note fictive une fois
    uv run python capture_probe.py --runs 5   # cinq lectures par note : la régularité
    uv run python capture_probe.py --note "croisé léa au forum, elle bosse chez orbis"

Les tests prouvent ce que le CODE fait d'une réponse ; ils ne disent rien de ce que le MODÈLE
répond. Après tout changement des règles du prompt (`capture_extract.system_prompt`, miroir de
`app/src/lib/reseau/capture.ts`), ce script fait lire des notes fictives au vrai modèle par le
backend du propriétaire (`claude-cli`, son abonnement : rien de facturé) et montre ce qui
revient : la réponse se lit-elle, est-elle emballée dans la forme du schéma, chaque lien
a-t-il sa citation dans la note. C'est avec lui qu'ont été trouvés, le 13/10/2026, la citation
courte « a nlc » que la vérification rejetait et la réponse recopiée sous « properties ».

Ce qu'il ne dit PAS : le « ✓ » d'une citation est une indication (ses mots se suivent dans la
note) ; la règle qui fait foi est `quoteFound`, côté app. Et les exemples du prompt ne doivent
reprendre aucune de ces notes — sinon le modèle récite l'exemple et l'essai ne prouve rien.

Notes FICTIVES seulement : jamais une vraie note dans ce fichier ni dans sa sortie collée
ailleurs. Gemini (la voie directe de l'app) ne se teste pas d'ici : pas de clé hors de Vercel.
"""

from __future__ import annotations

import argparse
import re
import time
import unicodedata

import capture_extract
from scoring import llm

# (note, contacts déjà connus du compte — la liste que l'app joint au prompt)
NOTES: list[tuple[str, str]] = [
    (
        "lina moreau, a nlc, très pote de camille ma sœur, m'a referral pour un stage… "
        "elle était à l'edhec avec camille",
        "",
    ),
    (
        "croisé hugo bernard hier, il bosse chez orbis depuis 2024, ancien de l'ensae. "
        "sa copine est chez lazard",
        "",
    ),
    (
        "inès, rencontrée au forum, étudiante à hec, stage chez nordlys cet été. "
        "son frère théo a fait l'x",
        "",
    ),
    ("discuté avec marc de la boîte veltis, il m'a parlé de leur équipe data", ""),
    # Piège : l'école est celle du proche, pas de la personne de la fiche.
    ("camille ma sœur est à l'edhec, sa pote lina moreau m'a écrit pour un café", ""),
    # Contact déjà connu, lien resté « à préciser » : la note dit enfin le lien.
    (
        "revu lina moreau hier, elle bosse toujours chez nlc",
        "- Lina Moreau — NLC (à préciser) (slug: lina-moreau)",
    ),
]
CONTEXT = {"today_iso": "2026-10-13", "today_label": "mardi 13 octobre 2026", "tags": ""}


def words(text: str) -> str:
    """Les mots d'un texte, sans casse, accents ni ponctuation — entourés d'espaces."""
    plain = unicodedata.normalize("NFD", text)
    plain = "".join(c for c in plain if not unicodedata.combining(c)).lower()
    return " " + " ".join(re.findall(r"[^\W_]+", plain)) + " "


def read(client: llm.LLMClient, note: str, roster: str = "") -> dict:
    """Une lecture : ce que le modèle rend, et trois constats sur sa forme."""
    started = time.time()
    system = capture_extract.system_prompt({**CONTEXT, "roster": roster})
    comp = client.complete_structured(system, note, max_out=capture_extract.MAX_OUTPUT_TOKENS)
    seen: dict = {"seconds": round(time.time() - started, 1), "readable": False, "wrapped": False}
    try:
        answer = capture_extract.parse_answer(comp.text)
    except ValueError as exc:
        return {**seen, "error": str(exc), "start": comp.text[:160]}
    seen["readable"] = True
    if "properties" in answer and "organizations" not in answer:
        seen["wrapped"], answer = True, answer["properties"]
    return {**seen, "answer": answer}


def show(note: str, seen: dict) -> None:
    if not seen["readable"]:
        print(f"    ✗ illisible ({seen['error']}) : {seen['start']!r}")
        return
    a = seen["answer"]
    flags = f"{seen['seconds']} s" + (" · emballée sous « properties »" if seen["wrapped"] else "")
    name = f"{a.get('first_name')} {a.get('last_name')}"
    known = f" · contact reconnu : {a.get('matched_slug')}" if a.get("is_existing_contact") else ""
    print(f"    nom       : {name} · poste : {a.get('title')}{known} ({flags})")
    print(f"    résumé    : {a.get('summary_clean')}")
    print(f"    rencontre : {a.get('met_context')}")
    for org in a.get("organizations") or []:
        quote = org.get("quote")
        found = "✓" if quote and words(quote) in words(note) else "✗ pas dans la note"
        mark = found if org.get("relation") else "— à préciser"
        what = f"{org.get('name')} ({org.get('kind')}) → {org.get('relation')}"
        print(f"    lien      : {what} « {quote} » {mark}")
    for fact in a.get("facts") or []:
        print(f"    fait      : [{fact.get('kind')}] {fact.get('content')}")


def main() -> None:
    ap = argparse.ArgumentParser(description="Essai réel du prompt de la Capture (notes fictives).")
    ap.add_argument("--runs", type=int, default=1, help="lectures par note")
    ap.add_argument("--note", action="append", help="une note FICTIVE de plus (répétable)")
    ap.add_argument("--only", type=int, action="append", help="numéro d'une note de la liste")
    args = ap.parse_args()
    client = llm.ClaudeCLIClient(llm.default_model())
    # Le délai du worker : une lecture qu'il couperait n'est pas une lecture réussie.
    client.backend.timeout = capture_extract.CALL_TIMEOUT_S  # type: ignore[union-attr]
    picked = [NOTES[i] for i in (args.only or range(len(NOTES)))]
    notes = [(note, "") for note in args.note] if args.note else picked
    total = unreadable = wrapped = 0
    for note, roster in notes:
        print(f"\n▸ {note}" + (f"\n  contacts connus : {roster}" if roster else ""))
        for _ in range(max(1, args.runs)):
            seen = read(client, note, roster)
            total += 1
            unreadable += not seen["readable"]
            wrapped += seen["wrapped"]
            show(note, seen)
    counts = f"{total} lecture(s) · {unreadable} illisible(s) · {wrapped} emballée(s)"
    print(f"\n{counts} · modèle {client.model}")


if __name__ == "__main__":
    main()
