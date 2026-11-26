"use client";

/**
 * Fin de l'accueil : la valeur tout de suite — les premières offres VRAIMENT notées pour ce
 * profil, lues dans la base. Tant que la notation tourne, on le dit et on relit toutes les
 * quatre secondes ; rien n'est simulé. Arriver ici marque l'accueil comme fini.
 */
import { useEffect, useRef, useState } from "react";
import { ScoreBadge } from "@/components/ui/atoms";
import { finish } from "@/app/bienvenue/actions";
import type { FirstOffers } from "@/lib/data-actions";
import type { Space } from "@/lib/types";
import { read } from "@/lib/read";

const POLL_MS = 4000;
const POLL_FOR_MS = 5 * 60 * 1000;

export type FinState = { phase: "loading" } | ({ phase: "ready" } & FirstOffers);

/**
 * `finish` : l'écran de fin (finit l'accueil, puis lit) ; `off` : rien. Pas de lecture plus tôt :
 * le worker ne note un compte qu'une fois son accueil fini (scoring/account.py).
 */
export function useFirstOffers(spaces: Space[], mode: "finish" | "off"): FinState {
  const [state, setState] = useState<FinState>({ phase: "loading" });
  const since = useRef(0);
  const key = spaces.join(",");
  useEffect(() => {
    if (mode === "off") return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    since.current = Date.now();
    const wanted = key ? (key.split(",") as Space[]) : [];
    const tick = async () => {
      const got = await read("first-offers", wanted).catch(() => null);
      if (stop) return;
      if (got) setState({ phase: "ready", ...got });
      const keepGoing = !got || (got.pending && got.offers.length < 5);
      if (keepGoing && Date.now() - since.current < POLL_FOR_MS) timer = setTimeout(tick, POLL_MS);
    };
    // Arriver ici finit l'accueil (et demande la première notation), puis on lit.
    void finish({}).catch(() => undefined).then(tick);
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
  }, [key, mode]);
  return state;
}

/**
 * `searchEmpty` : ni domaine ni phrase à « Ce que tu cherches ». Le worker ne note pas un tel
 * profil (scoring/account.py) : le dire, et dire où le compléter, plutôt qu'une attente sans fin.
 */
export function finCopy(state: FinState, searchEmpty: boolean): { title: string; lede: string } {
  if (state.phase === "loading") return { title: "Ton profil est enregistré", lede: "Kairo regarde ce qu'il a déjà noté pour toi." };
  if (searchEmpty && state.offers.length === 0) {
    return {
      title: "Il manque ce que tu cherches",
      lede: "Sans domaine ni phrase sur ce que tu cherches, Kairo ne peut pas noter les offres. Ajoute-les dans Réglages : la notation partira de là.",
    };
  }
  if (state.offers.length > 0) {
    return {
      title: "Tes premières offres notées",
      lede: state.pending
        ? "Notées pour ton profil, la meilleure en premier. Kairo continue d'en noter : la liste se complète ici et dans l'app."
        : "Notées pour ton profil, la meilleure en premier. Toutes les autres t'attendent dans Kairo.",
    };
  }
  if (state.pending) {
    return {
      title: "Kairo note les offres pour toi",
      lede: "Il relit chaque offre ouverte avec ce que tu viens de dire. Les premières s'affichent ici dès qu'elles sont prêtes ; tu peux aussi ouvrir Kairo, elles y arriveront.",
    };
  }
  if (state.failed) {
    return { title: "Ton profil est prêt", lede: "La notation n'a pas abouti pour l'instant. Les offres sont déjà dans Kairo, rangées sans note en attendant." };
  }
  return { title: "Ton profil est prêt", lede: "Aucune offre n'est encore notée pour ce profil. Kairo relit les sites d'offres chaque nuit." };
}

export function FirstOfferList({ state, searchEmpty }: { state: FinState; searchEmpty: boolean }) {
  if (state.phase === "loading") return null;
  if (state.offers.length === 0) {
    if (searchEmpty) {
      return (
        <a className="onb-btn onb-btn-quiet" href="/reglages#ce-que-tu-cherches">
          Dire ce que je cherche, dans Réglages
        </a>
      );
    }
    return state.pending ? (
      <p className="onb-wait" role="status">
        <span className="onb-wait-bar" aria-hidden="true" />
        Notation en cours
      </p>
    ) : null;
  }
  return (
    <ol className="onb-offers" aria-label="Premières offres notées">
      {state.offers.map((o) => (
        <li key={o.id} className="onb-offer">
          <ScoreBadge score={o.score} />
          <div>
            <p className="onb-offer-title">{o.title}</p>
            <p className="onb-offer-meta">
              {o.company}
              {o.location ? ` · ${o.location}` : ""}
            </p>
            {o.reason ? <p className="onb-offer-reason">{o.reason}</p> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}
