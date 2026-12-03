import "server-only";
import type { PostgrestError } from "@supabase/supabase-js";
import { createPublicClient } from "@/lib/supabase/public";
import type { Brand, Category, Product } from "@/types/catalog";
import type { Tables } from "@/types/database";

/**
 * Lectures du catalogue dans Supabase. Chaque octet renvoyé compte dans le
 * quota d'egress : une fiche produit ne lit que son produit et ses voisins,
 * seules les listes (catalogue, accueil, plan du site) lisent tout.
 */

export type CatalogData = {
  categories: Category[];
  brands: Brand[];
  /** Produits visibles, dans l'ordre « les plus commandés ». */
  products: Product[];
};

/** Catégories et marques : quelques Ko, de quoi relier un produit à ses libellés. */
export type Taxonomy = Pick<CatalogData, "categories" | "brands">;

type CategoryRow = Pick<
  Tables<"categories">,
  "id" | "slug" | "name" | "description" | "parent_id" | "sort"
>;
type BrandRow = Pick<Tables<"brands">, "id" | "slug" | "name" | "logo_url">;

/** Colonnes utiles au site (ni `published` ni `updated_at`). */
const PRODUCT_COLUMNS =
  "id, slug, sku, name, brand_id, category_id, volume, units_per_pack, pack_label, description, images, is_best_seller, is_new, is_promo, in_stock, featured, popularity, price_from_ht_cents, legacy_id, created_at";
type ProductRow = Pick<
  Tables<"products">,
  | "id"
  | "slug"
  | "sku"
  | "name"
  | "brand_id"
  | "category_id"
  | "volume"
  | "units_per_pack"
  | "pack_label"
  | "description"
  | "images"
  | "is_best_seller"
  | "is_new"
  | "is_promo"
  | "in_stock"
  | "featured"
  | "popularity"
  | "price_from_ht_cents"
  | "legacy_id"
  | "created_at"
>;

/** Lignes par requête : réponses compressées petites, pagination exacte. */
const PAGE = 500;
const ATTEMPTS = 2;

/**
 * Exécute une requête, avec un nouvel essai en cas d'échec : supabase-js
 * refait déjà les erreurs réseau et les 503, pas une réponse 200 tronquée
 * (JSON illisible, déjà observé pendant `next build`).
 */
