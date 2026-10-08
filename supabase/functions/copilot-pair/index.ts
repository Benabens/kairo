/**
 * Fonction Supabase `copilot-pair` : le code d'appairage contre la session de l'extension.
 * Tout est dans `pair.ts` (éprouvé par app/src/lib/__tests__/copilot-pair-function.test.mts) ;
 * ici, seulement l'environnement. Publique par nature (`verify_jwt = false`) : elle ne fait
 * rien sans un code que la base reconnaît.
 */
import { handlePair } from "./pair.ts";

const secret = (name: string): string => Deno.env.get(name) ?? "";

Deno.serve((request: Request) =>
  handlePair(request, {
    url: secret("SUPABASE_URL"),
    serviceKey: secret("SUPABASE_SERVICE_ROLE_KEY"),
    anonKey: secret("SUPABASE_ANON_KEY"),
    fetch,
  }),
);
