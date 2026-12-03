import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { supabaseEnv } from "@/lib/supabase/env";
import {
  checkPath,
  parseCheckedPath,
  type CheckedPath,
  type KnownPaths,
  type RouteCheck,
} from "./routing";

/**
 * Adresses connues, pour proxy.ts. Le proxy tourne à chaque visite d'une
 * fiche, d'une catégorie ou d'une actualité (une fonction Vercel par visite) :
 * le contrôle doit rester léger, sans télécharger de contenu.
 *
 * - La liste complète (slugs seulement) est gardée 15 minutes par instance.
 * - Une adresse absente de la liste est vérifiée seule (une ligne) et la
 *   réponse gardée une minute : un produit tout juste créé dans l'admin est
 *   aussitôt accessible, et un robot qui teste des adresses inconnues ne fait
 *   pas recharger toute la liste.
 */

const LIST_MAX_AGE_MS = 15 * 60_000;
const LOOKUP_MAX_AGE_MS = 60_000;
const LOOKUP_MAX_ENTRIES = 1_000;
const PAGE = 1000;

let client: SupabaseClient<Database> | null = null;

function db(): SupabaseClient<Database> {
  if (!client) {
    const { url, publishableKey } = supabaseEnv();
    client = createClient<Database>(url, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return client;
}

async function fetchKnownPaths(): Promise<KnownPaths> {
  const supabase = db();
  // L'API renvoie au plus 1 000 lignes par requête : on lit par pages.
  const [products, categories, articles] = await Promise.all([
    fetchAllPages((from, to) =>
      supabase
        .from("products")
        .select("slug, legacy_id")
        .eq("published", true)
        .order("slug")
        .range(from, to),
    ),
    fetchAllPages((from, to) =>
      supabase.from("categories").select("slug").order("slug").range(from, to),
    ),
    fetchAllPages((from, to) =>
      supabase
        .from("articles")
        .select("slug")
        .eq("published", true)
        .order("slug")
        .range(from, to),
    ),
  ]);

  return {
    products: new Set(products.map((p) => p.slug)),
    categories: new Set(categories.map((c) => c.slug)),
    articles: new Set(articles.map((a) => a.slug)),
    legacyProducts: new Map(
      products.flatMap((p) =>
        p.legacy_id === null ? [] : [[p.legacy_id, p.slug] as const],
      ),
    ),
  };
}

async function fetchAllPages<T>(
  query: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) return rows;
  }
}

let cached: { known: KnownPaths; loadedAt: number } | null = null;
let pending: Promise<KnownPaths> | null = null;

async function getKnownPaths(): Promise<KnownPaths> {
  if (cached && Date.now() - cached.loadedAt < LIST_MAX_AGE_MS) {
    return cached.known;
  }
  pending ??= fetchKnownPaths()
    .then((known) => {
      cached = { known, loadedAt: Date.now() };
      return known;
    })
    .finally(() => {
      pending = null;
    });
  return pending;
}

type SlugPath = Exclude<CheckedPath, { type: "legacy" }>;

/** Une seule adresse, absente de la liste en mémoire : existe-t-elle en base ? */
async function fetchSlugExists({ type, slug }: SlugPath): Promise<boolean> {
  const supabase = db();
  const { data, error } =
    type === "categories"
      ? await supabase
          .from("categories")
          .select("slug")
          .eq("slug", slug)
          .limit(1)
      : await supabase
          .from(type)
          .select("slug")
          .eq("published", true)
          .eq("slug", slug)
          .limit(1);
  if (error) throw error;
  return data.length > 0;
}

const lookups = new Map<string, { exists: boolean; checkedAt: number }>();

async function slugExists(path: SlugPath): Promise<boolean> {
  const key = `${path.type}:${path.slug}`;
  const hit = lookups.get(key);
  if (hit && Date.now() - hit.checkedAt < LOOKUP_MAX_AGE_MS) return hit.exists;
  const exists = await fetchSlugExists(path);
  lookups.delete(key);
  if (lookups.size >= LOOKUP_MAX_ENTRIES) {
    // La plus ancienne entrée (ordre d'insertion d'une Map).
    const oldest = lookups.keys().next().value;
    if (oldest !== undefined) lookups.delete(oldest);
  }
  lookups.set(key, { exists, checkedAt: Date.now() });
  return exists;
}

export async function checkCatalogPath(pathname: string): Promise<RouteCheck> {
  const path = parseCheckedPath(pathname);
  if (!path) return { kind: "ok" };
  try {
    const result = checkPath(path, await getKnownPaths());
    if (result.kind !== "not-found" || path.type === "legacy") return result;
    return (await slugExists(path)) ? { kind: "ok" } : result;
  } catch (error) {
    // Base injoignable : on laisse la page s'afficher (elle gère elle-même
    // l'absence de contenu) plutôt que de renvoyer une fausse 404.
    console.error("[proxy] adresses du catalogue indisponibles", error);
    return { kind: "ok" };
  }
}