async function run<T>(
  query: () => PromiseLike<
    { data: T; error: null } | { data: null; error: PostgrestError }
  >,
): Promise<T> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    try {
      const { data, error } = await query();
      if (!error) return data as T;
      lastError = error;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

function toCategory(c: CategoryRow, slugs: Map<string, string>): Category {
  return {
    id: c.id,
    slug: c.slug,
    name: c.name,
    description: c.description,
    parentSlug: c.parent_id ? (slugs.get(c.parent_id) ?? null) : null,
    sort: c.sort,
  };
}

type Lookup = { categories: Map<string, Category>; brands: Map<string, Brand> };

function lookup(taxonomy: Taxonomy): Lookup {
  return {
    categories: new Map(taxonomy.categories.map((c) => [c.id, c])),
    brands: new Map(taxonomy.brands.map((b) => [b.id, b])),
  };
}

/** Produit de la base vers le type du site ; null si sa catégorie est inconnue. */
function toProduct(p: ProductRow, { categories, brands }: Lookup): Product | null {
  const category = categories.get(p.category_id);
  if (!category) return null;
  return {
    id: p.id,
    slug: p.slug,
    sku: p.sku,
    name: p.name,
    brandSlug: p.brand_id ? (brands.get(p.brand_id)?.slug ?? null) : null,
    categorySlug: category.slug,
    volume: p.volume,
    unitsPerPack: p.units_per_pack,
    packLabel: p.pack_label,
    description: p.description,
    images: p.images,
    isBestSeller: p.is_best_seller,
    isNew: p.is_new,
    isPromo: p.is_promo,
    inStock: p.in_stock,
    featured: p.featured,
    popularity: p.popularity,
    priceFromHtCents: p.price_from_ht_cents,
    legacyId: p.legacy_id,
    createdAt: p.created_at,
  };
}

function toProducts(rows: ProductRow[], taxonomy: Taxonomy): Product[] {
  const index = lookup(taxonomy);
  return rows.flatMap((row) => {
    const product = toProduct(row, index);
    return product ? [product] : [];
  });
}

function toTaxonomy(rows: {
  categories: CategoryRow[];
  brands: BrandRow[];
}): Taxonomy {
  const categorySlugs = new Map(rows.categories.map((c) => [c.id, c.slug]));
  return {
    categories: rows.categories.map((c) => toCategory(c, categorySlugs)),
    brands: rows.brands.map((b) => ({
      id: b.id,
      slug: b.slug,
      name: b.name,
      logoUrl: b.logo_url,
    })),
  };
}

export async function fetchTaxonomy(): Promise<Taxonomy> {
  const supabase = createPublicClient();
  const [categories, brands] = await Promise.all([
    run(() =>
      supabase
        .from("categories")
        .select("id, slug, name, description, parent_id, sort")
        .order("sort")
        .order("name"),
    ),
    run(() =>
      supabase.from("brands").select("id, slug, name, logo_url").order("name"),
    ),
  ]);
  return toTaxonomy({ categories, brands });
}

/** Catalogue complet : pour les listes, la recherche et le plan du site. */
export async function fetchCatalog(): Promise<CatalogData> {
  const supabase = createPublicClient();
  const taxonomy = await fetchTaxonomy();
  const rows: ProductRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const page = await run(() =>
      supabase
        .from("products")
        .select(PRODUCT_COLUMNS)
        .eq("published", true)
        // Ordre du catalogue (« les plus commandés »), total et stable.
        .order("popularity", { ascending: false })
        .order("created_at")
        .order("name")
        .order("id")
        .range(from, from + PAGE - 1),
    );
    rows.push(...page);
    if (page.length < PAGE) break;
  }
  return { ...taxonomy, products: toProducts(rows, taxonomy) };
}

/** Un produit visible, par son slug. */
export async function fetchProductBySlug(
  slug: string,
  taxonomy: Taxonomy,
): Promise<Product | null> {
  const row = await run(() =>
    createPublicClient()
      .from("products")
      .select(PRODUCT_COLUMNS)
      .eq("published", true)
      .eq("slug", slug)
      .maybeSingle(),
  );
  return row ? toProduct(row, lookup(taxonomy)) : null;
}

/** Produits visibles de la même catégorie, les plus commandés d'abord. */
export async function fetchRelatedProducts(
  product: Pick<Product, "id" | "categorySlug">,
  limit: number,
  taxonomy: Taxonomy,
): Promise<Product[]> {
  const category = taxonomy.categories.find(
    (c) => c.slug === product.categorySlug,
  );
  if (!category || limit <= 0) return [];
  const rows = await run(() =>
    createPublicClient()
      .from("products")
      .select(PRODUCT_COLUMNS)
      .eq("published", true)
      .eq("category_id", category.id)
      .neq("id", product.id)
      // Ordre du catalogue (« les plus commandés »), total et stable.
      .order("popularity", { ascending: false })
      .order("created_at")
      .order("name")
      .order("id")
      .limit(limit),
  );
  return toProducts(rows, taxonomy);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Produits visibles parmi des identifiants (les inconnus sont ignorés). */
export async function fetchProductsByIds(
  ids: string[],
  taxonomy: Taxonomy,
): Promise<Product[]> {
  const valid = [...new Set(ids.filter((id) => UUID.test(id)))];
  if (valid.length === 0) return [];
  const rows = await run(() =>
    createPublicClient()
      .from("products")
      .select(PRODUCT_COLUMNS)
      .eq("published", true)
      .in("id", valid)
      // Ordre du catalogue (« les plus commandés »), total et stable.
      .order("popularity", { ascending: false })
      .order("created_at")
      .order("name")
      .order("id"),
  );
  return toProducts(rows, taxonomy);
}
