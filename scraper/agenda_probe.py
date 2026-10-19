"""Essai RÉEL du prompt des Échéances — à la main, jamais en CI.

    uv run python agenda_probe.py                 # chaque bilan fictif une fois
    uv run python agenda_probe.py --runs 3        # trois lectures par bilan : la régularité
    uv run python agenda_probe.py --out lectures.json   # les lectures, pour les rejouer côté app

Les tests prouvent ce que le CODE fait d'une réponse ; ils ne disent rien de ce que le MODÈLE
répond. Après tout changement du prompt (`agenda_extract.system_prompt`), ce script fait lire
des bilans fictifs au vrai modèle par le backend du propriétaire (`claude-cli`, son abonnement :
rien de facturé) et montre ce qui revient : la réponse se lit-elle, chaque citation est-elle
dans le bilan, le modèle a-t-il calculé une date (il ne doit que citer).

Bilans FICTIFS seulement : jamais un vrai bilan dans ce fichier ni dans sa sortie collée ailleurs.
"""

from __future__ import annotations

import argparse
import json
import re
import time
import unicodedata
from pathlib import Path

import agenda_extract
from scoring import llm

BILANS: list[str] = [
    # La forme du bilan de l'exemple (20/10/2026), entreprises inventées.
    """Fait
- test Pymetrics Nordlys
- entretien RH Halden Capital

Mardi 20/10 :
- 13h00–13h30 entretien Teams Fjord Trading
- avant minuit 5 épreuves en ligne Kestrel, idéalement 14h–16h30
- 21h30–22h00 entretien Halden Capital

Jeudi 22/10 :
- ~11h50 HackerRank 80 min en C++ Brightwater (fin de prolongation, à faire mercredi)
- avant minuit module Zap-N Kestrel

Plus tard :
- ~ven 30/10 CodeSignal 70 min Ostrava Labs
- ven 6/11 15h22 HackerRank 75 min Moraine
- mer 18/11 22h03 CodeSignal 70 min Tidewater, résultats au fil de l'eau, faire tôt
- sans date limite : HackerRank 60 min Larch, viser cette semaine

En attente de réponse : Quarry Partners, Selkie Markets, Vantage AM
Refus : Orbis, Veltis""",
    # Tapé vite : sans accents, abréviations, une ligne par jour.
    """fait : oa nordlys
demain 9h30 call recruteur orbis (zoom) https://zoom.us/j/123456
lun 26/10 deadline candidature summer analyst kestrel
relancer moraine jeudi
refus brightwater""",
]


def words(text: str) -> str:
    plain = unicodedata.normalize("NFD", text)
    plain = "".join(c for c in plain if not unicodedata.combining(c)).lower()
    return " " + " ".join(re.findall(r"[^\W_]+", plain)) + " "


def main() -> None:
    ap = argparse.ArgumentParser(description="Essai réel du prompt des Échéances (bilans fictifs).")
    ap.add_argument("--runs", type=int, default=1)
    ap.add_argument("--out", type=Path, help="écrit les lectures (bilan, lecture) en JSON")
    args = ap.parse_args()
    client = llm.ClaudeCLIClient(llm.default_model())
    client.backend.timeout = agenda_extract.CALL_TIMEOUT_S  # type: ignore[union-attr]
    readings: list[dict] = []
    total = unreadable = missing = dated = 0
    for text in BILANS:
        print(f"\n▸ {text.splitlines()[0]} … ({len(text)} caractères)")
        for _ in range(max(1, args.runs)):
            started = time.time()
            comp = client.complete_structured(
                agenda_extract.system_prompt(), text, max_out=agenda_extract.MAX_OUTPUT_TOKENS
            )
            total += 1
            try:
                answer = agenda_extract.parse_answer(comp.text)
            except ValueError as exc:
                unreadable += 1
                print(f"    ✗ illisible ({exc}) : {comp.text[:160]!r}")
                continue
            print(f"    {len(answer['items'])} éléments en {time.time() - started:.1f} s")
            readings.append({"text": text, "reading": answer})
            for it in answer["items"]:
                cited = [it.get(k) for k in ("quote", "date", "time", "company") if it.get(k)]
                absent = [c for c in cited if words(c) not in words(text)]
                missing += bool(absent)
                # Une date ISO ou « 2026 » dans une réponse = un calcul, pas une citation.
                computed = any(re.search(r"\d{4}-\d{2}-\d{2}|2026", c) for c in cited)
                dated += computed
                mark = "✗ " + " | ".join(absent) if absent else "✓"
                print(
                    f"    [{it.get('status')}/{it.get('kind')}] {it.get('company')} · "
                    f"{it.get('title')} · date={it.get('date')!r} time={it.get('time')!r} "
                    f"dur={it.get('duration')!r} plan={it.get('plan')!r} "
                    f"advice={it.get('advice')!r} {mark}{' · DATE CALCULÉE' if computed else ''}"
                )
    print(
        f"\n{total} lecture(s) · {unreadable} illisible(s) · {missing} élément(s) avec une "
        f"citation absente · {dated} date(s) calculée(s) · modèle {client.model}"
    )
    if args.out:
        args.out.write_text(json.dumps(readings, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
