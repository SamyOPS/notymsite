import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { supabaseEnv } from "./env";

/**
 * Client anonyme, sans session : lectures publiques (catalogue, actualités),
 * utilisable dans les fonctions « use cache ». La RLS ne lui laisse voir que
 * ce qui est publié.
 */
export function createPublicClient() {
  const { url, publishableKey } = supabaseEnv();
  return createClient<Database>(url, publishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    // Réponses compressées (par défaut) : plusieurs fois moins d'egress. Les
    // lectures du catalogue sont découpées en pages de 500 lignes et refaites
    // en cas de réponse illisible (lib/catalog/source.ts).
  });
}
