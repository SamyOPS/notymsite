import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import type {
  Brand,
  Category,
  Product,
  ProductBadge,
  ProductCardData,
  QuoteProduct,
} from "@/types/catalog";
import {
  searchProducts,
  type CatalogFilters,
  type CatalogSearchResult,
} from "./search";
import {
  fetchCatalog,
  fetchProductBySlug,
  fetchProductsByIds,
  fetchRelatedProducts,
  fetchTaxonomy,
  type CatalogData,
  type Taxonomy,
} from "./source";

/**
 * Accès au catalogue. Seule cette couche connaît la source des données
 * (Supabase) : les pages n'en dépendent pas.
 *
 * Les listes (catalogue, accueil, plan du site) lisent le catalogue entier ;
 * une fiche produit ne lit que son produit, ses voisins et les catégories et
 * marques (quelques Ko) : chaque lecture compte dans le quota d'egress.
 *
 * Tout est gardé en cache jusqu'à 30 jours (`cacheLife("max")`) : l'espace
 * admin appelle updateTag(CATALOG_TAG) après chaque modification, le site
 * affiche donc aussitôt les changements sans relire la base entre-temps.
 * Chaque fonction déclare sa durée : sans cacheLife explicite, une fonction
 * en cache reste à 15 minutes, quelle que soit la durée de celles qu'elle appelle.
 */

export const CATALOG_TAG = "catalog";

async function loadCatalog(): Promise<CatalogData> {
  "use cache";
  cacheLife("max");
  cacheTag(CATALOG_TAG);
  return fetchCatalog();
}

async function loadTaxonomy(): Promise<Taxonomy> {
  "use cache";
  cacheLife("max");
  cacheTag(CATALOG_TAG);
  return fetchTaxonomy();
}

export async function getCategories(): Promise<Category[]> {
  "use cache";
  cacheLife("max");
  cacheTag(CATALOG_TAG);
  const { categories } = await loadTaxonomy();
  return [...categories].sort((a, b) => a.sort - b.sort);
}

export async function getBrands(): Promise<Brand[]> {
  "use cache";
  cacheLife("max");
  cacheTag(CATALOG_TAG);
  const { brands } = await loadTaxonomy();
  return [...brands].sort((a, b) => a.name.localeCompare(b.name, "fr"));
}

export type CatalogOverview = {
  productCount: number;
  brandCount: number;
  /** Univers ayant au moins un produit, dans l'ordre du catalogue. */
  universes: Array<{ slug: string; name: string; count: number }>;
};

/** Chiffres de l'accueil : références, marques et produits par univers. */
export async function getCatalogOverview(): Promise<CatalogOverview> {
  "use cache";
  cacheLife("max");
  cacheTag(CATALOG_TAG);
  const { products, categories } = await loadCatalog();
  const universeOf = new Map(
    categories.map((c) => [c.slug, c.parentSlug ?? c.slug]),
  );
  const counts = new Map<string, number>();
  const brandSlugs = new Set<string>();
  for (const p of products) {
    const universe = universeOf.get(p.categorySlug) ?? p.categorySlug;
    counts.set(universe, (counts.get(universe) ?? 0) + 1);
    if (p.brandSlug) brandSlugs.add(p.brandSlug);
  }
  return {
    productCount: products.length,
    brandCount: brandSlugs.size,
    universes: categories
      .filter((c) => c.parentSlug === null)
      .sort((a, b) => a.sort - b.sort)
      .map((c) => ({
        slug: c.slug,
        name: c.name,
        count: counts.get(c.slug) ?? 0,
      }))
      .filter((u) => u.count > 0),
  };
}

/** Marques les plus représentées au catalogue, et le nombre total de marques. */
export async function getTopBrands(
  limit = 12,
): Promise<{ names: string[]; total: number }> {
  "use cache";
  cacheLife("max");
  cacheTag(CATALOG_TAG);
  const { products, brands } = await loadCatalog();
  const counts = new Map<string, number>();
  for (const p of products) {
    if (p.brandSlug)
      counts.set(p.brandSlug, (counts.get(p.brandSlug) ?? 0) + 1);
  }
  const ranked = brands
    .filter((b) => counts.has(b.slug))
    .sort((a, b) => (counts.get(b.slug) ?? 0) - (counts.get(a.slug) ?? 0));
  return {
    names: ranked.slice(0, limit).map((b) => b.name),
    total: ranked.length,
  };
}

