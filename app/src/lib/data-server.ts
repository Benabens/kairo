/**
 * Lectures serveur (layout du shell) : même BootstrapData que `data.ts`, mais
 * via le client serveur lié aux cookies — la RLS exige `authenticated`.
 */
import "server-only";
import { mockBootstrapData, supabaseBootstrapData, type BootstrapData } from "./data";
import { supabaseConfigured } from "./supabase";
import { createServerSupabase } from "./supabase-server";

export async function getServerBootstrapData(): Promise<BootstrapData> {
  // Fixtures UNIQUEMENT sans config. Configuré mais en panne → l'erreur
  // remonte (surtout pas de mocks silencieux pendant que le client écrirait
  // en base réelle).
  if (!supabaseConfigured) return mockBootstrapData();
  return supabaseBootstrapData(await createServerSupabase());
}
