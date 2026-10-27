import { ATTRIBUTION_KEYS, FIELD_PREFIX, type Attribution } from "@/lib/attribution";

/** Champs cachés : la source de la visite suit le formulaire jusqu'à l'action serveur. */
export function AttributionFields({ attribution }: { attribution: Attribution | null }) {
  if (!attribution) return null;
  return (
    <>
      {ATTRIBUTION_KEYS.map((k) =>
        attribution[k] ? <input key={k} type="hidden" name={FIELD_PREFIX + k} value={attribution[k]} /> : null,
      )}
    </>
  );
}