export async function getFeaturedProducts(
  limit = 4,
): Promise<ProductCardData[]> {
  "use cache";
  cacheLife("max");
  cacheTag(CATALOG_TAG);
  const { products, brands } = await loadCatalog();
  return products
    .filter((p) => p.featured)
    .slice(0, limit)
    .map((p) => toCardData(p, brands));
}

function toCardData(product: Product, brands: Brand[]): ProductCardData {
  const badges: ProductBadge[] = [];
  if (product.isBestSeller) badges.push("best-seller");
  if (product.isPromo) badges.push("promo");
  if (product.isNew) badges.push("new");
  return {
    id: product.id,
    slug: product.slug,
    name: product.name,
    brand: brands.find((b) => b.slug === product.brandSlug)?.name ?? "",
    packLabel: product.packLabel,
    volume: product.volume,
    imageUrl: product.images[0] ?? null,
    badges,
    inStock: product.inStock,
    priceFromHtCents: product.priceFromHtCents,
  };
}

export async function getProductCardBySlug(
  slug: string,
): Promise<ProductCardData | null> {
  "use cache";
  cacheLife("max");
  cacheTag(CATALOG_TAG);
  const taxonomy = await loadTaxonomy();
  const product = await fetchProductBySlug(slug, taxonomy);
  return product ? toCardData(product, taxonomy.brands) : null;
}

export async function getCategoryBySlug(
  slug: string,
): Promise<Category | null> {
  "use cache";
  cacheLife("max");
  cacheTag(CATALOG_TAG);
  const { categories } = await loadTaxonomy();
  return categories.find((c) => c.slug === slug) ?? null;
}

export async function getAllProductSlugs(): Promise<string[]> {
  "use cache";
  cacheLife("max");
  cacheTag(CATALOG_TAG);
  const { products } = await loadCatalog();
  return products.map((p) => p.slug);
}

export type CatalogPage = Omit<CatalogSearchResult, "items"> & {
  items: ProductCardData[];
};

/** Résultats du catalogue pour des filtres (les filtres font partie de la clé de cache). */
export async function searchCatalog(
  filters: CatalogFilters,
): Promise<CatalogPage> {
  "use cache";
  cacheLife("max");
  cacheTag(CATALOG_TAG);
  const { products, brands, categories } = await loadCatalog();
  const result = searchProducts(products, filters, { brands, categories });
  return {
    ...result,
    items: result.items.map((p) => toCardData(p, brands)),
  };
}

export type ProductDetail = {
  product: Product;
  brand: Brand | null;
  category: Category | null;
  /** Univers parent de la catégorie (Boissons…), s'il existe. */
  universe: Category | null;
};

export async function getProductDetail(
  slug: string,
): Promise<ProductDetail | null> {
  "use cache";
  cacheLife("max");
  cacheTag(CATALOG_TAG);
  const taxonomy = await loadTaxonomy();
  const { brands, categories } = taxonomy;
  const product = await fetchProductBySlug(slug, taxonomy);
  if (!product) return null;
  const category =
    categories.find((c) => c.slug === product.categorySlug) ?? null;
  return {
    product,
    brand: brands.find((b) => b.slug === product.brandSlug) ?? null,
    category,
    universe: categories.find((c) => c.slug === category?.parentSlug) ?? null,
  };
}

/**
 * Produits de la même catégorie. À remplacer par « souvent commandés avec »
 * quand l'historique des demandes de devis permettra de le calculer.
 */
export async function getRelatedProducts(
  product: Pick<Product, "id" | "categorySlug">,
  limit = 4,
): Promise<ProductCardData[]> {
  "use cache";
  cacheLife("max");
  cacheTag(CATALOG_TAG);
  const taxonomy = await loadTaxonomy();
  const related = await fetchRelatedProducts(product, limit, taxonomy);
  return related.map((p) => toCardData(p, taxonomy.brands));
}

/** Produits d'une sélection de devis (les identifiants inconnus sont ignorés). */
export async function getQuoteProducts(ids: string[]): Promise<QuoteProduct[]> {
  "use cache";
  cacheLife("max");
  cacheTag(CATALOG_TAG);
  const taxonomy = await loadTaxonomy();
  const products = await fetchProductsByIds(ids, taxonomy);
  return products.map((p) => ({
    ...toCardData(p, taxonomy.brands),
    unitsPerPack: p.unitsPerPack,
  }));
}
